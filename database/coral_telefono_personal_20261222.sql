-- Coral por teléfono para el personal: Sistema Admin (su teléfono verificado de Sistema Admin)
-- y administradores (celular personal que registra Sistema Admin, verificado de inmediato).
create table if not exists access_private.coral_tel_personal(
 usuario_id uuid primary key references public.profiles(id) on delete cascade,
 numero_cifrado bytea not null,
 numero_ultimos4 text not null check (numero_ultimos4 ~ '^[0-9]{4}$'),
 registrado_por uuid not null references public.profiles(id),
 creado_at timestamptz not null default now(),
 actualizado_at timestamptz not null default now()
);
alter table access_private.coral_tel_personal enable row level security;
revoke all on access_private.coral_tel_personal from public,anon,authenticated;
alter table access_private.coral_tel_llamadas add column if not exists usuario_id uuid references public.profiles(id) on delete cascade;
create index if not exists coral_tel_llamadas_usuario_idx on access_private.coral_tel_llamadas(usuario_id,creado_at desc);

create or replace function access_private.coral_es_owner() returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.profiles where id=auth.uid() and rol='owner' and activo is true and estado_registro='aprobado')
$$;
revoke all on function access_private.coral_es_owner() from public,anon,authenticated;

-- Lista de administradores y si tienen celular para Coral (solo últimos 4).
create or replace function public.coral_tel_personal_lista() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede ver esta lista.'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'nombre',p.nombre,'casa',c.numero,
   'ultimos4',t.numero_ultimos4,'registrado_at',t.actualizado_at) order by p.nombre)
  from public.profiles p left join public.casas c on c.id=p.casa_id
  left join access_private.coral_tel_personal t on t.usuario_id=p.id
  where p.rol='admin' and p.activo is true and p.estado_registro='aprobado'),'[]'::jsonb);
end $$;

create or replace function public.coral_tel_personal_guardar(p_usuario uuid,p_numero text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_num text; v_key text;
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede registrar teléfonos del personal.'; end if;
 if not exists(select 1 from public.profiles where id=p_usuario and rol='admin' and activo is true and estado_registro='aprobado')
  then raise exception 'Selecciona un administrador activo.'; end if;
 v_num:=regexp_replace(coalesce(p_numero,''),'[[:space:]()-]','','g');
 if v_num ~ '^[0-9]{10}$' then v_num:='+52'||v_num; end if;
 if v_num !~ '^[+]52[0-9]{10}$' then raise exception 'Escribe un celular válido de México: 10 dígitos.'; end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then raise exception 'Cifrado no disponible: no se guardó el número.'; end if;
 insert into access_private.coral_tel_personal(usuario_id,numero_cifrado,numero_ultimos4,registrado_por)
 values(p_usuario,extensions.pgp_sym_encrypt(v_num,v_key,'cipher-algo=aes256,compress-algo=0'),right(v_num,4),auth.uid())
 on conflict(usuario_id) do update set numero_cifrado=excluded.numero_cifrado,numero_ultimos4=excluded.numero_ultimos4,
  registrado_por=excluded.registrado_por,actualizado_at=now();
 return jsonb_build_object('ok',true,'ultimos4',right(v_num,4));
end $$;

create or replace function public.coral_tel_personal_quitar(p_usuario uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede quitar teléfonos del personal.'; end if;
 delete from access_private.coral_tel_personal where usuario_id=p_usuario;
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.coral_tel_personal_lista() from public,anon;
revoke all on function public.coral_tel_personal_guardar(uuid,text) from public,anon;
revoke all on function public.coral_tel_personal_quitar(uuid) from public,anon;
grant execute on function public.coral_tel_personal_lista() to authenticated;
grant execute on function public.coral_tel_personal_guardar(uuid,text) to authenticated;
grant execute on function public.coral_tel_personal_quitar(uuid) to authenticated;

-- Identificación: 1) Sistema Admin, 2) administrador con celular registrado, 3) teléfono de casa.
create or replace function public.coral_tel_identificar(p_numero text,p_call_sid text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_num text; v_key text; v_casa uuid; v_usuario uuid; v_rol text:='residente'; v_nombre text;
 v_numero_casa text; v_turnos int; v_llamadas int;
begin
 if coalesce(p_call_sid,'') !~ '^CA[0-9a-f]{32}$' then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 v_num:=regexp_replace(coalesce(p_numero,''),'[^0-9+]','','g');
 if v_num ~ '^[+]521[0-9]{10}$' then v_num:='+52'||right(v_num,10); end if;
 if v_num ~ '^52[0-9]{10}$' then v_num:='+'||v_num; end if;
 if v_num !~ '^[+]52[0-9]{10}$' then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return jsonb_build_object('ok',false,'motivo','no_disponible'); end if;

 if exists(select 1 from access_private.interfon_telefonos t
   where t.destino='sistema_admin' and t.verificado_at is not null and t.consentimiento_at is not null
     and t.numero_ultimos4=right(v_num,4) and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num) then
  select id,nombre,casa_id into v_usuario,v_nombre,v_casa from public.profiles
   where rol='owner' and activo is true and estado_registro='aprobado' order by created_at limit 1;
  if v_usuario is not null then v_rol:='owner'; end if;
 end if;
 if v_usuario is null then
  select p.id,p.nombre,p.casa_id into v_usuario,v_nombre,v_casa
  from access_private.coral_tel_personal t join public.profiles p on p.id=t.usuario_id
  where p.rol='admin' and p.activo is true and p.estado_registro='aprobado'
    and t.numero_ultimos4=right(v_num,4) and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num
  limit 1;
  if v_usuario is not null then v_rol:='admin'; end if;
 end if;
 if v_usuario is null then
  select t.casa_id into v_casa from access_private.interfon_telefonos t
   where t.destino='casa' and t.casa_id is not null
     and t.verificado_at is not null and t.consentimiento_at is not null
     and t.numero_ultimos4=right(v_num,4)
     and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num
   limit 1;
  if v_casa is null then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 end if;
 if v_casa is not null then select numero::text into v_numero_casa from public.casas where id=v_casa; end if;

 select count(*) into v_llamadas from access_private.coral_tel_llamadas
  where creado_at>now()-interval '1 hour' and call_sid<>p_call_sid
    and (case when v_usuario is not null then usuario_id=v_usuario else casa_id=v_casa and usuario_id is null end);
 if v_llamadas>=(case when v_rol='residente' then 6 else 15 end) then return jsonb_build_object('ok',false,'motivo','limite_llamadas'); end if;
 insert into access_private.coral_tel_llamadas(call_sid,casa_id,usuario_id,turnos) values(p_call_sid,v_casa,v_usuario,1)
 on conflict(call_sid) do update set turnos=access_private.coral_tel_llamadas.turnos+1,actualizado_at=now()
 where access_private.coral_tel_llamadas.casa_id is not distinct from v_casa
   and access_private.coral_tel_llamadas.usuario_id is not distinct from v_usuario
 returning turnos into v_turnos;
 if v_turnos is null then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 if v_turnos>(case when v_rol='residente' then 13 else 25 end) then return jsonb_build_object('ok',false,'motivo','limite_preguntas'); end if;
 return jsonb_build_object('ok',true,'rol',v_rol,'casa_id',v_casa,'casa',v_numero_casa,'turno',v_turnos,
  'nombre',case when v_rol='residente' then null else split_part(coalesce(v_nombre,''),' ',1) end);
end $$;
revoke all on function public.coral_tel_identificar(text,text) from public,anon,authenticated;
grant execute on function public.coral_tel_identificar(text,text) to service_role;
