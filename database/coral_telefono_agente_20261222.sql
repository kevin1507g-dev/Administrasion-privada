-- Coral por teléfono con las herramientas de la app: la respuesta se prepara en segundo plano y la
-- llamada la recoge con redirecciones de Twilio. Cada redirección cuenta como un turno, así que el
-- personal tiene un tope mayor (60 por llamada).
create or replace function public.coral_tel_leer_contexto(p_call_sid text)
returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce((select contexto from access_private.coral_tel_llamadas where call_sid=p_call_sid),'{}'::jsonb)
$$;
revoke all on function public.coral_tel_leer_contexto(text) from public,anon,authenticated;
grant execute on function public.coral_tel_leer_contexto(text) to service_role;

alter table access_private.coral_tel_llamadas drop constraint if exists coral_tel_llamadas_contexto_tam;
alter table access_private.coral_tel_llamadas add constraint coral_tel_llamadas_contexto_tam check (pg_column_size(contexto)<16000);
create or replace function public.coral_tel_guardar_contexto(p_call_sid text,p_contexto jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if coalesce(p_call_sid,'') !~ '^CA[0-9a-f]{32}$' or jsonb_typeof(p_contexto)<>'object' or pg_column_size(p_contexto)>=16000 then return; end if;
 update access_private.coral_tel_llamadas set contexto=p_contexto,actualizado_at=now() where call_sid=p_call_sid;
end $$;
revoke all on function public.coral_tel_guardar_contexto(text,jsonb) from public,anon,authenticated;
grant execute on function public.coral_tel_guardar_contexto(text,jsonb) to service_role;

-- Identificación (tope de 60 turnos para el personal): 1) Sistema Admin, 2) administrador con celular registrado, 3) teléfono de casa.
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
 if v_turnos>(case when v_rol='residente' then 13 else 60 end) then return jsonb_build_object('ok',false,'motivo','limite_preguntas'); end if;
 return jsonb_build_object('ok',true,'rol',v_rol,'casa_id',v_casa,'casa',v_numero_casa,'turno',v_turnos,
  'nombre',case when v_rol='residente' then null else split_part(coalesce(v_nombre,''),' ',1) end,
  'contexto',coalesce(v_ctx,'{}'::jsonb));
end $$;
revoke all on function public.coral_tel_identificar(text,text) from public,anon,authenticated;
grant execute on function public.coral_tel_identificar(text,text) to service_role;
