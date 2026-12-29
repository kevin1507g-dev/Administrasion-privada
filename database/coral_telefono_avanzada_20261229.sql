-- Coral por teléfono avanzada: cada perfil puede HACER por teléfono lo que su rol permite en la app.
-- * Cada acción se lee en voz alta y se confirma marcando en el teclado la clave de 6 dígitos de la
--   persona (el identificador de llamada se puede falsificar, por eso no basta el número).
-- * En las llamadas de una casa, la clave identifica a cuál residente de esa casa está llamando.
-- * La acción se ejecuta después con la sesión de esa persona: aplican los mismos permisos (RLS),
--   reglas y auditoría que en la aplicación. Aquí solo se valida la clave y se guarda la bitácora.
-- * 3 claves incorrectas bloquean las acciones (y el portón) por una hora.

-- 1) Bitácora: solo qué acción y su resultado; nunca los datos de la acción ni el número que llamó.
create table if not exists access_private.coral_tel_acciones(
 id bigint generated always as identity primary key,
 call_sid text not null check (call_sid ~ '^CA[0-9a-f]{32}$'),
 casa_id uuid references public.casas(id) on delete cascade,
 usuario_id uuid references public.profiles(id) on delete cascade,
 accion text not null check (accion ~ '^[a-z_]{3,40}$'),
 resultado text not null check (resultado in ('confirmada','clave_incorrecta','bloqueada','ambigua','ejecutada','fallida')),
 creado_at timestamptz not null default now()
);
create index if not exists coral_tel_acciones_usuario_idx on access_private.coral_tel_acciones(usuario_id,creado_at desc);
create index if not exists coral_tel_acciones_casa_idx on access_private.coral_tel_acciones(casa_id,creado_at desc);
create index if not exists coral_tel_acciones_llamada_idx on access_private.coral_tel_acciones(call_sid);
alter table access_private.coral_tel_acciones enable row level security;
revoke all on access_private.coral_tel_acciones from public,anon,authenticated;

-- 2) Perfiles que pueden tener clave: Sistema Admin, administradores y residentes con casa.
create or replace function access_private.coral_tel_perfil() returns text
language sql stable security definer set search_path='' as $$
 select p.rol from public.profiles p
 where p.id=auth.uid() and p.activo is true and p.estado_registro='aprobado'
   and (p.rol in ('owner','admin') or (p.rol='residente' and p.casa_id is not null))
 limit 1
$$;
revoke all on function access_private.coral_tel_perfil() from public,anon,authenticated;

-- 3) La clave ya no es solo de Sistema Admin: cada perfil crea, cambia o quita la SUYA.
create or replace function public.coral_tel_clave_estado() returns jsonb
language plpgsql security definer set search_path='' as $$
declare k access_private.coral_tel_clave%rowtype; v_rol text; v_casa uuid;
begin
 v_rol:=access_private.coral_tel_perfil();
 if v_rol is null then raise exception 'Tu cuenta no puede usar Coral por teléfono.'; end if;
 select casa_id into v_casa from public.profiles where id=auth.uid();
 select * into k from access_private.coral_tel_clave where usuario_id=auth.uid();
 return jsonb_build_object('rol',v_rol,'activa',k.usuario_id is not null,'bloqueada',coalesce(k.bloqueada_hasta>now(),false),
  'bloqueada_hasta',case when k.bloqueada_hasta>now() then k.bloqueada_hasta end,
  'ultima',(select max(creado_at) from access_private.coral_tel_aperturas where usuario_id=auth.uid() and resultado='solicitada'),
  'ultima_accion',(select max(creado_at) from access_private.coral_tel_acciones where usuario_id=auth.uid() and resultado='ejecutada'),
  'fallos_24h',(select count(*) from access_private.coral_tel_aperturas where usuario_id=auth.uid()
    and resultado in ('clave_incorrecta','bloqueada') and creado_at>now()-interval '24 hours')
   +(select count(*) from access_private.coral_tel_acciones a where a.resultado in ('clave_incorrecta','bloqueada')
    and a.creado_at>now()-interval '24 hours'
    and (a.usuario_id=auth.uid() or (v_rol='residente' and a.usuario_id is null and a.casa_id=v_casa))));
end $$;

create or replace function public.coral_tel_clave_guardar(p_clave text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if access_private.coral_tel_perfil() is null then raise exception 'Tu cuenta no puede usar Coral por teléfono.'; end if;
 if coalesce(p_clave,'') !~ '^[0-9]{6}$' then raise exception 'La clave debe tener 6 números.'; end if;
 if p_clave ~ '^([0-9])\1{5}$' or p_clave ~ '^([0-9]{2})\1{2}$' or p_clave ~ '^([0-9]{3})\1$'
  or position(p_clave in '01234567890')>0 or position(p_clave in '09876543210')>0
  then raise exception 'Esa clave es muy fácil de adivinar. Elige otra.'; end if;
 insert into access_private.coral_tel_clave(usuario_id,clave_hash)
 values(auth.uid(),extensions.crypt(p_clave,extensions.gen_salt('bf',10)))
 on conflict(usuario_id) do update set clave_hash=excluded.clave_hash,fallos=0,bloqueada_hasta=null,actualizado_at=now();
 -- En una casa las claves se bloquean juntas: crear una clave nueva desbloquea a toda la casa.
 update access_private.coral_tel_clave k set fallos=0,bloqueada_hasta=null
 from public.profiles p, public.profiles yo
 where yo.id=auth.uid() and yo.rol='residente' and p.id=k.usuario_id and p.rol='residente' and p.casa_id=yo.casa_id;
 return jsonb_build_object('ok',true);
end $$;

create or replace function public.coral_tel_clave_quitar() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if access_private.coral_tel_perfil() is null then raise exception 'Tu cuenta no puede usar Coral por teléfono.'; end if;
 delete from access_private.coral_tel_clave where usuario_id=auth.uid();
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.coral_tel_clave_estado() from public,anon;
revoke all on function public.coral_tel_clave_guardar(text) from public,anon;
revoke all on function public.coral_tel_clave_quitar() from public,anon;
grant execute on function public.coral_tel_clave_estado() to authenticated;
grant execute on function public.coral_tel_clave_guardar(text) to authenticated;
grant execute on function public.coral_tel_clave_quitar() to authenticated;

-- 4) Confirmación de una acción con la clave marcada en el teclado (solo la función del teléfono).
--    Sin clave (p_clave null) solo dice si se puede pedir. Devuelve el rechazo en vez de lanzar error,
--    para que el contador de fallos nunca se revierta.
create or replace function public.coral_tel_confirmar(p_call_sid text,p_accion text,p_clave text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare l access_private.coral_tel_llamadas%rowtype; v_ids uuid[]; v_ok uuid[]; v_bloq boolean; v_fallos int;
 v_rol text; v_nombre text;
begin
 if coalesce(p_call_sid,'') !~ '^CA[0-9a-f]{32}$' or coalesce(p_accion,'') !~ '^[a-z_]{3,40}$'
  then return jsonb_build_object('ok',false,'motivo','no_autorizado'); end if;
 -- La llamada tuvo que identificarse en este mismo paso (o hace poco, si solo se pregunta si hay clave).
 select * into l from access_private.coral_tel_llamadas where call_sid=p_call_sid
  and actualizado_at>now()-case when p_clave is null then interval '10 minutes' else interval '30 seconds' end;
 if l.call_sid is null then return jsonb_build_object('ok',false,'motivo','no_autorizado'); end if;
 if l.usuario_id is not null then
  -- Personal: solo la clave de la persona que llama.
  select array_agg(k.usuario_id) into v_ids from access_private.coral_tel_clave k join public.profiles p on p.id=k.usuario_id
  where k.usuario_id=l.usuario_id and p.rol in ('owner','admin') and p.activo is true and p.estado_registro='aprobado';
 elsif l.casa_id is not null then
  -- Teléfono de una casa: la clave dice cuál residente activo de ESA casa es.
  select array_agg(k.usuario_id) into v_ids from access_private.coral_tel_clave k join public.profiles p on p.id=k.usuario_id
  where p.casa_id=l.casa_id and p.rol='residente' and p.activo is true and p.estado_registro='aprobado';
 end if;
 if coalesce(cardinality(v_ids),0)=0 then return jsonb_build_object('ok',false,'motivo','sin_clave'); end if;
 -- Las claves de la llamada se bloquean juntas: 3 intentos por casa (o por persona del personal) por hora.
 perform 1 from access_private.coral_tel_clave where usuario_id=any(v_ids) order by usuario_id for update;
 select coalesce(bool_or(bloqueada_hasta>now()),false),coalesce(max(fallos),0) into v_bloq,v_fallos
 from access_private.coral_tel_clave where usuario_id=any(v_ids);
 if v_bloq then return jsonb_build_object('ok',false,'motivo','bloqueada'); end if;
 if p_clave is null then return jsonb_build_object('ok',false,'motivo','pide_clave'); end if;
 select array_agg(usuario_id) into v_ok from access_private.coral_tel_clave
 where usuario_id=any(v_ids) and p_clave ~ '^[0-9]{6}$' and extensions.crypt(p_clave,clave_hash)=clave_hash;
 if coalesce(cardinality(v_ok),0)=0 then
  if v_fallos+1>=3 then
   update access_private.coral_tel_clave set fallos=0,bloqueada_hasta=now()+interval '1 hour' where usuario_id=any(v_ids);
   insert into access_private.coral_tel_acciones(call_sid,casa_id,usuario_id,accion,resultado)
   values(p_call_sid,l.casa_id,l.usuario_id,p_accion,'bloqueada');
   return jsonb_build_object('ok',false,'motivo','bloqueada');
  end if;
  update access_private.coral_tel_clave set fallos=v_fallos+1 where usuario_id=any(v_ids);
  insert into access_private.coral_tel_acciones(call_sid,casa_id,usuario_id,accion,resultado)
  values(p_call_sid,l.casa_id,l.usuario_id,p_accion,'clave_incorrecta');
  return jsonb_build_object('ok',false,'motivo','clave','restantes',2-v_fallos);
 end if;
 update access_private.coral_tel_clave set fallos=0 where usuario_id=any(v_ids);
 if cardinality(v_ok)>1 then
  -- Dos residentes de la casa con la misma clave: no se sabe quién es, no se hace nada.
  insert into access_private.coral_tel_acciones(call_sid,casa_id,usuario_id,accion,resultado)
  values(p_call_sid,l.casa_id,null,p_accion,'ambigua');
  return jsonb_build_object('ok',false,'motivo','ambigua');
 end if;
 select rol,split_part(coalesce(nombre,''),' ',1) into v_rol,v_nombre from public.profiles where id=v_ok[1];
 insert into access_private.coral_tel_acciones(call_sid,casa_id,usuario_id,accion,resultado)
 values(p_call_sid,l.casa_id,v_ok[1],p_accion,'confirmada');
 return jsonb_build_object('ok',true,'usuario_id',v_ok[1],'rol',v_rol,'nombre',v_nombre);
end $$;

-- 5) Resultado de una acción confirmada en esta llamada en los últimos 2 minutos.
create or replace function public.coral_tel_accion_resultado(p_call_sid text,p_accion text,p_usuario uuid,p_ok boolean) returns void
language plpgsql security definer set search_path='' as $$
declare v_casa uuid;
begin
 select casa_id into v_casa from access_private.coral_tel_acciones
 where call_sid=p_call_sid and accion=p_accion and usuario_id=p_usuario and resultado='confirmada'
   and creado_at>now()-interval '2 minutes'
 order by id desc limit 1;
 if not found then return; end if;
 insert into access_private.coral_tel_acciones(call_sid,casa_id,usuario_id,accion,resultado)
 values(p_call_sid,v_casa,p_usuario,p_accion,case when p_ok then 'ejecutada' else 'fallida' end);
end $$;
revoke all on function public.coral_tel_confirmar(text,text,text) from public,anon,authenticated;
revoke all on function public.coral_tel_accion_resultado(text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.coral_tel_confirmar(text,text,text) to service_role;
grant execute on function public.coral_tel_accion_resultado(text,text,uuid,boolean) to service_role;

-- 6) Identificación: los residentes ahora consultan con el agente (cada espera cuenta como turno),
--    así que su tope sube de 13 a 30 turnos por llamada. El personal sigue con 60.
--    1) Sistema Admin, 2) administrador con celular registrado, 3) teléfono de casa.
create or replace function public.coral_tel_identificar(p_numero text,p_call_sid text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_num text; v_key text; v_casa uuid; v_usuario uuid; v_rol text:='residente'; v_nombre text;
 v_numero_casa text; v_turnos int; v_llamadas int; v_ctx jsonb;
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
 returning turnos,contexto into v_turnos,v_ctx;
 if v_turnos is null then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 if v_turnos>(case when v_rol='residente' then 30 else 60 end) then return jsonb_build_object('ok',false,'motivo','limite_preguntas'); end if;
 return jsonb_build_object('ok',true,'rol',v_rol,'casa_id',v_casa,'casa',v_numero_casa,'turno',v_turnos,
  'nombre',case when v_rol='residente' then null else split_part(coalesce(v_nombre,''),' ',1) end,
  'contexto',coalesce(v_ctx,'{}'::jsonb));
end $$;
revoke all on function public.coral_tel_identificar(text,text) from public,anon,authenticated;
grant execute on function public.coral_tel_identificar(text,text) to service_role;
