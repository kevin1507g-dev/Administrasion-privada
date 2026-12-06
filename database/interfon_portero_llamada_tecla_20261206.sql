-- Portero Virtual: el residente responde al aviso con el teclado.
-- 1 = confirma que recibió el aviso · 2 = rechaza la visita. No abre el portón en ningún caso.

alter table access_private.interfon_portero_llamadas drop constraint if exists interfon_portero_llamadas_estado_check;
alter table access_private.interfon_portero_llamadas add constraint interfon_portero_llamadas_estado_check
 check (estado in ('llamando_principal','llamando_respaldo','entregado','confirmado','rechazado',
  'sin_respuesta','error','fuera_servicio'));

create or replace function public.interfon_portero_llamada_tecla(p_id uuid, p_sid text, p_digito text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype;
begin
 if p_sid is null or p_sid !~ '^CA[0-9a-fA-F]{32}$' then return jsonb_build_object('respuesta','invalida'); end if;
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is null then return jsonb_build_object('respuesta','invalida'); end if;
 -- La tecla debe venir de la llamada en curso (o de la que aún no registra su CallSid).
 if v.call_sid is not null and v.call_sid<>p_sid then return jsonb_build_object('respuesta','invalida'); end if;
 if v.estado in ('confirmado','rechazado') then return jsonb_build_object('respuesta',v.estado); end if;
 if v.estado not like 'llamando%' then return jsonb_build_object('respuesta','invalida'); end if;
 if p_digito='1' then
  update access_private.interfon_portero_llamadas set estado='confirmado',call_sid=coalesce(call_sid,p_sid),
   mensaje=null,actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada' where id=v.historial_id;
  return jsonb_build_object('respuesta','confirmado');
 elsif p_digito='2' then
  update access_private.interfon_portero_llamadas set estado='rechazado',call_sid=coalesce(call_sid,p_sid),
   mensaje=null,actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='rechazada' where id=v.historial_id;
  return jsonb_build_object('respuesta','rechazado');
 end if;
 return jsonb_build_object('respuesta','otra');
end $fn$;
revoke all on function public.interfon_portero_llamada_tecla(uuid,text,text) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_tecla(uuid,text,text) to service_role;

-- Al terminar la llamada, guardar la duración sin cambiar una respuesta ya registrada.
create or replace function public.interfon_portero_llamada_resultado(p_id uuid, p_sid text, p_status text, p_duracion int)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v access_private.interfon_portero_llamadas%rowtype; v_numero text; v_final text;
begin
 select * into v from access_private.interfon_portero_llamadas where id=p_id for update;
 if v.id is not null and v.estado in ('confirmado','rechazado') and p_sid is not null and p_sid=v.call_sid then
  update access_private.interfon_portero_llamadas set duracion_segundos=greatest(coalesce(p_duracion,0),0),actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set duracion_segundos=greatest(coalesce(p_duracion,0),0) where id=v.historial_id;
  return jsonb_build_object('accion','fin','estado',v.estado);
 end if;
 if v.id is null or v.estado not like 'llamando%' then return jsonb_build_object('accion','fin'); end if;
 if (p_sid is null and v.call_sid is not null) or (p_sid is not null and v.call_sid is not null and p_sid<>v.call_sid) then
  return jsonb_build_object('accion','ignorar'); end if;
 if p_status='completed' then
  update access_private.interfon_portero_llamadas set estado='entregado',mensaje=null,
   duracion_segundos=greatest(coalesce(p_duracion,0),0),actualizado_at=now() where id=v.id;
  update access_private.interfon_llamadas_historial set estado='contestada',duracion_segundos=greatest(coalesce(p_duracion,0),0)
   where id=v.historial_id;
  return jsonb_build_object('accion','fin','estado','entregado');
 end if;
 if p_status not in ('busy','no-answer','failed','canceled') then return jsonb_build_object('accion','ignorar'); end if;
 if v.intento<coalesce(array_length(v.telefonos,1),0) and access_private.portero_servicio_activo() then
  v_numero:=access_private.interfon_portero_numero(v.telefonos,v.intento+1);
  if v_numero is not null then
   update access_private.interfon_portero_llamadas set intento=v.intento+1,call_sid=null,
    estado='llamando_respaldo',actualizado_at=now() where id=v.id;
   return jsonb_build_object('accion','llamar','numero',v_numero,'intento',v.intento+1,
    'espera',v.espera,'mensaje',v.mensaje);
  end if;
 end if;
 v_final:=case when not access_private.portero_servicio_activo() then 'fuera_servicio'
  when p_status='failed' and v.intento=coalesce(array_length(v.telefonos,1),0) and v.call_sid is null then 'error'
  else 'sin_respuesta' end;
 update access_private.interfon_portero_llamadas set estado=v_final,mensaje=null,actualizado_at=now() where id=v.id;
 update access_private.interfon_llamadas_historial set estado=case when v_final='error' then 'error' else 'sin_respuesta' end
  where id=v.historial_id;
 return jsonb_build_object('accion','fin','estado',v_final);
end $fn$;
revoke all on function public.interfon_portero_llamada_resultado(uuid,text,text,int) from public,anon,authenticated;
grant execute on function public.interfon_portero_llamada_resultado(uuid,text,text,int) to service_role;
