-- Portero Virtual: si la casa no tiene un teléfono verificado (o no tiene llamadas activas),
-- la llamada se transfiere al teléfono verificado de Sistema Admin, que puede abrir (1 + 9) o rechazar (2)
-- con las mismas reglas de Paquetería y de la casa. El número sigue sin llegar al navegador.

alter table access_private.interfon_portero_llamadas add column if not exists para_admin boolean not null default false;

create or replace function access_private.interfon_portero_numero(p_telefonos uuid[], p_intento int)
returns text language plpgsql security definer set search_path='' as $fn$
declare v_key text; v_cifrado bytea; v_numero text;
begin
 if p_telefonos is null or p_intento<1 or p_intento>coalesce(array_length(p_telefonos,1),0) then return null; end if;
 select t.numero_cifrado into v_cifrado from access_private.interfon_telefonos t
 where t.id=p_telefonos[p_intento] and t.destino in ('casa','sistema_admin')
  and t.verificado_at is not null and t.consentimiento_at is not null;
 if v_cifrado is null then return null; end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return null; end if;
 v_numero:=extensions.pgp_sym_decrypt(v_cifrado,v_key);
 if v_numero !~ '^[+]52[0-9]{10}$' then return null; end if;
 return v_numero;
end $fn$;
revoke all on function access_private.interfon_portero_numero(uuid[],int) from public,anon,authenticated;

create or replace function public.interfon_portero_llamada_iniciar(p_casa text, p_mensaje text, p_ip_hash text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_casa uuid; v_cfg access_private.interfon_llamadas_config%rowtype; v_tels uuid[];
 v_id uuid; v_hist uuid; v_numero text; v_admin boolean:=false; v_mensaje text:=p_mensaje; v_espera smallint;
begin
 if p_casa is null or p_casa !~ '^(4[0-9]|5[0-9]|6[0-6])$' then return jsonb_build_object('ok',false,'motivo','casa_invalida'); end if;
 if p_mensaje is null or length(p_mensaje) not between 20 and 900 then return jsonb_build_object('ok',false,'motivo','mensaje_invalido'); end if;
 if p_ip_hash is null or p_ip_hash !~ '^[0-9a-f]{64}$' then return jsonb_build_object('ok',false,'motivo','origen_invalido'); end if;
 if not access_private.portero_servicio_activo() then return jsonb_build_object('ok',false,'motivo','fuera_servicio'); end if;
 select id into v_casa from public.casas where numero=p_casa and activo is true limit 1;
 if v_casa is null then return jsonb_build_object('ok',false,'motivo','casa_no_disponible'); end if;
 select * into v_cfg from access_private.interfon_llamadas_config where casa_id=v_casa;
 if v_cfg.habilitado is true then
  select array_agg(t.id order by case t.slot when 'principal' then 0 else 1 end) into v_tels
  from access_private.interfon_telefonos t
  where t.casa_id=v_casa and t.destino='casa' and t.slot in ('principal','respaldo')
   and t.verificado_at is not null and t.consentimiento_at is not null;
 end if;
 -- Casa sin teléfono verificado (o sin llamadas activas): se transfiere a Sistema Admin.
 if v_tels is null then
  select array_agg(t.id) into v_tels from access_private.interfon_telefonos t
  where t.destino='sistema_admin' and t.slot='sistema_admin'
   and t.verificado_at is not null and t.consentimiento_at is not null;
  if v_tels is null then return jsonb_build_object('ok',false,'motivo',
   case when v_cfg.habilitado is true then 'casa_sin_telefono' else 'casa_sin_llamadas' end); end if;
  v_admin:=true;
  v_mensaje:=left('Aviso para Sistema Admin: la casa '||p_casa||' no tiene un teléfono registrado. '||p_mensaje,900);
 end if;
 v_espera:=coalesce(v_cfg.tiempo_espera,30);

 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('interfon-portero-llamadas'));
 -- Limpieza de datos temporales.
 update access_private.interfon_portero_llamadas set mensaje=null,
  estado=case when estado like 'llamando%' then 'error' else estado end, actualizado_at=now()
  where mensaje is not null and creado_at<now()-interval '15 minutes';
 update access_private.interfon_portero_llamadas set ip_hash=null where ip_hash is not null and creado_at<now()-interval '24 hours';
 -- Límites: 1 aviso activo/reciente por casa (2 min), 3 por origen cada 15 min, 40 al día (costo).
 if exists(select 1 from access_private.interfon_portero_llamadas where casa_id=v_casa
   and (estado like 'llamando%' or creado_at>now()-interval '2 minutes')) then
  return jsonb_build_object('ok',false,'motivo','casa_ocupada'); end if;
 if (select count(*) from access_private.interfon_portero_llamadas where ip_hash=p_ip_hash and creado_at>now()-interval '15 minutes')>=3 then
  return jsonb_build_object('ok',false,'motivo','limite_origen'); end if;
 if (select count(*) from access_private.interfon_portero_llamadas where creado_at>now()-interval '24 hours')>=40 then
  return jsonb_build_object('ok',false,'motivo','limite_diario'); end if;

 v_numero:=access_private.interfon_portero_numero(v_tels,1);
 if v_numero is null then return jsonb_build_object('ok',false,'motivo','casa_sin_telefono'); end if;
 insert into access_private.interfon_llamadas_historial(casa_id,estado) values(v_casa,'pendiente') returning id into v_hist;
 insert into access_private.interfon_portero_llamadas(casa_id,historial_id,telefonos,mensaje,espera,ip_hash,para_admin)
 values(v_casa,v_hist,v_tels,v_mensaje,v_espera,p_ip_hash,v_admin) returning id into v_id;
 return jsonb_build_object('ok',true,'id',v_id,'numero',v_numero,'intento',1,'para_admin',v_admin,
  'total',array_length(v_tels,1),'espera',v_espera,'mensaje',v_mensaje);
end $fn$;
revoke all on function public.interfon_portero_llamada_iniciar(text,text,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_iniciar(text,text,text) to service_role;

create or replace function public.interfon_portero_llamada_estado(p_id uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select coalesce((select jsonb_build_object('ok',true,'estado',estado,'intento',intento,'para_admin',para_admin)
  from access_private.interfon_portero_llamadas where id=p_id and creado_at>now()-interval '1 hour'),
  jsonb_build_object('ok',false));
$fn$;
revoke all on function public.interfon_portero_llamada_estado(uuid) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_estado(uuid) to service_role;
