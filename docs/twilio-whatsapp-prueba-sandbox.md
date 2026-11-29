# WhatsApp Twilio — prueba segura para Administración Residencial

## Estado y alcance

Se agregó **Teléfonos Admin → 💬 WhatsApp (Twilio)**, visible a Sistema Admin.
La Edge Function `interfon-whatsapp-prueba` permite consultar la configuración y, tras dos confirmaciones del titular, iniciar una única prueba **desde el Twilio WhatsApp Sandbox a su propio celular verificado**.

- Nunca se envía nada al abrir o refrescar el panel.
- Nunca se envían mensajes a residentes, repartidores o proveedores desde esta función.
- Nunca se ejecutan aperturas físicas ni comandos del ESP32.
- No se reciben ni almacenan conversaciones de WhatsApp en esta etapa.
- La respuesta de la prueba muestra solo cuatro dígitos finales del destinatario. El número íntegro y los secretos permanecen en servidor.
- Máximo 3 intentos/24 h, separados por al menos 3 minutos. Los intentos fallidos también consumen cuota para evitar repetición.

## Comenzar ahora, sin esperar el número telefónico de Guadalajara

El Sandbox es un entorno oficial de pruebas de Twilio WhatsApp. **No equivale a un número aprobado para producción.** Los mensajes pueden generar cargos.

1. En la consola de Twilio, ingresar a **Messaging → Try it out → WhatsApp Sandbox** (la navegación puede variar).
2. Copiar de la propia consola el número de Sandbox y el código único **join ...**.
3. Desde **el mismo celular propio y verificado** que figura en «Teléfonos Admin → Mi teléfono», enviar el código de unión al Sandbox por WhatsApp. Debe existir una conversación iniciada por la persona para enviar mensajes libres en la ventana de 24 horas; si caduca, hay que volver a iniciar la conversación.
4. En Supabase → Edge Functions → Secrets, comprobar los secretos `TWILIO_ACCOUNT_SID` y `TWILIO_AUTH_TOKEN` (ya usados por las llamadas/Verify; nunca compartirlos en chat, GitHub o navegador).
5. Agregar `TWILIO_WHATSAPP_FROM` con el número del Sandbox **en formato `whatsapp:+códigoPaísNúmero`** (usar el valor exacto de la propia consola). Agregar `TWILIO_WHATSAPP_MODE` con valor `sandbox`.
6. En Administración Residencial, iniciar sesión como Sistema Admin. Abrir **Teléfonos Admin → WhatsApp (Twilio)** y pulsar **Revisar configuración**. El estado devuelve solo cuatro indicadores booleanos; **no verifica** la unión al Sandbox ni la entrega.
7. Marcar la casilla de confirmación de consentimiento y de unión al Sandbox, pulsar **Enviar prueba a mi WhatsApp** y confirmar el posible cargo. Comprobar el mensaje recibido en la propia app WhatsApp.
8. Si la API devuelve un error, revisar el código de Twilio, la participación del destinatario en el Sandbox y la ventana de 24 h; no repetir indefinidamente.

El remitente de WhatsApp **NO es `TWILIO_VOICE_FROM`**, aunque en producción pueda elegirse un número compatible para ambos canales. La compra o aprobación de Voice no habilita automáticamente WhatsApp.

## Para habilitar avisos de Administración Residencial a todos los residentes

Se necesita un **remitente de WhatsApp aprobado para producción** mediante el registro de Twilio WhatsApp Self Sign-up con la cuenta Meta Business correspondiente. Meta puede exigir verificación y documentación del titular adulto autorizado.

Antes de activar notificaciones de cuotas, visitas o avisos:
- Obtener el consentimiento específico y registrable de cada destinatario para WhatsApp, con opción para dejar de recibir mensajes.
- Registrar cada destino por rol y casa, restringiendo el acceso conforme a los permisos existentes. Un celular verificado para interfón **no equivale** a autorización para WhatsApp.
- Aprobar las plantillas en Twilio/Meta para mensajes iniciados por la plataforma fuera de la ventana de 24 horas.
- Diseñar y probar antirrepetición, límites de costo, baja de notificaciones, webhooks validados de entrega y ausencia de datos sensibles en el texto.
- Mantener el chat interno actual, independiente de WhatsApp.
- No automatizar aperturas del portón desde respuestas recibidas por WhatsApp.

**Documentación de Twilio:**
- https://www.twilio.com/docs/whatsapp/sandbox
- https://www.twilio.com/docs/whatsapp/self-sign-up
- https://www.twilio.com/docs/whatsapp/key-concepts
