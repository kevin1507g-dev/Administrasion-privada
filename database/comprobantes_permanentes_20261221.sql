-- Comprobantes de pago permanentes: nadie puede borrarlos desde la aplicación
-- (ni Administrador ni residentes) y cualquier residente de la casa puede verlos.

-- 1) Borrado: se excluye la carpeta comprobantes/ de la política general de borrado.
drop policy if exists "condominio media delete" on storage.objects;
create policy "condominio media delete" on storage.objects for delete to authenticated
using (
 bucket_id='condominio-media'
 and (storage.foldername(name))[1] <> 'comprobantes'
 and (select public.is_approved_user())
 and (
  (select public.current_user_role())='admin'
  or ((select public.current_user_role())='residente'
      and (storage.foldername(name))[1]='mantenimiento'
      and ((storage.foldername(name))[2]=(select auth.uid())::text
           or (storage.foldername(name))[2]=(select public.current_user_house_id())::text))
 )
);

-- 2) Lectura: quien subió el comprobante, Administración, y los demás residentes de su misma casa.
drop policy if exists comprobante_pago_read on storage.objects;
create policy comprobante_pago_read on storage.objects for select to authenticated
using (
 bucket_id='condominio-media'
 and (storage.foldername(name))[1]='comprobantes'
 and (
  (storage.foldername(name))[2]=(select auth.uid())::text
  or public.current_user_role() = any(array['admin','owner'])
  or exists(select 1 from public.reportes_pago r
            where r.comprobante_path=objects.name
              and r.casa_id=(select public.current_user_house_id()))
 )
);
