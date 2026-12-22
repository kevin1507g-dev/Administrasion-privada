-- Coral en la nube: asistente personal de Sistema Admin.
-- Solo las funciones coral-nube y coral-pc (service_role) leen o escriben estas tablas.
create table public.coral_mensajes(
 id bigint generated always as identity primary key,
 usuario_id uuid not null references auth.users(id) on delete cascade,
 rol text not null check(rol in('user','assistant')),
 contenido text not null check(char_length(contenido)<=12000),
 creado_at timestamptz not null default now());
create index coral_mensajes_usuario_idx on public.coral_mensajes(usuario_id,id desc);

create table public.coral_memoria(
 id bigint generated always as identity primary key,
 usuario_id uuid not null references auth.users(id) on delete cascade,
 contenido text not null check(char_length(contenido) between 2 and 500),
 creado_at timestamptz not null default now());
create index coral_memoria_usuario_idx on public.coral_memoria(usuario_id,id desc);

create table public.coral_recordatorios(
 id bigint generated always as identity primary key,
 usuario_id uuid not null references auth.users(id) on delete cascade,
 mensaje text not null check(char_length(mensaje) between 1 and 300),
 proximo_at timestamptz not null,
 repetir text not null default 'no' check(repetir in('no','diario','semanal','mensual')),
 activo boolean not null default true,
 ultimo_at timestamptz,
 creado_at timestamptz not null default now());
create index coral_recordatorios_usuario_idx on public.coral_recordatorios(usuario_id);
create index coral_recordatorios_proximo_idx on public.coral_recordatorios(proximo_at) where activo;

create table public.coral_pc(
 usuario_id uuid primary key references auth.users(id) on delete cascade,
 nombre text,
 token_hash text unique,
 codigo_hash text unique,
 codigo_vence_at timestamptz,
 herramientas jsonb not null default '[]',
 estado jsonb not null default '{}',
 visto_at timestamptz);

create table public.coral_ordenes(
 id uuid primary key default gen_random_uuid(),
 usuario_id uuid not null references auth.users(id) on delete cascade,
 herramienta text not null,
 argumentos jsonb not null default '{}',
 riesgo text not null check(riesgo in('safe','sensitive','critical')),
 estado text not null check(estado in('por_aprobar','pendiente','en_curso','hecha','error','rechazada')),
 aprobada boolean not null default false,
 resultado text,
 creada_at timestamptz not null default now(),
 vence_at timestamptz not null,
 terminada_at timestamptz);
create index coral_ordenes_usuario_idx on public.coral_ordenes(usuario_id,estado,creada_at desc);

alter table public.coral_mensajes enable row level security;
alter table public.coral_memoria enable row level security;
alter table public.coral_recordatorios enable row level security;
alter table public.coral_pc enable row level security;
alter table public.coral_ordenes enable row level security;
revoke all on public.coral_mensajes,public.coral_memoria,public.coral_recordatorios,public.coral_pc,public.coral_ordenes from anon,authenticated;

-- Encola los recordatorios vencidos en las notificaciones existentes de la app.
create function public.coral_enviar_recordatorios() returns integer
language plpgsql security definer set search_path='' as $$
declare r record; n integer:=0; siguiente timestamptz; paso interval;
begin
 for r in select * from public.coral_recordatorios where activo and proximo_at<=now()
          order by proximo_at limit 50 for update skip locked loop
  insert into public.notificaciones_push(user_id,titulo,mensaje,tipo,referencia)
  values(r.usuario_id,'Coral',r.mensaje,'coral_recordatorio','coral:'||r.id||':'||extract(epoch from r.proximo_at)::bigint);
  siguiente:=null;
  if r.repetir<>'no' then
   paso:=case r.repetir when 'diario' then interval '1 day' when 'semanal' then interval '7 days' else interval '1 month' end;
   siguiente:=r.proximo_at;
   while siguiente<=now() loop
    siguiente:=((siguiente at time zone 'America/Mexico_City')+paso) at time zone 'America/Mexico_City';
   end loop;
  end if;
  update public.coral_recordatorios set ultimo_at=now(),activo=siguiente is not null,proximo_at=coalesce(siguiente,proximo_at) where id=r.id;
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function public.coral_enviar_recordatorios() from public,anon,authenticated;

select cron.schedule('coral-recordatorios','* * * * *','select public.coral_enviar_recordatorios();');
