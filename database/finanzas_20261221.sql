-- Finanzas (solo Sistema Admin): movimientos de dinero, ajustes, correcciones auditadas y financiamientos.
-- Ingresos = pagos registrados; egresos = gastos; ajustes = entradas/salidas manuales con motivo.
-- Las correcciones cambian el número real (pago, gasto o ajuste) y guardan el antes/después.
-- Un financiamiento crea cuotas normales (enganche + parcialidades) en la casa: el residente las ve
-- y las paga con el flujo de siempre (reportar pago / aprobación).

create table if not exists public.finanzas_ajustes(
 id uuid primary key default gen_random_uuid(),
 fecha date not null default current_date,
 tipo text not null check (tipo in ('ingreso','egreso')),
 monto numeric(12,2) not null check (monto>0 and monto<10000000),
 concepto text not null check (length(btrim(concepto)) between 2 and 160),
 motivo text not null check (length(btrim(motivo)) between 3 and 300),
 casa_id uuid references public.casas(id),
 creado_por uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 anulado boolean not null default false,
 anulado_por uuid references public.profiles(id),
 anulado_el timestamptz,
 anulado_motivo text
);
alter table public.finanzas_ajustes enable row level security;

create table if not exists public.finanzas_auditoria(
 id bigint generated always as identity primary key,
 accion text not null,
 origen text not null,
 origen_id text,
 antes jsonb,
 despues jsonb,
 motivo text,
 actor uuid references public.profiles(id),
 created_at timestamptz not null default now()
);
alter table public.finanzas_auditoria enable row level security;

create table if not exists public.financiamientos(
 id uuid primary key default gen_random_uuid(),
 folio bigint generated always as identity,
 casa_id uuid not null references public.casas(id),
 tipo text not null check (tipo in ('control','servicio','otro')),
 concepto text not null check (length(btrim(concepto)) between 2 and 120),
 monto_total numeric(12,2) not null check (monto_total>0 and monto_total<1000000),
 enganche numeric(12,2) not null default 0 check (enganche>=0),
 num_pagos int not null check (num_pagos between 1 and 48),
 frecuencia text not null check (frecuencia in ('mensual','quincenal','semanal')),
 primer_vencimiento date not null,
 nota text check (nota is null or length(nota)<=300),
 estado text not null default 'activo' check (estado in ('activo','cancelado')),
 creado_por uuid references public.profiles(id),
 created_at timestamptz not null default now(),
 cancelado_por uuid references public.profiles(id),
 cancelado_el timestamptz,
 cancelado_motivo text,
 check (enganche<monto_total)
);
alter table public.financiamientos enable row level security;

alter table public.cuotas add column if not exists financiamiento_id uuid references public.financiamientos(id);
create index if not exists cuotas_financiamiento_idx on public.cuotas(financiamiento_id) where financiamiento_id is not null;

-- Residentes: ver los financiamientos de su casa (concepto, plazos). Sistema Admin: todos.
drop policy if exists financiamientos_select on public.financiamientos;
create policy financiamientos_select on public.financiamientos for select to authenticated
 using (public.current_user_role()='owner'
  or (public.current_user_role()='residente' and casa_id=public.current_user_house_id()));
drop policy if exists finanzas_ajustes_owner_select on public.finanzas_ajustes;
create policy finanzas_ajustes_owner_select on public.finanzas_ajustes for select to authenticated
 using (public.current_user_role()='owner');
drop policy if exists finanzas_auditoria_owner_select on public.finanzas_auditoria;
create policy finanzas_auditoria_owner_select on public.finanzas_auditoria for select to authenticated
 using (public.current_user_role()='owner');
revoke insert,update,delete on public.finanzas_ajustes,public.finanzas_auditoria,public.financiamientos from anon,authenticated;
grant select on public.finanzas_ajustes,public.finanzas_auditoria,public.financiamientos to authenticated;

create or replace function access_private.finanzas_owner()
returns uuid language plpgsql stable security definer set search_path='' as $$
declare v uuid;
begin
 select p.id into v from public.profiles p
  where p.id=auth.uid() and p.rol='owner' and p.activo is true and coalesce(p.estado_registro,'aprobado')='aprobado';
 if v is null then raise exception 'Solo Sistema Admin puede usar Finanzas.'; end if;
 return v;
end $$;
revoke all on function access_private.finanzas_owner() from public,anon,authenticated;

-- Todo lo de la ventana en una sola consulta.
create or replace function public.finanzas_resumen(p_desde date default null, p_hasta date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
 v_desde date:=coalesce(p_desde,date '2000-01-01');
 v_hasta date:=coalesce(p_hasta,current_date+3650);
 v_base text;
 r jsonb;
begin
 perform access_private.finanzas_owner();
 if v_hasta<v_desde then raise exception 'La fecha final es anterior a la inicial.'; end if;
 select lower(btrim(concepto_base)) into v_base from public.config_cobro_automatico where id=1;
 with mov as (
  select 'pago'::text origen, p.id::text origen_id, p.fecha, 'ingreso'::text tipo, p.monto,
   coalesce(q.concepto,'Pago sin cuota') concepto,
   case when q.financiamiento_id is not null then 'Financiamientos'
        when q.cobro_automatico_periodo is not null or (v_base is not null and lower(q.concepto) like v_base||'%') then 'Mensualidades'
        else 'Otras cuotas' end categoria,
   coalesce(p.metodo,'') metodo, coalesce(p.referencia,'') referencia,
   c.numero casa, p.created_at
  from public.pagos p left join public.cuotas q on q.id=p.cuota_id left join public.casas c on c.id=p.casa_id
  where p.fecha between v_desde and v_hasta
  union all
  select 'gasto', g.id::text, g.fecha, 'egreso', g.monto, g.concepto, coalesce(nullif(btrim(g.categoria),''),'Sin categoría'),
   coalesce(g.proveedor,''), coalesce(g.referencia,''), null, g.created_at
  from public.gastos g where g.fecha between v_desde and v_hasta
  union all
  select 'ajuste', a.id::text, a.fecha, a.tipo, a.monto, a.concepto, 'Ajustes', a.motivo, '', c.numero, a.created_at
  from public.finanzas_ajustes a left join public.casas c on c.id=a.casa_id
  where not a.anulado and a.fecha between v_desde and v_hasta
 ), saldo as (
  select q.id, q.casa_id, q.concepto, q.vencimiento, q.financiamiento_id, q.cobro_automatico_periodo,
   greatest(0,q.monto-coalesce((select sum(p.monto) from public.pagos p where p.cuota_id=q.id),0)) saldo
  from public.cuotas q where q.archivada is not true
 ), fin as (
  select f.*, c.numero casa,
   (select coalesce(sum(q.monto),0) from public.cuotas q where q.financiamiento_id=f.id and q.archivada is not true) cargado,
   (select coalesce(sum(p.monto),0) from public.pagos p join public.cuotas q on q.id=p.cuota_id where q.financiamiento_id=f.id) pagado,
   (select count(*) from public.cuotas q where q.financiamiento_id=f.id and q.archivada is not true) cuotas_total,
   (select count(*) from saldo s where s.financiamiento_id=f.id and s.saldo<=0.009) cuotas_pagadas,
   (select min(s.vencimiento) from saldo s where s.financiamiento_id=f.id and s.saldo>0.009) proximo
  from public.financiamientos f join public.casas c on c.id=f.casa_id
 )
 select jsonb_build_object(
  'desde',v_desde,'hasta',v_hasta,
  'movimientos',coalesce((select jsonb_agg(to_jsonb(m) order by m.fecha desc, m.created_at desc)
    from (select * from mov order by fecha desc, created_at desc limit 3000) m),'[]'::jsonb),
  'por_cobrar',jsonb_build_object(
    'total',(select coalesce(sum(saldo),0) from saldo),
    'vencido',(select coalesce(sum(saldo),0) from saldo where vencimiento<current_date),
    'mensualidades',(select coalesce(sum(saldo),0) from saldo where financiamiento_id is null
       and (cobro_automatico_periodo is not null or (v_base is not null and lower(concepto) like v_base||'%'))),
    'financiamientos',(select coalesce(sum(saldo),0) from saldo where financiamiento_id is not null),
    'casas',coalesce((select jsonb_agg(x order by x.saldo desc) from (
       select c.numero casa, sum(s.saldo) saldo, sum(s.saldo) filter (where s.vencimiento<current_date) vencido
       from saldo s join public.casas c on c.id=s.casa_id where s.saldo>0.009 group by c.numero) x),'[]'::jsonb)),
  'financiamientos',coalesce((select jsonb_agg(jsonb_build_object('id',id,'folio',folio,'casa',casa,'tipo',tipo,'concepto',concepto,
     'monto_total',monto_total,'enganche',enganche,'num_pagos',num_pagos,'frecuencia',frecuencia,'primer_vencimiento',primer_vencimiento,
     'nota',nota,'estado',case when estado='cancelado' then 'cancelado' when cuotas_total>0 and cuotas_pagadas=cuotas_total then 'liquidado' else 'activo' end,
     'cargado',cargado,'pagado',pagado,'cuotas_total',cuotas_total,'cuotas_pagadas',cuotas_pagadas,'proximo',proximo,
     'created_at',created_at) order by created_at desc) from fin),'[]'::jsonb),
  'auditoria',coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at desc) from (
     select fa.id,fa.accion,fa.origen,fa.origen_id,fa.antes,fa.despues,fa.motivo,fa.created_at,pr.nombre actor
     from public.finanzas_auditoria fa left join public.profiles pr on pr.id=fa.actor
     order by fa.created_at desc limit 200) a),'[]'::jsonb),
  'casas',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'numero',c.numero) order by
     case when c.numero ~ '^[0-9]+$' then lpad(c.numero,6,'0') else c.numero end) from public.casas c where c.activo),'[]'::jsonb)
 ) into r;
 return r;
end $$;

create or replace function public.finanzas_ajuste_crear(p_tipo text, p_monto numeric, p_fecha date, p_concepto text, p_motivo text, p_casa uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=access_private.finanzas_owner(); v public.finanzas_ajustes;
begin
 if p_tipo not in ('ingreso','egreso') then raise exception 'Tipo de ajuste inválido.'; end if;
 if p_monto is null or p_monto<=0 then raise exception 'El monto debe ser mayor a cero.'; end if;
 if length(btrim(coalesce(p_motivo,'')))<3 then raise exception 'Escribe el motivo del ajuste.'; end if;
 insert into public.finanzas_ajustes(fecha,tipo,monto,concepto,motivo,casa_id,creado_por)
 values (coalesce(p_fecha,current_date),p_tipo,round(p_monto,2),btrim(p_concepto),btrim(p_motivo),p_casa,v_actor)
 returning * into v;
 insert into public.finanzas_auditoria(accion,origen,origen_id,despues,motivo,actor)
 values ('crear','ajuste',v.id::text,to_jsonb(v),v.motivo,v_actor);
 return jsonb_build_object('ok',true,'id',v.id);
end $$;

create or replace function public.finanzas_ajuste_anular(p_id uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=access_private.finanzas_owner(); v_antes public.finanzas_ajustes; v public.finanzas_ajustes;
begin
 if length(btrim(coalesce(p_motivo,'')))<3 then raise exception 'Escribe el motivo.'; end if;
 select * into v_antes from public.finanzas_ajustes where id=p_id for update;
 if v_antes.id is null or v_antes.anulado then raise exception 'El ajuste no existe o ya está anulado.'; end if;
 update public.finanzas_ajustes set anulado=true,anulado_por=v_actor,anulado_el=now(),anulado_motivo=btrim(p_motivo)
  where id=p_id returning * into v;
 insert into public.finanzas_auditoria(accion,origen,origen_id,antes,despues,motivo,actor)
 values ('anular','ajuste',p_id::text,to_jsonb(v_antes),to_jsonb(v),btrim(p_motivo),v_actor);
 return jsonb_build_object('ok',true);
end $$;

-- Cambiar el número real de un pago, gasto o ajuste (con antes/después en la auditoría).
create or replace function public.finanzas_corregir(p_origen text, p_id text, p_monto numeric, p_motivo text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=access_private.finanzas_owner(); v_antes jsonb; v_despues jsonb;
begin
 if p_monto is null or p_monto<=0 or p_monto>=10000000 then raise exception 'El monto debe ser mayor a cero.'; end if;
 if length(btrim(coalesce(p_motivo,'')))<3 then raise exception 'Escribe el motivo de la corrección.'; end if;
 if p_origen='pago' then
  select to_jsonb(p) into v_antes from public.pagos p where p.id=p_id::bigint for update;
  if v_antes is null then raise exception 'El pago no existe.'; end if;
  update public.pagos set monto=round(p_monto,2) where id=p_id::bigint;
  select to_jsonb(p) into v_despues from public.pagos p where p.id=p_id::bigint;
 elsif p_origen='gasto' then
  select to_jsonb(g) into v_antes from public.gastos g where g.id=p_id::bigint for update;
  if v_antes is null then raise exception 'El gasto no existe.'; end if;
  update public.gastos set monto=round(p_monto,2) where id=p_id::bigint;
  select to_jsonb(g) into v_despues from public.gastos g where g.id=p_id::bigint;
 elsif p_origen='ajuste' then
  select to_jsonb(a) into v_antes from public.finanzas_ajustes a where a.id=p_id::uuid and not a.anulado for update;
  if v_antes is null then raise exception 'El ajuste no existe o está anulado.'; end if;
  update public.finanzas_ajustes set monto=round(p_monto,2) where id=p_id::uuid;
  select to_jsonb(a) into v_despues from public.finanzas_ajustes a where a.id=p_id::uuid;
 else
  raise exception 'Solo se pueden corregir pagos, gastos o ajustes.';
 end if;
 insert into public.finanzas_auditoria(accion,origen,origen_id,antes,despues,motivo,actor)
 values ('corregir',p_origen,p_id,v_antes,v_despues,btrim(p_motivo),v_actor);
 return jsonb_build_object('ok',true,'antes',(v_antes->>'monto')::numeric,'despues',round(p_monto,2));
end $$;

-- Financiar un control o servicio: enganche (si hay) + parcialidades como cuotas de la casa.
create or replace function public.finanzas_financiar(p_casa uuid, p_tipo text, p_concepto text, p_total numeric,
 p_enganche numeric, p_pagos int, p_frecuencia text, p_primer date, p_nota text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_actor uuid:=access_private.finanzas_owner();
 v public.financiamientos;
 v_eng numeric:=round(coalesce(p_enganche,0),2);
 v_resto numeric; v_parte numeric; v_monto numeric; v_fecha date; i int; v_creadas int:=0;
begin
 if not exists(select 1 from public.casas where id=p_casa and activo) then raise exception 'Selecciona una casa activa.'; end if;
 if p_total is null or p_total<=0 then raise exception 'El monto total debe ser mayor a cero.'; end if;
 if v_eng<0 or v_eng>=p_total then raise exception 'El enganche debe ser menor al total.'; end if;
 if p_pagos is null or p_pagos<1 or p_pagos>48 then raise exception 'El número de pagos debe ser de 1 a 48.'; end if;
 if p_primer is null or p_primer<current_date-31 then raise exception 'Indica la fecha del primer pago.'; end if;
 insert into public.financiamientos(casa_id,tipo,concepto,monto_total,enganche,num_pagos,frecuencia,primer_vencimiento,nota,creado_por)
 values (p_casa,p_tipo,btrim(p_concepto),round(p_total,2),v_eng,p_pagos,p_frecuencia,p_primer,nullif(btrim(coalesce(p_nota,'')),''),v_actor)
 returning * into v;
 -- Un solo aviso al residente (no uno por parcialidad).
 perform set_config('app.reporte_pago_silencio','1',true);
 if v_eng>0 then
  insert into public.cuotas(casa_id,concepto,monto,vencimiento,estado,financiamiento_id)
  values (p_casa,'Enganche '||v.concepto||' · F'||v.folio,v_eng,current_date,'pendiente',v.id);
  v_creadas:=v_creadas+1;
 end if;
 v_resto:=round(v.monto_total-v_eng,2);
 v_parte:=floor(v_resto/p_pagos*100)/100;
 for i in 1..p_pagos loop
  v_monto:=case when i=p_pagos then v_resto-v_parte*(p_pagos-1) else v_parte end;
  v_fecha:=case p_frecuencia when 'mensual' then (p_primer+make_interval(months=>i-1))::date
                             when 'quincenal' then p_primer+15*(i-1) else p_primer+7*(i-1) end;
  insert into public.cuotas(casa_id,concepto,monto,vencimiento,estado,financiamiento_id)
  values (p_casa,v.concepto||' ('||i||'/'||p_pagos||') · F'||v.folio,v_monto,v_fecha,'pendiente',v.id);
  v_creadas:=v_creadas+1;
 end loop;
 perform set_config('app.reporte_pago_silencio','',true);
 insert into public.notificaciones_push(user_id,titulo,mensaje,tipo,referencia,destino)
 select p.id,'🧾 Nuevo financiamiento',
  v.concepto||': $'||trim(to_char(v.monto_total,'999999990.00'))
   ||case when v_eng>0 then ' (enganche $'||trim(to_char(v_eng,'999999990.00'))||')' else '' end
   ||' en '||p_pagos||' pago'||case when p_pagos>1 then 's '||
   case p_frecuencia when 'mensual' then 'mensuales' when 'quincenal' then 'quincenales' else 'semanales' end else '' end
   ||' de $'||trim(to_char(v_parte,'999999990.00'))||'. Primer pago: '||to_char(p_primer,'DD/MM/YYYY')||'.',
  'nueva_cuota','financiamiento:'||v.id::text||':'||p.id::text,'cuotas'
 from public.profiles p
 where p.rol='residente' and p.activo and coalesce(p.estado_registro,'aprobado')='aprobado' and p.casa_id=p_casa
 on conflict do nothing;
 insert into public.finanzas_auditoria(accion,origen,origen_id,despues,motivo,actor)
 values ('financiar','financiamiento',v.id::text,to_jsonb(v),coalesce(v.nota,'Financiamiento'),v_actor);
 return jsonb_build_object('ok',true,'id',v.id,'folio',v.folio,'cuotas',v_creadas,'parcialidad',v_parte);
end $$;

-- Cancelar: se archivan las cuotas sin pagos; lo ya pagado se conserva.
create or replace function public.finanzas_financiamiento_cancelar(p_id uuid, p_motivo text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=access_private.finanzas_owner(); v_antes public.financiamientos; v_arch int;
begin
 if length(btrim(coalesce(p_motivo,'')))<3 then raise exception 'Escribe el motivo de la cancelación.'; end if;
 select * into v_antes from public.financiamientos where id=p_id for update;
 if v_antes.id is null or v_antes.estado='cancelado' then raise exception 'El financiamiento no existe o ya está cancelado.'; end if;
 update public.financiamientos set estado='cancelado',cancelado_por=v_actor,cancelado_el=now(),cancelado_motivo=btrim(p_motivo) where id=p_id;
 with c as (
  update public.cuotas q set archivada=true,archivada_el=now(),archivada_por=v_actor
  where q.financiamiento_id=p_id and q.archivada is not true
   and not exists(select 1 from public.pagos p where p.cuota_id=q.id)
  returning 1) select count(*) into v_arch from c;
 insert into public.finanzas_auditoria(accion,origen,origen_id,antes,despues,motivo,actor)
 values ('cancelar','financiamiento',p_id::text,to_jsonb(v_antes),jsonb_build_object('cuotas_archivadas',v_arch),btrim(p_motivo),v_actor);
 return jsonb_build_object('ok',true,'cuotas_archivadas',v_arch);
end $$;

revoke all on function public.finanzas_resumen(date,date) from public,anon;
revoke all on function public.finanzas_ajuste_crear(text,numeric,date,text,text,uuid) from public,anon;
revoke all on function public.finanzas_ajuste_anular(uuid,text) from public,anon;
revoke all on function public.finanzas_corregir(text,text,numeric,text) from public,anon;
revoke all on function public.finanzas_financiar(uuid,text,text,numeric,numeric,int,text,date,text) from public,anon;
revoke all on function public.finanzas_financiamiento_cancelar(uuid,text) from public,anon;
grant execute on function public.finanzas_resumen(date,date) to authenticated;
grant execute on function public.finanzas_ajuste_crear(text,numeric,date,text,text,uuid) to authenticated;
grant execute on function public.finanzas_ajuste_anular(uuid,text) to authenticated;
grant execute on function public.finanzas_corregir(text,text,numeric,text) to authenticated;
grant execute on function public.finanzas_financiar(uuid,text,text,numeric,numeric,int,text,date,text) to authenticated;
grant execute on function public.finanzas_financiamiento_cancelar(uuid,text) to authenticated;

-- El folio de financiamientos empieza en 1 (las pruebas con rollback no consumen folios reales).
alter table public.financiamientos alter column folio restart with 1;
