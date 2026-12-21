-- "Mes completo": la cuota mensual automática vence el último día del mes y la casa
-- se suspende hasta el día 1 del mes siguiente si no pagó (1 día de gracia).
-- Las demás cuotas (manuales, financiamientos) conservan sus 10 días de gracia.
-- Regla general: fecha de corte = vencimiento + cuotas.dias_gracia.

alter table public.cuotas add column if not exists dias_gracia smallint not null default 10
  check (dias_gracia between 0 and 60);
alter table public.config_cobro_automatico add column if not exists vence_fin_de_mes boolean not null default false;
update public.config_cobro_automatico set vence_fin_de_mes=true where id=1;

create or replace function public.generar_cuotas_mensuales()
returns void language plpgsql security definer set search_path to 'public' as $function$
declare cfg record; concepto_mes text; fecha_vencimiento date; fin_mes date; v_period date; v_gracia smallint;
begin
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('administracion-residencial:monthly-dues-generator',0));
 select * into cfg from public.config_cobro_automatico where id=1;
 if not found or cfg.activo is not true then return; end if;
 v_period:=pg_catalog.date_trunc('month',current_date)::date;
 concepto_mes:=cfg.concepto_base||' '||pg_catalog.to_char(v_period,'YYYY-MM');
 fin_mes:=(pg_catalog.date_trunc('month',current_date)+interval '1 month - 1 day')::date;
 if cfg.vence_fin_de_mes then fecha_vencimiento:=fin_mes; v_gracia:=1;
 else fecha_vencimiento:=v_period+(cfg.dia_vencimiento-1); v_gracia:=10; end if;
 insert into public.cuotas(casa_id,residente_id,concepto,monto,vencimiento,estado,cobro_automatico_periodo,dias_gracia)
 select c.id,null,concepto_mes,cfg.monto,fecha_vencimiento,'pendiente',v_period,v_gracia
 from public.casas c where c.activo is true
  and (c.pagado_hasta is null or c.pagado_hasta<fin_mes)
  and not exists(
   select 1 from public.cuotas q where q.casa_id=c.id
    and (q.cobro_automatico_periodo=v_period or
     lower(pg_catalog.regexp_replace(btrim(q.concepto),'[[:space:]]+',' ','g'))=
     lower(pg_catalog.regexp_replace(btrim(concepto_mes),'[[:space:]]+',' ','g'))))
 on conflict do nothing;
end $function$;

-- Sustituye "vencimiento <= hoy - 10" por "vencimiento + dias_gracia <= hoy" en todas las reglas de mora.
do $$
declare f record; d text; n text;
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace s on s.oid=p.pronamespace
   where s.nspname in ('public','access_private') and p.proname in
   ('sincronizar_controles_por_mora','controles_bloqueos_resumen','controles_otorgar_dias_mora',
    'eligibility_casa','interfon_casa_bloqueo','corte_candidatas','corte_llamadas_panel','reporte_pago_aplicar')
 loop
  d:=pg_get_functiondef(f.oid);
  n:=regexp_replace(d,'q\.vencimiento\s*<=\s*\(\(now\(\) at time zone ''America/Mexico_City''\)::date\s*-\s*10\)',
     'q.vencimiento + q.dias_gracia <= (now() at time zone ''America/Mexico_City'')::date','g');
  n:=regexp_replace(n,'q\.vencimiento<=today-10','q.vencimiento+q.dias_gracia<=today','g');
  n:=regexp_replace(n,'q\.vencimiento\+10 as corte','q.vencimiento+q.dias_gracia as corte','g');
  n:=replace(n,'select monto, concepto_base, dia_vencimiento into cfg','select monto, concepto_base, dia_vencimiento, vence_fin_de_mes into cfg');
  n:=replace(n,'a_per[k] + (coalesce(cfg.dia_vencimiento, 10) - 1)',
     'case when cfg.vence_fin_de_mes then (a_per[k] + interval ''1 month - 1 day'')::date else a_per[k] + (coalesce(cfg.dia_vencimiento, 10) - 1) end');
  if n=d then raise exception 'Sin cambios en %',f.proname; end if;
  if n ~ 'vencimiento\s*<=[^;\n]*-\s*10' then raise exception 'Quedó una regla de 10 días en %',f.proname; end if;
  execute n;
 end loop;
end $$;

-- Mensaje de la llamada: habla de "último día para pagar" (un día antes del corte).
create or replace function access_private.corte_mensaje(p_casa text,p_saldo numeric,p_corte date,p_dias int)
returns text language sql immutable set search_path='' as $$
 with f as(select p_corte-1 as limite)
 select 'Hola, le llama la administración de Privada Valle de los Beteles con un aviso para la casa '||p_casa||'. '||
  'Tiene un saldo pendiente de '||trunc(p_saldo)::bigint||' pesos'||
  case when round((p_saldo-trunc(p_saldo))*100)>0 then ' con '||round((p_saldo-trunc(p_saldo))*100)::int||' centavos' else '' end||'. '||
  case when p_dias=1 then 'Hoy es su último día para pagar. '
   else 'Su último día para pagar es el '||extract(day from f.limite)::int||' de '||
    (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from f.limite)::int]||'. ' end||
  'Si no se registra su pago, a partir del '||extract(day from p_corte)::int||' de '||
  (array['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'])[extract(month from p_corte)::int]||
  ' el acceso digital y los controles del portón de su casa se suspenderán automáticamente. '||
  'Puede pagar y enviar su comprobante desde la plataforma. Si ya pagó, ignore este mensaje. Gracias.'
 from f
$$;
