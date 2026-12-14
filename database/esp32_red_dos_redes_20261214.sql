-- V13: el ESP32 informa a qué red está conectado (router principal o repetidor).
alter table access_private.esp32_red_estado add column if not exists red text check (red in ('principal','repetidor'));
drop function if exists public.esp32_red_reportar(text,int,int,bigint,text,jsonb);
create or replace function public.esp32_red_reportar(
  p_token text, p_rssi int, p_reinicios_wifi int, p_uptime bigint, p_reset text, p_caidas jsonb, p_red text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c jsonb; v_fin timestamptz; v_seg int; v_hace int; v_tipo text; v_n int := 0;
  v_rssi int := case when p_rssi between -127 and 0 then p_rssi end;
  v_up bigint := case when p_uptime between 0 and 315360000 then p_uptime end;
  v_red text := case when p_red in ('principal','repetidor') then p_red end;
  v_reset text := case when p_reset in ('encendido','software','error','watchdog','bajo_voltaje','externo','otro') then p_reset end;
begin
  if not access_private.huella_token_ok(p_token) then raise exception 'Credencial de equipo inválida.'; end if;
  insert into access_private.esp32_red_estado as e (singleton, rssi, rssi_at, reinicios_wifi, uptime_s, red, updated_at)
    values (true, v_rssi, case when v_rssi is not null then now() end, greatest(coalesce(p_reinicios_wifi,0),0), v_up, v_red, now())
  on conflict (singleton) do update set
    rssi = coalesce(excluded.rssi, e.rssi), rssi_at = coalesce(excluded.rssi_at, e.rssi_at),
    reinicios_wifi = excluded.reinicios_wifi, uptime_s = excluded.uptime_s, red = excluded.red, updated_at = now();
  if v_reset is not null then
    update access_private.esp32_red_estado set reset_reason = v_reset,
      boot_at = now() - make_interval(secs => coalesce(v_up,0)) where singleton;
    insert into access_private.esp32_red_eventos (tipo, inicio, motivo, rssi)
      values ('reinicio', now() - make_interval(secs => coalesce(v_up,0)), v_reset, v_rssi);
  end if;
  if jsonb_typeof(p_caidas) = 'array' then
    for c in select value from jsonb_array_elements(p_caidas) limit 20 loop
      v_tipo := c->>'tipo';
      continue when v_tipo not in ('wifi','internet');
      continue when coalesce(c->>'segundos','') !~ '^[0-9]{1,7}$' or coalesce(c->>'hace','') !~ '^[0-9]{1,7}$';
      v_seg := (c->>'segundos')::int; v_hace := (c->>'hace')::int;
      v_fin := now() - make_interval(secs => v_hace);
      insert into access_private.esp32_red_eventos (tipo, inicio, segundos, motivo, rssi)
        values (v_tipo, v_fin - make_interval(secs => v_seg), v_seg,
          case when (c->>'motivo') ~ '^[0-9]{1,3}$' then c->>'motivo' end,
          case when (c->>'rssi') ~ '^-?[0-9]{1,3}$' and (c->>'rssi')::int between -127 and 0 then (c->>'rssi')::int end);
      v_n := v_n + 1;
    end loop;
  end if;
  delete from access_private.esp32_red_eventos where inicio < now() - interval '30 days';
  return jsonb_build_object('ok', true, 'caidas', v_n);
end $$;
revoke all on function public.esp32_red_reportar(text,int,int,bigint,text,jsonb,text) from public;
grant execute on function public.esp32_red_reportar(text,int,int,bigint,text,jsonb,text) to anon, authenticated;

