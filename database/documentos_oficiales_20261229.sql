-- Documentos oficiales: registro de cada PDF o Excel que descarga Administración, para su sello de autenticidad.
-- * Cada documento lleva un folio único (PVB-XXXX-XXXX-XXXX) y la huella SHA-256 de su contenido.
-- * Solo Sistema Admin y administradores registran documentos (desde la app, al descargarlos).
-- * Cualquiera que tenga el documento puede verificarlo con su folio (o el QR) en verificar.html.
--   La verificación muestra solo el tipo, el título, la fecha, quién lo emitió (perfil, no nombre),
--   la huella corta y un resumen breve sin datos personales. Nunca muestra el contenido.
-- * Los registros no se pueden cambiar ni borrar desde la app.

create table if not exists access_private.documentos_oficiales(
 folio text primary key check (folio ~ '^PVB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$'),
 tipo text not null check (tipo ~ '^[a-z_]{3,40}$'),
 titulo text not null check (char_length(titulo) between 3 and 160),
 huella text not null check (huella ~ '^[0-9a-f]{64}$'),
 resumen jsonb not null default '{}'::jsonb check (jsonb_typeof(resumen)='object' and octet_length(resumen::text)<=1500),
 emitido_por uuid not null references public.profiles(id),
 emitido_rol text not null check (emitido_rol in ('owner','admin')),
 emitido_at timestamptz not null default now()
);
create index if not exists documentos_oficiales_emisor_idx on access_private.documentos_oficiales(emitido_por,emitido_at desc);
alter table access_private.documentos_oficiales enable row level security;
revoke all on access_private.documentos_oficiales from public,anon,authenticated;

-- Registra un documento al descargarlo. Solo Sistema Admin y administradores aprobados.
create or replace function public.documento_oficial_registrar(p_folio text,p_tipo text,p_titulo text,p_huella text,p_resumen jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_rol text; v_resumen jsonb:='{}'::jsonb; k text; v jsonb; v_at timestamptz;
begin
 select rol into v_rol from public.profiles
  where id=auth.uid() and activo is true and estado_registro='aprobado' and rol in ('owner','admin');
 if v_rol is null then raise exception 'Solo Sistema Admin y administradores emiten documentos oficiales.' using errcode='42501'; end if;
 if coalesce(p_folio,'') !~ '^PVB-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$' then raise exception 'Folio no válido.'; end if;
 if coalesce(p_tipo,'') !~ '^[a-z_]{3,40}$' then raise exception 'Tipo de documento no válido.'; end if;
 if char_length(btrim(coalesce(p_titulo,''))) not between 3 and 160 then raise exception 'Título no válido.'; end if;
 if coalesce(p_huella,'') !~ '^[0-9a-f]{64}$' then raise exception 'Huella no válida.'; end if;
 -- Resumen: hasta 8 datos de texto corto.
 if p_resumen is not null and jsonb_typeof(p_resumen)='object' then
  for k,v in select key,value from jsonb_each(p_resumen) limit 8 loop
   if char_length(k) between 1 and 40 and jsonb_typeof(v) in ('string','number') then
    v_resumen:=v_resumen||jsonb_build_object(k,left(v #>> '{}',120));
   end if;
  end loop;
 end if;
 if (select count(*) from access_private.documentos_oficiales where emitido_por=auth.uid() and emitido_at>now()-interval '1 hour')>=300
  then raise exception 'Demasiados documentos en una hora. Intenta más tarde.'; end if;
 insert into access_private.documentos_oficiales(folio,tipo,titulo,huella,resumen,emitido_por,emitido_rol)
 values(p_folio,p_tipo,btrim(p_titulo),p_huella,v_resumen,auth.uid(),v_rol)
 on conflict (folio) do nothing
 returning emitido_at into v_at;
 if v_at is null then raise exception 'Ese folio ya existe. Vuelve a descargar el documento.'; end if;
 return jsonb_build_object('ok',true,'folio',p_folio,'emitido_at',v_at);
end $$;
revoke all on function public.documento_oficial_registrar(text,text,text,text,jsonb) from public,anon;
grant execute on function public.documento_oficial_registrar(text,text,text,text,jsonb) to authenticated;

-- Verificación pública por folio: solo confirma que el documento existe y sus datos básicos.
create or replace function public.documento_oficial_verificar(p_folio text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_folio text:=upper(regexp_replace(coalesce(p_folio,''),'[^A-Za-z0-9]','','g')); d access_private.documentos_oficiales%rowtype;
begin
 if v_folio !~ '^PVB[A-HJ-NP-Z2-9]{12}$' then return jsonb_build_object('valido',false,'motivo','formato'); end if;
 v_folio:='PVB-'||substr(v_folio,4,4)||'-'||substr(v_folio,8,4)||'-'||substr(v_folio,12,4);
 select * into d from access_private.documentos_oficiales where folio=v_folio;
 if d.folio is null then return jsonb_build_object('valido',false,'motivo','no_encontrado'); end if;
 return jsonb_build_object('valido',true,'folio',d.folio,'tipo',d.tipo,'titulo',d.titulo,'emitido_at',d.emitido_at,
  'emitido_por',case d.emitido_rol when 'owner' then 'Sistema Admin' else 'Administración' end,
  'huella',left(d.huella,16),'resumen',d.resumen);
end $$;
revoke all on function public.documento_oficial_verificar(text) from public;
grant execute on function public.documento_oficial_verificar(text) to anon,authenticated;
