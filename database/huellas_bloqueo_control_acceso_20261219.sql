-- Control de acceso: huellas por casa y bloqueo individual de huellas.
-- El bloqueo NO borra la huella del lector: el ESP32 consulta huella_acceso en
-- cada apertura y la plataforma la rechaza mientras esté bloqueada.

alter table public.solicitudes_huella
  add column if not exists bloqueada boolean not null default false,
  add column if not exists bloqueo_motivo text,
  add column if not exists bloqueada_por uuid references public.profiles(id) on delete set null,
  add column if not exists bloqueada_el timestamptz;

-- ¿Puede el usuario actual bloquear/desbloquear esta huella?
-- Sistema Admin: todas. Administración: las mismas que puede operar
-- (residentes, familiares sin cuenta y la propia), nunca las de Sistema Admin
-- ni las de otros administradores. Residentes: no.
create or replace function access_private.huella_puede_bloquear(p_uid uuid, s public.solicitudes_huella)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists(
    select 1 from public.profiles p
    where p.id = p_uid and p.rol in ('admin','owner')
      and p.activo is true and coalesce(p.estado_registro,'aprobado') = 'aprobado'
  ) and access_private.huella_puede_operar(p_uid, s);
$$;
revoke all on function access_private.huella_puede_bloquear(uuid, public.solicitudes_huella) from public, anon, authenticated;

-- Huellas registradas agrupables por casa.
-- Administración y Sistema Admin: todas las casas. Residente: solo su casa (lectura).
create or replace function public.huella_control_casas()
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  yo public.profiles%rowtype;
begin
  select * into yo from public.profiles
   where id = (select auth.uid()) and activo is true
     and coalesce(estado_registro,'aprobado') = 'aprobado';
  if yo.id is null or yo.rol not in ('admin','owner','residente') then
    raise exception 'No autorizado.' using errcode = '42501';
  end if;
  if yo.rol = 'residente' and yo.casa_id is null then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(x order by x.casa_orden, x.casa_numero, x.titular, x.dedo)
    from (
      select
        s.id,
        coalesce(s.casa_id, rp.casa_id, hp.casa_id) as casa_id,
        coalesce(c.numero, '—') as casa_numero,
        case when c.numero ~ '^[0-9]+$' then c.numero::int else 999999 end as casa_orden,
        coalesce(nullif(btrim(rp.nombre),''), nullif(btrim(hp.nombre),''), 'Sin nombre') as titular,
        case when s.persona_id is not null then 'familiar' else coalesce(rp.rol,'residente') end as tipo,
        nullif(btrim(hp.nota),'') as nota,
        s.dedo,
        s.slot,
        s.bloqueada,
        s.bloqueo_motivo,
        s.bloqueada_el,
        nullif(btrim(bp.nombre),'') as bloqueada_por_nombre,
        s.registrada_at,
        s.ultimo_uso_at,
        case when yo.rol = 'residente' then false
             else access_private.huella_puede_bloquear(yo.id, s) end as puede_bloquear
      from public.solicitudes_huella s
      left join public.profiles rp on rp.id = s.residente_id
      left join public.huella_personas hp on hp.id = s.persona_id
      left join public.casas c on c.id = coalesce(s.casa_id, rp.casa_id, hp.casa_id)
      left join public.profiles bp on bp.id = s.bloqueada_por
      where s.estado = 'registrada'
        and (s.persona_id is null or hp.activo is true)
        and (yo.rol <> 'residente' or coalesce(s.casa_id, rp.casa_id, hp.casa_id) = yo.casa_id)
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.huella_control_casas() from public, anon;
grant execute on function public.huella_control_casas() to authenticated;

-- Bloquear o desbloquear una o varias huellas (p. ej. todas las de una casa).
create or replace function public.huella_bloquear(p_ids uuid[], p_bloquear boolean, p_motivo text default null)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_uid uuid := (select auth.uid());
  s public.solicitudes_huella%rowtype;
  v_motivo text := nullif(btrim(coalesce(p_motivo,'')),'');
  n int := 0;
  omitidas int := 0;
begin
  if v_uid is null then raise exception 'Inicia sesión.' using errcode = '42501'; end if;
  perform access_private.huella_admin_actual();
  if p_ids is null or coalesce(array_length(p_ids,1),0) = 0 then
    raise exception 'Selecciona al menos una huella.';
  end if;
  if coalesce(array_length(p_ids,1),0) > 200 then
    raise exception 'Demasiadas huellas en una sola operación.';
  end if;
  if p_bloquear and v_motivo is not null and length(v_motivo) > 300 then
    raise exception 'El motivo admite hasta 300 caracteres.';
  end if;

  for s in select * from public.solicitudes_huella where id = any(p_ids) for update loop
    if s.estado <> 'registrada' or not access_private.huella_puede_bloquear(v_uid, s) then
      omitidas := omitidas + 1;
      continue;
    end if;
    if s.bloqueada = p_bloquear then continue; end if;
    update public.solicitudes_huella
       set bloqueada = p_bloquear,
           bloqueo_motivo = case when p_bloquear then coalesce(v_motivo,'Bloqueada por la administración') end,
           bloqueada_por = case when p_bloquear then v_uid end,
           bloqueada_el = case when p_bloquear then now() end,
           updated_at = now()
     where id = s.id;
    n := n + 1;
  end loop;

  return jsonb_build_object('ok', true, 'cambiadas', n, 'omitidas', omitidas);
end;
$$;
revoke all on function public.huella_bloquear(uuid[], boolean, text) from public, anon;
grant execute on function public.huella_bloquear(uuid[], boolean, text) to authenticated;

-- huella_acceso: rechazar huellas bloqueadas (sin borrarlas del lector).
create or replace function public.huella_acceso(p_token text, p_slot integer)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $function$
declare d access_private.device%rowtype; s public.solicitudes_huella%rowtype; e jsonb; v_cmd uuid; v_motivo text; v_admin boolean;
 v_exp timestamptz:=now()+interval '12 seconds'; v_target text; per public.huella_personas%rowtype;
begin
 if not access_private.huella_token_ok(p_token) then raise exception 'Credencial de equipo inválida.'; end if;
 if p_slot is null or p_slot<1 or p_slot>1499 then return jsonb_build_object('ok',false,'mensaje','Posición inválida.'); end if;
 select * into d from access_private.device where singleton for update;
 select * into s from public.solicitudes_huella where slot=p_slot and estado='registrada';
 if s.id is null then
  insert into access_private.huella_eventos(slot,resultado,motivo) values(p_slot,'desconocida','La posición no tiene una huella registrada en la plataforma.');
  return jsonb_build_object('ok',true,'abrir',false,'borrar',true,'motivo','Huella no registrada en la plataforma.');
 end if;
 v_target:=case s.dedo when 'indice_izquierdo' then 'peatonal' when 'pulgar_derecho' then 'porton_2hojas' else 'porton' end;
 if s.persona_id is not null then
  select * into per from public.huella_personas where id=s.persona_id;
  e:=case when per.id is null or not per.activo then jsonb_build_object('allowed',false,'admin',false,'reason','Persona dada de baja.')
     else access_private.eligibility_casa(per.casa_id) end;
 else
  e:=access_private.eligibility(s.residente_id);
 end if;
 v_admin:=coalesce((e->>'admin')::boolean,false);
 v_motivo:=case
  when s.bloqueada then 'Huella bloqueada por la administración.'
  when not coalesce((select habilitado from access_private.huella_config where singleton),false) then 'Aperturas con huella pausadas por la administración.'
  when v_target='porton_2hojas' and not v_admin then 'Abrir las 2 hojas es solo para Administración.'
  when v_target='peatonal' and not coalesce((select peatonal_habilitado from access_private.control_config where singleton),false) then 'Puerta peatonal: próximamente.'
  when coalesce((access_private.event_schedule()->>'active')::boolean,false) then 'Modo Evento activo.'
  when not d.enabled then 'Control digital pausado.'
  when not coalesce((e->>'allowed')::boolean,false) then coalesce(e->>'reason','Acceso no permitido.')
  when not v_admin and not d.residents_enabled then 'Equipo en pruebas de administración.'
 end;
 if v_motivo is not null then
  insert into access_private.huella_eventos(slot,solicitud_id,residente_id,persona_id,casa_id,resultado,motivo)
   values(p_slot,s.id,s.residente_id,s.persona_id,s.casa_id,'denegado',v_motivo);
  return jsonb_build_object('ok',true,'abrir',false,'motivo',v_motivo,'target',v_target);
 end if;
 insert into access_private.commands(actor_id,persona_id,target,state,expires_at,dispatched_at)
  values(s.residente_id,s.persona_id,v_target,'dispatched',v_exp,now()) returning id into v_cmd;
 update access_private.device set last_requested=now() where singleton;
 update public.solicitudes_huella set ultimo_uso_at=now() where id=s.id;
 insert into access_private.huella_eventos(slot,solicitud_id,residente_id,persona_id,casa_id,resultado,motivo,command_id)
  values(p_slot,s.id,s.residente_id,s.persona_id,s.casa_id,'abierto',
   case v_target when 'peatonal' then 'Puerta peatonal' when 'porton_2hojas' then 'Portón (2 hojas)' else 'Portón' end,v_cmd);
 return jsonb_build_object('ok',true,'abrir',true,
  'command',jsonb_build_object('id',v_cmd,'target',v_target,'expires',floor(extract(epoch from v_exp))::bigint));
end $function$;
