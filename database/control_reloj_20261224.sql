-- Control Digital desde Apple Watch / Atajos de iPhone. Solo Sistema Admin.
-- Sistema Admin genera en la app un enlace secreto (se guarda solo su huella SHA-256 y se muestra una vez).
-- La función porton-reloj lo valida y ejecuta la orden COMO Sistema Admin: pasa por las mismas funciones
-- del Control Digital (adeudo, Modo Evento, ESP32 conectado, esperas entre órdenes), y queda en el historial.

create table if not exists access_private.reloj_tokens(
 usuario_id uuid primary key references public.profiles(id) on delete cascade,
 token_hash bytea not null unique,
 creado_at timestamptz not null default now(),
 ultimo_uso_at timestamptz,
 usos integer not null default 0
);
create table if not exists access_private.reloj_uso(
 id bigint generated always as identity primary key,
 usuario_id uuid not null,
 accion text not null,
 ok boolean not null,
 detalle text,
 creado_at timestamptz not null default now()
);
create index if not exists reloj_uso_usuario_idx on access_private.reloj_uso(usuario_id,creado_at desc);
alter table access_private.reloj_tokens enable row level security;
alter table access_private.reloj_uso enable row level security;
revoke all on access_private.reloj_tokens, access_private.reloj_uso from public, anon, authenticated;

-- Estado para la tarjeta de la app (sin el secreto).
create or replace function public.reloj_estado()
 returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare t access_private.reloj_tokens%rowtype;
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin.' using errcode='42501'; end if;
 select * into t from access_private.reloj_tokens where usuario_id=auth.uid();
 return jsonb_build_object('activo',t.usuario_id is not null,'creado_at',t.creado_at,'ultimo_uso_at',t.ultimo_uso_at,'usos',coalesce(t.usos,0),
  'recientes',coalesce((select jsonb_agg(jsonb_build_object('accion',u.accion,'ok',u.ok,'detalle',u.detalle,'at',u.creado_at) order by u.creado_at desc)
   from (select * from access_private.reloj_uso where usuario_id=auth.uid() order by creado_at desc limit 8) u),'[]'::jsonb));
end $function$;

-- Genera un enlace nuevo; el anterior deja de servir. El secreto solo se devuelve aquí, una vez.
create or replace function public.reloj_generar()
 returns text language plpgsql volatile security definer set search_path='' as $function$
declare v text;
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin.' using errcode='42501'; end if;
 v:='bt_'||encode(extensions.gen_random_bytes(32),'hex');
 insert into access_private.reloj_tokens(usuario_id,token_hash) values(auth.uid(),extensions.digest(v,'sha256'))
  on conflict(usuario_id) do update set token_hash=excluded.token_hash,creado_at=now(),ultimo_uso_at=null,usos=0;
 insert into access_private.reloj_uso(usuario_id,accion,ok,detalle) values(auth.uid(),'generar',true,'Enlace nuevo');
 return v;
end $function$;

create or replace function public.reloj_revocar()
 returns void language plpgsql volatile security definer set search_path='' as $function$
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin.' using errcode='42501'; end if;
 delete from access_private.reloj_tokens where usuario_id=auth.uid();
 insert into access_private.reloj_uso(usuario_id,accion,ok,detalle) values(auth.uid(),'revocar',true,'Enlace desactivado');
end $function$;

-- Solo la función porton-reloj (service_role) la llama.
create or replace function public.reloj_ejecutar(p_token text,p_accion text,p_orden uuid default null)
 returns jsonb language plpgsql volatile security definer set search_path='' as $function$
declare t access_private.reloj_tokens%rowtype; p public.profiles%rowtype; r jsonb; cmd uuid; n int;
begin
 if p_token is null or p_token !~ '^bt_[0-9a-f]{64}$' then return jsonb_build_object('ok',false,'mensaje','Enlace no válido.'); end if;
 select * into t from access_private.reloj_tokens where token_hash=extensions.digest(p_token,'sha256') for update;
 if t.usuario_id is null then return jsonb_build_object('ok',false,'mensaje','Este atajo ya no es válido. Genera uno nuevo en la app.'); end if;
 select * into p from public.profiles where id=t.usuario_id;
 -- Si la cuenta dejó de ser Sistema Admin, el enlace se borra.
 if p.id is null or p.rol<>'owner' or p.activo is not true or coalesce(p.estado_registro,'aprobado')<>'aprobado' then
  delete from access_private.reloj_tokens where usuario_id=t.usuario_id;
  return jsonb_build_object('ok',false,'mensaje','Cuenta no autorizada.');
 end if;
 if p_accion is null or p_accion not in ('porton','porton_2hojas','peatonal','basura_iniciar','basura_detener','paqueteria_iniciar','paqueteria_detener','confirmar','estado') then
  return jsonb_build_object('ok',false,'mensaje','Acción no válida.');
 end if;
 if p_accion not in ('confirmar','estado') then
  select count(*) into n from access_private.reloj_uso where usuario_id=t.usuario_id and creado_at>now()-interval '10 minutes' and accion not in ('generar','revocar');
  if n>=30 then return jsonb_build_object('ok',false,'mensaje','Demasiadas órdenes desde el reloj. Espera unos minutos.'); end if;
 end if;
 -- Las funciones del Control Digital verifican auth.uid(): se ejecutan como Sistema Admin, solo en esta transacción.
 perform set_config('request.jwt.claim.sub',t.usuario_id::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',t.usuario_id,'role','authenticated')::text,true);
 begin
  if p_accion in ('porton','porton_2hojas','peatonal') then
   cmd:=public.digital_access_request(p_accion);
   r:=jsonb_build_object('ok',true,'orden',cmd);
  elsif p_accion='basura_iniciar' then r:=jsonb_build_object('ok',true,'ventana',public.garbage_window_manage('start'));
  elsif p_accion='basura_detener' then r:=jsonb_build_object('ok',true,'ventana',public.garbage_window_manage('stop'));
  elsif p_accion='paqueteria_iniciar' then r:=jsonb_build_object('ok',true,'ventana',public.parcel_window_manage('start'));
  elsif p_accion='paqueteria_detener' then r:=jsonb_build_object('ok',true,'ventana',public.parcel_window_manage('stop'));
  elsif p_accion='confirmar' then
   if p_orden is null then return jsonb_build_object('ok',false,'mensaje','Falta la orden.'); end if;
   return jsonb_build_object('ok',true,'estado',public.digital_access_status(p_orden)->>'command_state');
  else
   return jsonb_build_object('ok',true,'control',public.digital_access_status(null),'basura',public.garbage_window_status(),'paqueteria',public.parcel_window_status());
  end if;
 exception when others then
  insert into access_private.reloj_uso(usuario_id,accion,ok,detalle) values(t.usuario_id,p_accion,false,left(sqlerrm,200));
  return jsonb_build_object('ok',false,'mensaje',left(sqlerrm,200));
 end;
 update access_private.reloj_tokens set ultimo_uso_at=now(),usos=usos+1 where usuario_id=t.usuario_id;
 insert into access_private.reloj_uso(usuario_id,accion,ok) values(t.usuario_id,p_accion,true);
 return r;
end $function$;

revoke all on function public.reloj_estado(), public.reloj_generar(), public.reloj_revocar() from public, anon;
grant execute on function public.reloj_estado(), public.reloj_generar(), public.reloj_revocar() to authenticated;
revoke all on function public.reloj_ejecutar(text,text,uuid) from public, anon, authenticated;
grant execute on function public.reloj_ejecutar(text,text,uuid) to service_role;
