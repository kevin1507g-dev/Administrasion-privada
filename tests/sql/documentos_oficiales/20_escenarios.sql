-- Escenarios de documentos oficiales. Cada línea imprime "ok  …" o "FALLA …".
\set ON_ERROR_STOP off
\set h1 '''aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'''
\set h2 '''0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'''
select t.como('00000000-0000-0000-0000-0000000000a1');
select t.ok((public.documento_oficial_registrar('PVB-AAAA-BBBB-CCC2','finanzas','Reporte de finanzas · Diciembre',:h2,'{"Periodo":"Diciembre","Ingresos":"$1,000.00","Movimientos":12}'::jsonb)->>'ok')='true','D1 Sistema Admin registra un documento');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCC2','finanzas','Otro',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'ya existe','D2 un folio repetido se rechaza');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCC1','finanzas','Folio con 1',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Folio no válido','D3 folio con caracteres confusos (1, 0, O, I) se rechaza');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCCD','Finanzas!','Título',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Tipo de documento no válido','D4 tipo inválido');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCCD','finanzas','  ',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Título no válido','D5 título vacío');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCCD','finanzas','Título','XYZ','{}')$$,'Huella no válida','D6 huella inválida');
select t.error($$select public.documento_oficial_registrar('PVB-AAAA-BBBB-CCCD','finanzas','Título',$$||quote_literal(repeat('B',64))||$$,'{}')$$,'Huella no válida','D6b huella en mayúsculas se rechaza');
-- Resumen: solo 8 datos de texto o número, sin objetos, y valores de hasta 120 caracteres.
select public.documento_oficial_registrar('PVB-RRRR-SSSS-TTTT','finanzas','Resumen saneado',:h1,
 jsonb_build_object('a','1','b',2,'c',jsonb_build_object('x',1),'d',jsonb_build_array(1),'e',repeat('z',300),'f','6','g','7','h','8','i','9','j','10'));
reset role;
select t.ok((select resumen from access_private.documentos_oficiales where folio='PVB-RRRR-SSSS-TTTT') ?& array['a','b','e'],'D7 el resumen conserva textos y números');
select t.ok(not ((select resumen from access_private.documentos_oficiales where folio='PVB-RRRR-SSSS-TTTT') ?| array['c','d']),'D8 el resumen descarta objetos y listas');
select t.ok((select char_length(resumen->>'e') from access_private.documentos_oficiales where folio='PVB-RRRR-SSSS-TTTT')=120,'D9 los valores largos se recortan a 120');
select t.ok((select count(*) from jsonb_object_keys((select resumen from access_private.documentos_oficiales where folio='PVB-RRRR-SSSS-TTTT')))<=8,'D10 el resumen guarda máximo 8 datos');
select t.ok((select emitido_rol from access_private.documentos_oficiales where folio='PVB-AAAA-BBBB-CCC2')='owner','D11 se guarda el rol de quien emite');

select t.como('00000000-0000-0000-0000-0000000000a2');
select t.ok((public.documento_oficial_registrar('PVB-ADMN-2222-3333','incidente','Notificación de incidente INC-1',:h1,'{}')->>'ok')='true','D12 un administrador aprobado registra');
select t.como('00000000-0000-0000-0000-0000000000a3');
select t.error($$select public.documento_oficial_registrar('PVB-RESI-2222-3333','finanzas','Residente',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Solo Sistema Admin y administradores','D13 un residente no puede emitir');
select t.como('00000000-0000-0000-0000-0000000000a4');
select t.error($$select public.documento_oficial_registrar('PVB-INAC-2222-3333','finanzas','Inactivo',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Solo Sistema Admin y administradores','D14 un administrador inactivo no puede emitir');
select t.como('00000000-0000-0000-0000-0000000000a5');
select t.error($$select public.documento_oficial_registrar('PVB-PEND-2222-3333','finanzas','Pendiente',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Solo Sistema Admin y administradores','D15 un administrador sin aprobar no puede emitir');
select t.como(null);
select t.error($$select public.documento_oficial_registrar('PVB-ANON-2222-3333','finanzas','Anónimo',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'permission denied','D16 anon no puede llamar el registro');

-- Verificación pública (anon).
select t.ok((public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2')->>'valido')='true','V1 anon verifica un folio existente');
select t.ok((public.documento_oficial_verificar('pvb aaaa bbbb ccc2')->>'folio')='PVB-AAAA-BBBB-CCC2','V2 acepta minúsculas y espacios');
select t.ok((public.documento_oficial_verificar('PVBAAAABBBBCCC2')->>'valido')='true','V3 acepta el folio sin guiones');
select t.ok((public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2')->>'emitido_por')='Sistema Admin','V4 muestra el perfil, no el nombre');
select t.ok((public.documento_oficial_verificar('PVB-ADMN-2222-3333')->>'emitido_por')='Administración','V5 administrador se muestra como Administración');
select t.ok(char_length(public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2')->>'huella')=16,'V6 solo muestra los primeros 16 caracteres de la huella');
select t.ok(not (public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2') ?| array['emitido_rol','id','nombre','emitido_por_id']) and position('a1' in public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2')::text)=0,'V7 no expone el id ni el nombre de quien emitió');
select t.ok((public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2')->'resumen'->>'Periodo')='Diciembre','V8 muestra el resumen público');
select t.ok((public.documento_oficial_verificar('PVB-ZZZZ-ZZZZ-ZZZZ')->>'motivo')='no_encontrado','V9 un folio inexistente no es válido');
select t.ok((public.documento_oficial_verificar('hola')->>'motivo')='formato','V10 un texto cualquiera da error de formato');
select t.ok((public.documento_oficial_verificar(null)->>'valido')='false','V11 vacío no es válido');
select t.ok((public.documento_oficial_verificar('PVB-AAAA-BBBB-CCC2'' or 1=1--')->>'valido')='false','V12 inyección no pasa');
select t.error($$select * from access_private.documentos_oficiales$$,'permission denied','V13 anon no lee la tabla');

-- Nadie cambia ni borra registros desde la app.
select t.como('00000000-0000-0000-0000-0000000000a1');
select t.error($$select * from access_private.documentos_oficiales$$,'permission denied','R1 Sistema Admin no lee la tabla directamente');
select t.error($$update access_private.documentos_oficiales set titulo='x'$$,'permission denied','R2 nadie modifica un documento');
select t.error($$delete from access_private.documentos_oficiales$$,'permission denied','R3 nadie borra un documento');
select t.error($$insert into access_private.documentos_oficiales(folio,tipo,titulo,huella,emitido_por,emitido_rol) values('PVB-DIRE-CTOO-2222','finanzas','Directo',repeat('a',64),auth.uid(),'owner')$$,'permission denied','R4 no se inserta saltando la función');

-- Límite: 300 documentos por hora por persona.
reset role;
insert into access_private.documentos_oficiales(folio,tipo,titulo,huella,emitido_por,emitido_rol)
 select 'PVB-LXMT-'||substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',g/32+1,1)||substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',g%32+1,1)||'ZZ-ZZZZ','finanzas','Límite',repeat('c',64),'00000000-0000-0000-0000-0000000000a2','admin'
 from generate_series(1,300) g;
select t.como('00000000-0000-0000-0000-0000000000a2');
select t.error($$select public.documento_oficial_registrar('PVB-LXMT-ZTRZ-2222','finanzas','Uno más',$$||quote_literal(repeat('b',64))||$$,'{}')$$,'Demasiados documentos','L1 más de 300 por hora se frena');
select t.como('00000000-0000-0000-0000-0000000000a1');
select t.ok((public.documento_oficial_registrar('PVB-LXMT-WNRZ-2222','finanzas','Otro emisor',:h1,'{}')->>'ok')='true','L2 el límite es por persona');
reset role;
