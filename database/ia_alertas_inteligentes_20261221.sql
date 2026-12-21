-- Alertas diarias de la IA con la regla real de corte (vencimiento + días de gracia),
-- comprobantes por revisar y casas que se suspenden mañana. Solo informan: no ejecutan cambios.
create or replace function public.ia_generar_alertas()
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare hoy date:=(now() at time zone 'America/Mexico_City')::date;
        cuotas_count int:=0; eventos_count int:=0; avisos_count int:=0; admin_count int:=0;
        mes_inicio date; mes_fin date;
begin
 -- Cuotas por vencer o vencidas: residentes de la casa, con su último día real para pagar.
 insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
 select p.id,'cuota','Cuota '||q.id::text||' · Casa '||c.numero,
  case
   when q.vencimiento+q.dias_gracia<=hoy then 'Acceso digital suspendido por adeudo desde el '||to_char(q.vencimiento+q.dias_gracia,'DD/MM/YYYY')
     ||'. Se reactiva al registrar o aprobar tu pago.'
   when q.vencimiento+q.dias_gracia=hoy+1 then 'Hoy es tu último día para pagar. A partir de mañana '||to_char(hoy+1,'DD/MM/YYYY')
     ||' se suspende el acceso digital.'
   else 'Tu último día para pagar es el '||to_char(q.vencimiento+q.dias_gracia-1,'DD/MM/YYYY')||'.'
  end||' Saldo: $'||round(greatest(q.monto-coalesce(pg.pagado,0),0),2)::text||' MXN.',
  hoy
 from public.cuotas q join public.casas c on c.id=q.casa_id
 join public.profiles p on p.casa_id=c.id and p.rol='residente' and p.activo and p.estado_registro='aprobado'
 left join lateral(select sum(monto) as pagado from public.pagos where cuota_id=q.id) pg on true
 where coalesce(q.archivada,false)=false and c.activo
  and q.vencimiento+q.dias_gracia between hoy-30 and hoy+3
  and q.monto>coalesce(pg.pagado,0)+0.009
 on conflict(usuario_id,tipo,fecha,titulo) do nothing;
 get diagnostics cuotas_count=row_count;

 -- Pendientes administrativos para owner (sin cambios automáticos).
 insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
 select p.id,'pendientes','Pendientes administrativos',
  'Residentes sin aprobar: '||(select count(*) from public.profiles where rol='residente' and estado_registro='pendiente')
  ||'; solicitudes de huella: '||(select count(*) from public.solicitudes_huella where estado='pendiente_captura')
  ||'; reservaciones pendientes: '||(select count(*) from public.reservaciones where estado='pendiente')||'.',hoy
 from public.profiles p where p.rol='owner' and p.activo and p.estado_registro='aprobado'
 on conflict(usuario_id,tipo,fecha,titulo) do nothing;
 get diagnostics avisos_count=row_count;

 -- Owner y Admin: comprobantes por revisar y casas que se suspenden mañana.
 insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
 select p.id,'comprobantes','Comprobantes por revisar',
  r.n::text||' comprobante(s) por $'||r.total::text||' MXN esperan revisión en Cuotas → Pagos reportados.',hoy
 from public.profiles p
 cross join lateral (select count(*) n, round(coalesce(sum(monto),0),2) total from public.reportes_pago where estado='pendiente') r
 where p.rol in ('owner','admin') and p.activo and p.estado_registro='aprobado' and r.n>0
 on conflict(usuario_id,tipo,fecha,titulo) do nothing;
 get diagnostics admin_count=row_count;

 insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
 select p.id,'corte','Cortes de mañana',
  'Mañana '||to_char(hoy+1,'DD/MM/YYYY')||' se suspende el acceso digital de: casa '||s.casas||', si no registran su pago hoy.',hoy
 from public.profiles p
 cross join lateral (
  select string_agg(distinct c.numero,', ' order by c.numero) casas
  from public.cuotas q join public.casas c on c.id=q.casa_id
  left join lateral(select sum(monto) as pagado from public.pagos where cuota_id=q.id) pg on true
  where coalesce(q.archivada,false)=false and c.activo and q.vencimiento+q.dias_gracia=hoy+1
   and q.monto>coalesce(pg.pagado,0)+0.009
   and not exists(select 1 from public.prorrogas_mora_controles g where g.casa_id=c.id and g.revocado_en is null and g.vigente_hasta>now())
 ) s
 where p.rol in ('owner','admin') and p.activo and p.estado_registro='aprobado' and s.casas is not null
 on conflict(usuario_id,tipo,fecha,titulo) do nothing;

 -- Eventos del día y siguiente: solo recordatorios.
 insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
 select p.id,'evento','Evento '||e.id::text||': '||left(e.titulo,100),
  'Programado el '||e.fecha::text||coalesce(' a las '||e.hora::text,'')||'. Verifica la sección Eventos.',hoy
 from public.eventos e cross join public.profiles p
 where e.estado='programado' and e.fecha between hoy and hoy+1
  and p.activo and p.estado_registro='aprobado' and p.rol in ('owner','admin','residente')
 on conflict(usuario_id,tipo,fecha,titulo) do nothing;
 get diagnostics eventos_count=row_count;

 -- Resumen mensual informativo el día 1.
 if extract(day from hoy)=1 then
   mes_inicio:=(date_trunc('month',hoy::timestamp)-interval '1 month')::date;
   mes_fin:=(date_trunc('month',hoy::timestamp))::date;
   insert into public.ia_alertas(usuario_id,tipo,titulo,detalle,fecha)
   select p.id,'reporte_mensual','Resumen financiero '||to_char(mes_inicio,'YYYY-MM'),
   'Pagos registrados: $'||coalesce((select round(sum(monto),2) from public.pagos where fecha>=mes_inicio and fecha<mes_fin),0)::text
   ||'; gastos registrados: $'||coalesce((select round(sum(monto),2) from public.gastos where fecha>=mes_inicio and fecha<mes_fin),0)::text
   ||'. Verificar conciliación bancaria antes de su distribución.',hoy
   from public.profiles p where p.rol='owner' and p.activo and p.estado_registro='aprobado'
   on conflict(usuario_id,tipo,fecha,titulo) do nothing;
 end if;
 return pg_catalog.jsonb_build_object('ok',true,'cuotas',cuotas_count,'eventos',eventos_count,
  'pendientes',avisos_count,'comprobantes',admin_count,'fecha',hoy);
end $function$;
revoke all on function public.ia_generar_alertas() from public, anon, authenticated;
