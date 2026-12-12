# Actualizar el ESP32 por OTA (sin USB) — V9

El ESP32 ya trae OTA por internet: cada **10 minutos** (y 1 minuto después de arrancar)
pregunta a `esp32-ota-check` si hay una versión **publicada** con número mayor al suyo.
Si la hay, la descarga con una URL firmada de 30 min, comprueba su **SHA-256**, la escribe
en la partición OTA libre, apaga los relevadores y se reinicia. Si algo falla, sigue con la
versión anterior.

Desde V9 la publicación se hace en la plataforma: **Panel ESP32 → «📡 Actualizar firmware
por OTA»** (solo Sistema Admin).

## Una sola vez: instalar V9 por USB *o* por OTA

El equipo hoy tiene V8. Puedes subir V9 por OTA desde el panel (no necesita USB), porque
el panel solo exige que el `.bin` tenga la marca `ESP32RES-OTA|9|…|`, y V9 la incluye.

## Cada actualización

1. Abre tu `.ino` personal (con tu WiFi y tus tokens; **nunca lo subas a GitHub**).
2. Cambia arriba:
   ```cpp
   #define FW_CODE 10              // siempre mayor que la instalada
   #define FW_VERSION "10.0.0-lo-que-cambió"
   ```
3. Arduino IDE → Herramientas → **Partition Scheme: Default 4MB with spiffs** (no «Huge APP»
   ni «No OTA»: sin partición OTA el equipo no podría instalarla).
4. **Programa → Exportar binario compilado**. En la carpeta del sketch (`build/…`) usa el
   archivo **`.ino.bin`** (no `.merged.bin`, `.bootloader.bin` ni `.partitions.bin`).
5. Panel ESP32 → elige el archivo → revisa que diga la versión correcta → **Publicar**.
6. En ≤10 min la tarjeta mostrará «✅ Instalada».

## Qué valida la plataforma

- Navegador: imagen ESP32 (`0xE9`), ≤4 MB, marca de versión dentro del binario y que
  `FW_CODE` sea mayor que la instalada y que cualquier versión registrada. Calcula el SHA-256.
- Servidor (`esp32_ota_publicar`): solo Sistema Admin, ruta `panel/v<código>-<sha>.bin`,
  tamaño real del archivo en Storage, número mayor; deja **una sola** versión publicada.
- ESP32: solo URLs firmadas del bucket `esp32-ota`, tamaño exacto y SHA-256.

**Pausar**: en la tabla, «⏸️ Pausar» evita que el equipo la descargue si aún no lo hizo.
**Volver atrás**: el ESP32 solo instala números mayores; para regresar, publica el código
anterior con un `FW_CODE` nuevo y mayor.

> Haz las actualizaciones cuando no se esté usando el portón: el reinicio tarda unos segundos.
> Si cambias el token OTA o el WiFi dentro del firmware y te equivocas, el equipo ya no podrá
> conectarse y tendrás que volver a cargarlo por USB.

## V10 · Lector con reintentos

`ESP32_Residencial_V10_HUELLA_REINTENTOS.ino.txt` (FW_CODE 10): al poner el dedo el anillo
queda azul y el lector hace hasta 6 lecturas (~2.5 s) antes de marcar rojo, porque el primer
toque suele ser parcial. En el registro, una lectura borrosa ya no parpadea en rojo; solo
espera otra. Se publica por OTA desde el Panel ESP32 como cualquier versión.
