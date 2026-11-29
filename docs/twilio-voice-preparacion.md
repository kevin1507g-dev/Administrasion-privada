# Twilio Voice — Preparación segura del interfón

Proyecto: Administración Residencial / Privada Valle de los Beteles.

## Estado previo a la aprobación del número

- La prueba de voz `interfon-voice-prueba` está desplegada en Supabase.
- El objetivo inicial es una llamada **manual** al celular **verificado** de Sistema Admin. El menú 1/2/3 **solo simula** opciones; no abre el portón, ni llama a residentes.
- El número de Guadalajara está pendiente de aprobación regulatoria y compra. **No debe declararse activo ni colocarse como origen hasta comprarlo**.
- No existe activación automática al aprobarse el registro: el titular autorizado debe terminar el proceso en Twilio.

## Secretos requeridos en Supabase (nunca en GitHub ni en el navegador)

Proyecto Supabase `nndlfkuelwpwklldvtfo` → Edge Functions → Secrets:

| Nombre | Valor esperado | Momento |
| --- | --- | --- |
| `TWILIO_ACCOUNT_SID` | SID de la cuenta Twilio, inicia con AC | Puede configurarse antes de aprobar el número |
| `TWILIO_AUTH_TOKEN` | Token privado de la cuenta Twilio | Puede configurarse antes de aprobar el número |
| `TWILIO_VOICE_FROM` | Número Twilio **comprado, activo y con Voice**, en E.164, por ejemplo +52 seguido de 10 dígitos | **Solo tras la compra y activación** |

`TWILIO_VERIFY_SERVICE_SID` pertenece a la verificación por SMS, no sustituye el número Voice.

El diagnóstico `accion:"estado"` solo entrega **booleanos** para esos tres requisitos y requiere sesión aprobada de Sistema Admin. No devuelve ni modifica valores de secretos.

## Validación después de que Twilio apruebe el registro

1. Completar los requisitos del número local con información auténtica del titular autorizado.
2. Revisar la tarifa y concluir la compra en Twilio; confirmar que el número figura activo y admite Voice.
3. Guardar `TWILIO_VOICE_FROM` en Supabase con el número efectivamente comprado. Mantener las otras credenciales privadas.
4. Verificar los permisos de Twilio para realizar llamadas de voz a números mexicanos y el saldo de la cuenta.
5. En Administración Residencial → Teléfonos Admin → Mi teléfono, comprobar que el celular de Sistema Admin esté registrado y verificado.
6. En Teléfonos Admin → Prueba de llamada, pulsar «Revisar configuración de Voice».
7. Si todos los requisitos aparecen configurados, el propio Sistema Admin puede pulsar «Probar llamada a mi celular» y confirmar el cargo por minutos.
8. Contestar y marcar 1/2/3. Son simulaciones que no ejecutan controles de acceso. Comprobar por separado el resultado del intento en Twilio.

## Seguridad y límites actuales

- El endpoint de prueba requiere un usuario autenticado, activo y aprobado con rol **owner** para la llamada y el diagnóstico.
- El callback del menú Twilio valida la firma `X-Twilio-Signature`. Por ello la Edge Function conserva `verify_jwt:false` y aplica autenticación por sesión a las acciones internas.
- El destino se recupera cifrado desde el servidor: no se acepta un número `To` enviado desde la interfaz.
- La RPC de preparación aplica límites de hasta tres pruebas en 24 horas y separación de tres minutos; puede contabilizar intentos aunque Twilio rechace la llamada.
- Los residentes NO pueden lanzar estas pruebas; no se han habilitado llamadas automáticas ni aperturas por voz.
- No se incluyen llamadas WhatsApp, SMS, WebRTC ni cambios en relés ESP32.
