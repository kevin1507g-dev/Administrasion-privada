-- Coral por teléfono: SOLO Sistema Admin puede abrir el portón, y siempre con una clave de 6 dígitos
-- marcada en el teclado (el identificador de llamada se puede falsificar, por eso no basta el número).
create table if not exists access_private.coral_tel_clave(
 usuario_id uuid primary key references public.profiles(id) on delete cascade,
 clave_hash text not null,
 fallos smallint not null default 0,
 bloqueada_hasta timestamptz,
 actualizado_at timestamptz not null default now()
);
create table if not exists access_private.coral_tel_aperturas(
 id bigint generated always as identity primary key,
 usuario_id uuid not null references public.profiles(id) on delete cascade,
 call_sid text not null,
 comando_id uuid,
 resultado text not null check (resultado in ('solicitada','clave_incorrecta','bloqueada','rechazada')),
 creado_at timestamptz not null default now()
);
create index if not exists coral_tel_aperturas_usuario_idx on access_private.coral_tel_aperturas(usuario_id,creado_at desc);
alter table access_private.coral_tel_clave enable row level security;
alter table access_private.coral_tel_aperturas enable row level security;
revoke all on access_private.coral_tel_clave,access_private.coral_tel_aperturas from public,anon,authenticated;

create or replace function public.coral_tel_clave_estado() returns jsonb
language plpgsql security definer set search_path='' as $$
declare k access_private.coral_tel_clave%rowtype;
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede ver esto.'; end if;
 select * into k from access_private.coral_tel_clave where usuario_id=auth.uid();
 return jsonb_build_object('activa',k.usuario_id is not null,'bloqueada',coalesce(k.bloqueada_hasta>now(),false),
  'bloqueada_hasta',case when k.bloqueada_hasta>now() then k.bloqueada_hasta end,
  'ultima',(select max(creado_at) from access_private.coral_tel_aperturas where usuario_id=auth.uid() and resultado='solicitada'),
  'fallos_24h',(select count(*) from access_private.coral_tel_aperturas where usuario_id=auth.uid()
    and resultado in ('clave_incorrecta','bloqueada') and creado_at>now()-interval '24 hours'));
end $$;

create or replace function public.coral_tel_clave_guardar(p_clave text) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede crear esta clave.'; end if;
 if coalesce(p_clave,'') !~ '^[0-9]{6}$' then raise exception 'La clave debe tener 6 números.'; end if;
 if p_clave ~ '^([0-9])\1{5}$' or p_clave ~ '^([0-9]{2})\1{2}$' or p_clave ~ '^([0-9]{3})\1$'
  or position(p_clave in '01234567890')>0 or position(p_clave in '09876543210')>0
  then raise exception 'Esa clave es muy fácil de adivinar. Elige otra.'; end if;
 insert into access_private.coral_tel_clave(usuario_id,clave_hash)
 values(auth.uid(),extensions.crypt(p_clave,extensions.gen_salt('bf',10)))
 on conflict(usuario_id) do update set clave_hash=excluded.clave_hash,fallos=0,bloqueada_hasta=null,actualizado_at=now();
 return jsonb_build_object('ok',true);
end $$;

create or replace function public.coral_tel_clave_quitar() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not access_private.coral_es_owner() then raise exception 'Solo Sistema Admin puede quitar esta clave.'; end if;
 delete from access_private.coral_tel_clave where usuario_id=auth.uid();
 return jsonb_build_object('ok',true);
end $$;

-- Sin clave: solo dice si se puede pedir. Con clave: la valida y manda la orden con las reglas de Control Digital.
-- Devuelve el rechazo en vez de lanzar error, para que el contador de fallos nunca se revierta.
create or replace function public.coral_tel_porton_abrir(p_call_sid text,p_clave text default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_u uuid; k access_private.coral_tel_clave%rowtype; v_id uuid; v_err text; v_claims text; v_sub text;
begin
 -- La llamada tuvo que ser identificada como Sistema Admin en este mismo paso.
 select l.usuario_id into v_u from access_private.coral_tel_llamadas l join public.profiles p on p.id=l.usuario_id
  where l.call_sid=p_call_sid and l.actualizado_at>now()-interval '30 seconds'
    and p.rol='owner' and p.activo is true and p.estado_registro='aprobado';
 if v_u is null then return jsonb_build_object('ok',false,'motivo','no_autorizado'); end if;
 select * into k from access_private.coral_tel_clave where usuario_id=v_u for update;
 if k.usuario_id is null then return jsonb_build_object('ok',false,'motivo','sin_clave'); end if;
 if k.bloqueada_hasta>now() then return jsonb_build_object('ok',false,'motivo','bloqueada'); end if;
 if p_clave is null then return jsonb_build_object('ok',false,'motivo','pide_clave'); end if;
 if p_clave !~ '^[0-9]{6}$' or extensions.crypt(p_clave,k.clave_hash)<>k.clave_hash then
  if k.fallos+1>=3 then
   update access_private.coral_tel_clave set fallos=0,bloqueada_hasta=now()+interval '1 hour' where usuario_id=v_u;
   insert into access_private.coral_tel_aperturas(usuario_id,call_sid,resultado) values(v_u,p_call_sid,'bloqueada');
   return jsonb_build_object('ok',false,'motivo','bloqueada');
  end if;
  update access_private.coral_tel_clave set fallos=fallos+1 where usuario_id=v_u;
  insert into access_private.coral_tel_aperturas(usuario_id,call_sid,resultado) values(v_u,p_call_sid,'clave_incorrecta');
  return jsonb_build_object('ok',false,'motivo','clave','restantes',2-k.fallos);
 end if;
 update access_private.coral_tel_clave set fallos=0,bloqueada_hasta=null where usuario_id=v_u;
 v_claims:=current_setting('request.jwt.claims',true); v_sub:=current_setting('request.jwt.claim.sub',true);
 begin
  perform set_config('request.jwt.claim.sub',v_u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',v_u,'role','authenticated')::text,true);
  v_id:=access_private.request('porton');
 exception when others then v_err:=sqlerrm; v_id:=null; end;
 perform set_config('request.jwt.claim.sub',coalesce(v_sub,''),true);
 perform set_config('request.jwt.claims',coalesce(v_claims,''),true);
 insert into access_private.coral_tel_aperturas(usuario_id,call_sid,comando_id,resultado)
 values(v_u,p_call_sid,v_id,case when v_id is null then 'rechazada' else 'solicitada' end);
 if v_id is null then return jsonb_build_object('ok',false,'motivo','reglas','detalle',left(v_err,200)); end if;
 return jsonb_build_object('ok',true,'comando',v_id);
end $$;

create or replace function public.coral_tel_porton_estado(p_call_sid text,p_comando uuid) returns text
language sql stable security definer set search_path='' as $$
 select case when c.state='pending' and c.expires_at<=now() then 'expired' else c.state end
 from access_private.commands c join access_private.coral_tel_aperturas a on a.comando_id=c.id
 where c.id=p_comando and a.call_sid=p_call_sid
$$;

revoke all on function public.coral_tel_clave_estado() from public,anon;
revoke all on function public.coral_tel_clave_guardar(text) from public,anon;
revoke all on function public.coral_tel_clave_quitar() from public,anon;
grant execute on function public.coral_tel_clave_estado() to authenticated;
grant execute on function public.coral_tel_clave_guardar(text) to authenticated;
grant execute on function public.coral_tel_clave_quitar() to authenticated;
revoke all on function public.coral_tel_porton_abrir(text,text) from public,anon,authenticated;
revoke all on function public.coral_tel_porton_estado(text,uuid) from public,anon,authenticated;
grant execute on function public.coral_tel_porton_abrir(text,text) to service_role;
grant execute on function public.coral_tel_porton_estado(text,uuid) to service_role;
