-- Coral por teléfono: quien llama al número de la privada desde un teléfono
-- VERIFICADO de una casa puede preguntar su saldo y datos de su casa.
-- Nunca se guarda ni se devuelve el número de quien llama.
create table if not exists access_private.coral_tel_llamadas(
 call_sid text primary key check (call_sid ~ '^CA[0-9a-f]{32}$'),
 casa_id uuid references public.casas(id) on delete cascade,
 turnos smallint not null default 0,
 creado_at timestamptz not null default now(),
 actualizado_at timestamptz not null default now()
);
create index if not exists coral_tel_llamadas_casa_idx on access_private.coral_tel_llamadas(casa_id,creado_at desc);
alter table access_private.coral_tel_llamadas enable row level security;
revoke all on access_private.coral_tel_llamadas from public,anon,authenticated;

-- Identifica la casa por el número que llama (comparando con los teléfonos cifrados)
-- y aplica límites: 6 llamadas por casa por hora y 12 preguntas por llamada.
create or replace function public.coral_tel_identificar(p_numero text,p_call_sid text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_num text; v_key text; v_casa uuid; v_numero_casa text; v_turnos int; v_llamadas int;
begin
 if coalesce(p_call_sid,'') !~ '^CA[0-9a-f]{32}$' then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 v_num:=regexp_replace(coalesce(p_numero,''),'[^0-9+]','','g');
 if v_num ~ '^[+]521[0-9]{10}$' then v_num:='+52'||right(v_num,10); end if;
 if v_num ~ '^52[0-9]{10}$' then v_num:='+'||v_num; end if;
 if v_num !~ '^[+]52[0-9]{10}$' then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 select decrypted_secret into v_key from vault.decrypted_secrets where name='interfon_tel_cipher_v1';
 if nullif(v_key,'') is null then return jsonb_build_object('ok',false,'motivo','no_disponible'); end if;
 select t.casa_id into v_casa from access_private.interfon_telefonos t
  where t.destino='casa' and t.casa_id is not null
    and t.verificado_at is not null and t.consentimiento_at is not null
    and right(v_num,4)=t.numero_ultimos4
    and extensions.pgp_sym_decrypt(t.numero_cifrado,v_key)=v_num
  limit 1;
 if v_casa is null then return jsonb_build_object('ok',false,'motivo','no_registrado'); end if;
 select numero::text into v_numero_casa from public.casas where id=v_casa;
 select count(*) into v_llamadas from access_private.coral_tel_llamadas
  where casa_id=v_casa and creado_at>now()-interval '1 hour' and call_sid<>p_call_sid;
 if v_llamadas>=6 then return jsonb_build_object('ok',false,'motivo','limite_llamadas'); end if;
 insert into access_private.coral_tel_llamadas(call_sid,casa_id,turnos) values(p_call_sid,v_casa,1)
 on conflict(call_sid) do update set turnos=access_private.coral_tel_llamadas.turnos+1,actualizado_at=now()
 where access_private.coral_tel_llamadas.casa_id=v_casa
 returning turnos into v_turnos;
 if v_turnos is null then return jsonb_build_object('ok',false,'motivo','llamada'); end if;
 if v_turnos>13 then return jsonb_build_object('ok',false,'motivo','limite_preguntas'); end if;
 return jsonb_build_object('ok',true,'casa_id',v_casa,'casa',v_numero_casa,'turno',v_turnos);
end $$;
revoke all on function public.coral_tel_identificar(text,text) from public,anon,authenticated;
grant execute on function public.coral_tel_identificar(text,text) to service_role;
