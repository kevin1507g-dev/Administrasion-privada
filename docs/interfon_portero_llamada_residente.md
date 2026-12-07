# Portero Virtual → aviso por llamada (Twilio) al residente

**Qué hace:** en `repartidor.html` → *Portero Inteligente*, el visitante llena casa, tipo, empresa, nombre y motivo y pulsa **📞 Llamar al residente**. Twilio llama al teléfono **principal** de la casa; si no contesta, está ocupado o falla, llama al **respaldo**. El residente escucha (dos veces) quién está en la entrada. Después del aviso el residente escucha: *«Marque 1 para abrir el portón al visitante. Marque 2 para rechazar la visita.»*
- **1** → *«Se abrirá el portón en modo paquetería por N minutos. Para confirmar, marque 9»* (doble confirmación contra dedazos).
  - **9** (dentro de 60 s y en la misma llamada) → se activa la **ventana de Paquetería** (Modo Evento) y el visitante ve «El residente autorizó tu acceso».
  - Otra tecla o silencio → apertura cancelada; vuelve el menú.
- **2** → estado `rechazado` (historial `rechazada`); el visitante ve «El residente rechazó la visita».
- Sin tecla → la llamada termina como `entregado`.

### Reglas de la apertura (mismas que el botón 📦 Paquetería)
ESP32 conectado y Modo Evento habilitado, sin ventana de basura, sin prueba de mantenimiento, sin reservación del portón en los próximos minutos, 30 s desde la última apertura; además **la casa no puede tener el control suspendido ni adeudo de 10 días sin prórroga**, y el QR debe estar en servicio. Si algo falla, el residente escucha el motivo y el visitante ve que el portón no está disponible (`apertura_fallida`). Si ya hay una ventana de Paquetería activa, no se abre otra.

La duración es la de Paquetería (`access_window_durations.parcel_minutes`). La apertura queda en `parcel_window_audit` con `origen='interfon'` y la casa, y en el historial de Paquetería aparece como «Teléfono de la casa (Portero Virtual)». Administración puede cancelarla igual que cualquier ventana de Paquetería.

> ⚠️ Quien conteste el teléfono de la casa puede abrir. La doble confirmación evita dedazos, no suplanta a un PIN.

## Activar una casa (piloto)
1. Sistema Admin → *Teléfonos del interfón por casa* → selecciona la casa.
2. Pulsa **📞 Activar llamadas del Portero Virtual**.
3. Se llama solo a teléfonos de esa casa con `verificado_at` y `consentimiento_at` registrados.

## Pantalla del visitante (solo llamada)
- En *Portero Inteligente* ya no aparece «Verificar y continuar» ni la pregunta de código (las visitas con código usan «Soy visita con código»). Solo queda **📞 Llamar al residente** (Enter también llama).
- Al iniciar la llamada el formulario se vacía y el resultado aparece en grande: Llamando… / ✅ ACCESO AUTORIZADO / ❌ ACCESO NEGADO / sin respuesta.
- Si se abrió, aparece **✅ Ya estoy fuera de la privada** (15 min). Al pulsarlo se envía una notificación push a los residentes de la casa (y a Sistema Admin si fue quien abrió). Es una declaración del visitante; no comprueba ubicación. Migración: `database/interfon_portero_llamada_salida_20261207.sql`.

## Casas sin teléfono → Sistema Admin
Si la casa no tiene un teléfono verificado (o sus llamadas están desactivadas), la llamada se **transfiere al celular verificado de Sistema Admin**. El aviso empieza con «Aviso para Sistema Admin: la casa N no tiene un teléfono registrado…» y Sistema Admin puede abrir (1 + 9) o rechazar (2) con las mismas reglas (incluye bloqueo/adeudo de esa casa). El visitante ve «Esta casa no tiene teléfono registrado. Llamando a Administración…». Si Sistema Admin tampoco tiene teléfono verificado, el visitante ve el mensaje anterior. Migración: `database/interfon_portero_llamada_admin_20261207.sql`.

## Registro del celular por el residente (ventana automática)
Al entrar a la plataforma, cada residente aprobado ve la ventana **📞 Registra tu celular** hasta que su propio celular quede verificado (o hasta que su casa ya tenga principal y respaldo ocupados por otros).
1. Escribe su celular (10 dígitos) y acepta el aviso de privacidad → se guarda cifrado en el lugar libre (principal, luego respaldo).
2. Recibe un código por SMS (Twilio Verify, `interfon-verify`) y lo escribe.
3. Al verificarse, **las llamadas del Portero Virtual de su casa se activan solas** y la ventana deja de aparecer.
- «Más tarde» la cierra solo por esa visita. Máximo 5 registros por residente cada 24 h.
- Un número ya verificado solo lo cambia Administración.
- Piezas: `database/interfon_registro_residente_ventana_20261206.sql`, `interfon-registro-residente.js`, `tests/interfon_registro_residente.test.mjs`.

## Requisitos en Supabase → Edge Functions → Secrets
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VOICE_FROM` (número Twilio con Voice, E.164). Sin ellos el botón responde que las llamadas no están configuradas.

## Límites y seguridad
- Un aviso activo por casa y 2 min entre avisos; 3 por dispositivo (IP con hash) cada 15 min; 40 al día en total.
- Respeta el modo *Fuera de servicio* del QR (también antes de llamar al respaldo).
- El número se descifra en la base de datos y solo lo usa el servidor; el navegador recibe un id y el estado.
- Los callbacks de Twilio (estado y tecla) se validan con `X-Twilio-Signature`, `AccountSid` y el `CallSid` de la llamada en curso.
- El texto del aviso se borra al terminar la llamada (o a los 15 min); el hash de IP a las 24 h.
- Si contesta un buzón de voz, Twilio lo reporta como contestada (`entregado`).

## Piezas
- Migraciones: `database/interfon_portero_llamada_residente_20261206.sql`, `database/interfon_portero_llamada_tecla_20261206.sql`, `database/interfon_portero_llamada_abrir_20261206.sql`
- Edge Function: `supabase/functions/interfon-llamar-residente/index.ts` (`verify_jwt=false`; webhook firmado)
- QR: `interfon-llamada-portero.js` · Panel Sistema Admin: `interfon-residentes-owner.js`
- Pruebas: `tests/interfon_llamada_portero.test.mjs`
