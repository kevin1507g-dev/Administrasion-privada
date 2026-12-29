-- Escenarios: +1 solo en números que registra Sistema Admin; +52 sigue igual para todos.
\set O '''00000000-0000-0000-0000-0000000000a1'''
\set A '''00000000-0000-0000-0000-0000000000a2'''
\set R '''00000000-0000-0000-0000-0000000000a3'''

-- H) Qué números acepta la validación.
select t_ok(access_private.interfon_numero_valido('+525511112222',false),'H1 México sin permiso de +1');
select t_ok(access_private.interfon_numero_valido('+525511112222',true),'H2 México con permiso de +1');
select t_ok(not access_private.interfon_numero_valido('+12125550101',false),'H3 Estados Unidos rechazado si no lo registró Sistema Admin');
select t_ok(access_private.interfon_numero_valido('+12125550101',true),'H4 Estados Unidos (Nueva York)');
select t_ok(access_private.interfon_numero_valido('+14165550101',true),'H5 Canadá (Toronto)');
select t_ok(not access_private.interfon_numero_valido('+18765550101',true),'H6 Jamaica rechazada');
select t_ok(not access_private.interfon_numero_valido('+18095550101',true),'H7 República Dominicana rechazada');
select t_ok(not access_private.interfon_numero_valido('+19005550101',true),'H8 900 de tarifa especial rechazado');
select t_ok(not access_private.interfon_numero_valido('+12115550101',true),'H9 clave N11 rechazada');
select t_ok(not access_private.interfon_numero_valido('+11125550101',true),'H10 clave que empieza en 1 rechazada');
select t_ok(not access_private.interfon_numero_valido('+12121550101',true),'H11 central que empieza en 1 rechazada');
select t_ok(not access_private.interfon_numero_valido('+1212555010',true),'H12 nueve dígitos rechazados');
select t_ok(not access_private.interfon_numero_valido(null,true),'H13 vacío rechazado');

-- S1-S4) Teléfonos de casa que registra Sistema Admin.
select t_ok((t_json(:O,$$select public.interfon_owner_guardar_casa('53','principal','+1 (212) 555-0101','movil',true)$$)->>'ultimos4')='0101','S1 Sistema Admin registra +1 en la casa 53');
select t_ok((select origen_registro='sistema_admin' and verificado_at is not null from access_private.interfon_telefonos where casa_id=(select id from public.casas where numero='53')),'S1b queda verificado y como registrado por Sistema Admin');
select t_ok(t_error(:O,$$select public.interfon_owner_guardar_casa('54','respaldo','+18765550101','movil',true)$$) like '%Estados Unidos +1%','S2 número del Caribe rechazado');
select t_ok(t_error(:A,$$select public.interfon_owner_guardar_casa('54','respaldo','+12125550102','movil',true)$$) like 'Solo Sistema Admin%','S3 un administrador no puede registrar teléfonos de casa');
select t_ok((t_json(:O,$$select public.interfon_owner_guardar_casa('54','principal','+52 55 1111 2222','movil',true)$$)->>'ok')='true','S4 México sigue funcionando');

-- S5) Celular de un administrador (lo registra Sistema Admin).
select t_ok((t_json(:O,$$select public.coral_tel_personal_guardar('00000000-0000-0000-0000-0000000000a2','5533334444')$$)->>'ultimos4')='4444','S5 10 dígitos siguen siendo de México');
select t_ok((select extensions.pgp_sym_decrypt(numero_cifrado,'clave-de-prueba-local-0123456789')='+525533334444' from access_private.coral_tel_personal),'S5b se guarda como +52');
select t_ok((t_json(:O,$$select public.coral_tel_personal_guardar('00000000-0000-0000-0000-0000000000a2','+13125550199')$$)->>'ultimos4')='0199','S5c Sistema Admin registra +1 a un administrador');
select t_ok(t_error(:A,$$select public.coral_tel_personal_guardar('00000000-0000-0000-0000-0000000000a2','+13125550198')$$) like 'Solo Sistema Admin%','S5d el administrador no puede cambiarse su número');
select t_ok(t_error(:O,$$select public.coral_tel_personal_guardar('00000000-0000-0000-0000-0000000000a2','+18095550199')$$) like '%Estados Unidos%','S5e Caribe rechazado para administradores');

-- S6) Su propio celular de Sistema Admin.
select t_ok(t_error(:O,$$select public.interfon_guardar_telefono('sistema_admin','+19005550123','movil',true)$$) like '%Estados Unidos +1%','S6 900 rechazado en el celular de Sistema Admin');
select t_ok((t_json(:O,$$select public.interfon_guardar_telefono('sistema_admin','+1 415 555 0123','movil',true)$$)->>'ultimos4')='0123','S6b Sistema Admin registra su celular +1');
select t_ok(t_error(:R,$$select public.interfon_guardar_telefono('principal','+14155550124','movil',true)$$) is not null,'S6c un residente no puede registrar +1');

-- S7-S8) Verificación, pruebas y apertura por llamada con el celular +1 de Sistema Admin.
select t_ok((t_json(null,$$select public.interfon_verify_preparar('00000000-0000-0000-0000-0000000000a1','enviar')$$)->>'numero')='+14155550123','S7 el código de verificación se manda al +1');
update access_private.interfon_telefonos set verificado_at=now() where destino='sistema_admin';
select t_ok((t_json(null,$$select public.interfon_voice_prueba_preparar('00000000-0000-0000-0000-0000000000a1')$$)->>'numero')='+14155550123','S8 prueba de llamada al +1');
select set_config('request.jwt.claim.role','service_role',false) \gset
select t_ok((public.interfon_whatsapp_prueba_preparar('00000000-0000-0000-0000-0000000000a1')->>'numero')='+14155550123','S8b prueba de WhatsApp al +1');
select set_config('request.jwt.claim.role','',false) \gset
select t_ok((t_json(null,$$select public.interfon_admin_apertura_preparar('00000000-0000-0000-0000-0000000000a1')$$)->>'numero')='+14155550123','S8c apertura por llamada al +1');

-- S9) Interfón: marca el +1 solo si lo registró Sistema Admin.
select t_ok(access_private.interfon_portero_numero(array[(select id from access_private.interfon_telefonos where casa_id=(select id from public.casas where numero='53'))],1)='+12125550101','S9 el interfón llama al +1 de la casa 53');
select t_ok(access_private.interfon_portero_numero(array[t_guardar('casa','52','principal','+12125550777','titular')],1) is null,'S9b un +1 que no registró Sistema Admin no se marca');
select t_ok(access_private.interfon_portero_numero(array[t_guardar('casa','52','respaldo','+523312345678','titular')],1)='+523312345678','S9c los +52 de residentes siguen igual');
select t_ok(access_private.interfon_portero_numero(array[(select id from access_private.interfon_telefonos where destino='sistema_admin')],1)='+14155550123','S9d el interfón llama al +1 de Sistema Admin');

-- S10) Aviso de corte.
select t_consentir(id) from access_private.interfon_telefonos where destino='casa';
select t_ok((public.interfon_aviso_casa_preparar('00000000-0000-0000-0000-0000000000a1','53',true)->>'numero')='+12125550101','S10 aviso de corte al +1 de la casa 53');
select t_ok((public.interfon_aviso_casa_preparar('00000000-0000-0000-0000-0000000000a1','52',true)->>'motivo')='telefono_invalido','S10b no se llama a un +1 que no registró Sistema Admin');

-- S11) Coral reconoce a quien llama desde un +1.
select t_ok((public.coral_tel_identificar('+14155550123',t_sid(1))->>'rol')='owner','S11 reconoce a Sistema Admin desde +1');
select t_ok((public.coral_tel_identificar('+13125550199',t_sid(2))->>'rol')='admin','S11b reconoce al administrador desde +1');
select t_ok((select r->>'rol'='residente' and r->>'casa'='53' from (select public.coral_tel_identificar('+12125550101',t_sid(3)) r) x),'S11c reconoce la casa 53 desde +1');
select t_ok((public.coral_tel_identificar('+12125550777',t_sid(4))->>'motivo')='no_registrado','S11d no reconoce un +1 que no registró Sistema Admin');
select t_ok((public.coral_tel_identificar('+18765550101',t_sid(5))->>'motivo')='no_registrado','S11e no reconoce números del Caribe');
select t_ok((select r->>'casa'='54' from (select public.coral_tel_identificar('+5215511112222',t_sid(6)) r) x),'S11f México con 521 sigue funcionando');
select t_ok((select r->>'casa'='53' from (select public.coral_tel_identificar('12125550101',t_sid(7)) r) x),'S11g +1 sin el signo de más');
select t_ok((select r->>'casa'='52' from (select public.coral_tel_identificar('+523312345678',t_sid(8)) r) x),'S11h teléfono +52 de residente sigue funcionando');
