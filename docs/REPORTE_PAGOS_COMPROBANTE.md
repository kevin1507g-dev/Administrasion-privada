# Reporte de pagos con comprobante

## Residente · Cuotas → 📤 Reportar pago
1. Marca las cuotas que pagó (con un solo comprobante puede cubrir varias).
2. Elige la cuenta de la administración a la que pagó. Solo aparecen las que tienen terminación registrada.
3. Sube la foto, captura o PDF del comprobante. El navegador lo lee:
   - **Folio**: clave de rastreo, folio, número de operación o autorización.
   - **Monto**: ignora comisión, saldo e IVA.
   - **Terminación** de la cuenta destino (prefiere las registradas por la administración).
   - **Fecha**.
4. Revisa los datos. Cada campo indica si se leyó o se escribió a mano. Luego envía.

Desde la v3 la lectura la hace el escáner del servidor (ver abajo). Si no está disponible, ocurre en el teléfono: Tesseract.js para imágenes y pdf.js para PDF, cargados desde jsDelivr solo al usarse.
Solo se guarda una copia del comprobante (JPEG comprimido o el PDF) en `condominio-media/comprobantes/<uid>/`.

## Administración · Cuotas → 📥 Pagos reportados
- Muestra cada reporte con su casa, residente, folio, cuenta (✅ si la terminación coincide), fecha, cuotas y el comprobante.
- Si el residente corrigió datos a mano, se muestra qué había leído el sistema.
- **Aprobar** registra los pagos solo: reparte el monto de la cuota más antigua a la más reciente y la referencia es el folio.
- **Rechazar** pide un motivo, que el residente ve y recibe por notificación.

## Métodos de pago
Nuevo campo **Terminación de tarjeta o cuenta**: 4 dígitos, varias separadas por coma.
Los últimos 4 dígitos de la cuenta, CLABE o tarjeta escrita se agregan solos.

## Validaciones del servidor (`reportar_pago`)
- Solo residentes activos y con casa. Las cuotas deben ser de su casa, con saldo y sin otro reporte pendiente.
- El monto no puede superar el saldo de las cuotas.
- La terminación debe estar registrada en la cuenta elegida.
- El folio no puede estar en otro reporte pendiente o aprobado, ni en un pago ya registrado. Se compara sin espacios, guiones ni mayúsculas.
- El comprobante debe existir y haberlo subido el mismo residente.
- Máximo 10 reportes por día por residente.

Migración: `database/reportes_pago_comprobante_20261214.sql` (aplicada).

## v2 — Aprobación automática y adelanto de mensualidades

Migración: `database/reportes_pago_auto_20261214.sql` (ya aplicada).

- **Aprobación automática**: si el folio, el monto y la terminación se leyeron del comprobante sin corregirlos a mano, el reporte se aprueba al enviarlo. El sistema registra los pagos y avisa al residente (un solo aviso con el resumen) y a la administración ("Verifica en tu banco").
- **Si el residente corrigió algún dato a mano**, el reporte queda *Por revisar* y la administración lo aprueba o rechaza.
- **Cómo se aplica el monto**: primero se liquidan las cuotas pendientes de la casa, de la más antigua a la más reciente. El sobrante adelanta mensualidades con la cuota de *Cobro automático* (máximo 24 meses) y actualiza "cubierto hasta". Si un mes queda incompleto, el saldo queda como abono a ese mes.
  - No se acepta un monto mayor a la deuda si no hay mensualidad configurada, ni uno que cubra más de 24 meses.
- **Folio repetido**: se compara con otros reportes y con los pagos registrados (sin el sufijo " (1/3)"). El reporte se guarda como *rechazado automáticamente* y se avisa a la administración.
- **Rechazar un pago ya aprobado** ("↩️ Rechazar y revertir pago"): esta opción es solo para Sistema Admin (owner), porque implica eliminar pagos. Al usarla, el sistema:
  - borra los pagos del reporte;
  - borra las mensualidades adelantadas que quedaron sin pagos;
  - restaura "cubierto hasta" a su valor anterior;
  - avisa al residente.

## v3 — Escáner con IA en el servidor

Migración: `database/escaner_comprobantes_20261228.sql`. Detalle completo: [`ESCANER_COMPROBANTES_SPEI.md`](ESCANER_COMPROBANTES_SPEI.md).

- Al elegir el comprobante, la app lo sube y la función `escanear-comprobante` lo analiza (IA de visión + validaciones antifraude). La lectura en el teléfono (Tesseract/pdf.js) queda solo como respaldo; en ese caso el pago pasa a revisión.
- **La aprobación automática ya no depende de lo que diga el teléfono.** `reportar_pago` compara contra el análisis del servidor (`p_comprobante_id`); sin análisis, el reporte queda *Por revisar* (`motivo_revision`).
- Comprobantes repetidos (mismo archivo o misma clave de rastreo) se rechazan solos y se avisa a la administración.
- **🧪 Probar el lector de comprobantes** (Administración): analiza cualquier comprobante y muestra lo que leyó, cada validación y si se aprobaría solo, sin guardar nada.
