-- Portero Virtual: el visitante al que se le abrió por llamada confirma «Ya estoy fuera de la privada»
-- y se notifica (push) a los residentes de la casa; si atendió Sistema Admin, también a Sistema Admin.
-- La confirmación es declarativa: no comprueba ubicación ni mueve el portón.

alter table access_private.interfon_portero_llamadas add column if not exists abierto_at timestamptz;
alter table access_private.interfon_portero_llamadas add column if not exists salida_reportada_at timestamptz;

-- Marca la hora de apertura (para el plazo de salida) sin tocar la función de apertura.
create or replace function access_private.interfon_portero_llamada_abierto_at()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.estado='abierto' and old.estado is distinct from 'abierto' then new.abierto_at:=now(); end if;
 return new;
end $fn$;
revoke all on function access_private.interfon_portero_llamada_abierto_at() from public,anon,authenticated;
drop trigger if exists interfon_portero_llamada_abierto_at on access_private.interfon_portero_llamadas;
create trigger interfon_portero_llamada_abierto_at before update of estado on access_private.interfon_portero_llamadas
 for each row execute function access_private.interfon_portero_llamada_abierto_at();

create or replace function public.interfon_portero_llamada_salida(p_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype; v_casa text; v_titulo text; v_texto text;
begin
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is null or v.estado<>'abierto' or v.abierto_at is null then
  return jsonb_build_object('ok',false,'mensaje','No existe una apertura autorizada para esta llamada.'); end if;
 if v.salida_reportada_at is not null then
  return jsonb_build_object('ok',true,'salida_at',v.salida_reportada_at,'ya_registrada',true); end if;
 if v.abierto_at<now()-interval '15 minutes' then
  return jsonb_build_object('ok',false,'mensaje','Terminó el plazo para confirmar tu salida.'); end if;
 update access_private.interfon_portero_llamadas set salida_reportada_at=now() where id=v.id;
 select numero into v_casa from public.casas where id=v.casa_id;
 v_titulo:='🚪 El visitante ya salió de la privada';
 v_texto:='La persona a la que se le abrió el portón desde el Portero Virtual (casa '||v_casa||') confirmó que ya está fuera de la privada a las '
  ||to_char(now() at time zone 'America/Mexico_City','HH24:MI')||'. Es una confirmación del visitante; no comprueba su ubicación.';
 insert into public.notificaciones_push(user_id,titulo,mensaje,tipo,referencia,destino)
 select p.id,v_titulo,v_texto,'portero_salida','portero-llamada:'||v.id||':'||p.id,'entregas'
 from public.profiles p
 where p.activo is true and p.estado_registro='aprobado'
  and ((p.rol='residente' and p.casa_id=v.casa_id) or (v.para_admin and p.rol='owner'));
 return jsonb_build_object('ok',true,'salida_at',now());
end $fn$;
revoke all on function public.interfon_portero_llamada_salida(uuid) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_salida(uuid) to service_role;
