# Firmware V12 · Diagnóstico de red

Basado en V11 (colores del lector). Se instala por OTA desde **Panel ESP32 → 📡 Actualizar firmware por OTA**.

## Qué hace
- Informa cada minuto la **intensidad de la señal WiFi** (RSSI en dBm).
- Guarda en memoria cada **caída** de más de 5 s (hasta 12) aunque no haya conexión, y la envía al volver:
  - **Sin WiFi**: el ESP32 perdió el router (con el código de causa del WiFi).
  - **Sin internet**: el WiFi seguía conectado pero el servidor no respondía (router sin internet).
- En el primer informe después de arrancar envía el **motivo del último reinicio** (se fue la luz, bajo voltaje, se trabó, actualización…).
- **Autorecuperación sin reiniciar el ESP32**: si pasan 2 min sin WiFi, o 5 min sin respuesta del servidor, reinicia solo el WiFi.

## Panel
Tarjeta **📶 Conexión WiFi del ESP32** en el Panel ESP32 (admin/owner): señal y calidad, caídas de las últimas 24 h con tiempo total desconectado, último reinicio y su causa, y las últimas 25 caídas/reinicios.

| Señal (dBm) | Calidad |
|---|---|
| ≥ -60 | Excelente |
| -60 a -70 | Buena |
| -70 a -80 | Débil (puede cortarse) |
| < -80 | Muy débil (repetidor o antena) |

## Servidor
`database/esp32_red_diagnostico_20261212.sql` (aplicada):
- `public.esp32_red_reportar(...)`: solo el equipo (token), máximo 20 caídas por llamada, historial de 30 días.
- `public.esp32_red_estado()`: solo admin/owner.
- Tablas en `access_private` (no accesibles desde la API).

## Instalar
1. Abre la plantilla `ESP32_Residencial_V12_DIAGNOSTICO_RED.ino.txt` (o tu copia personal) en Arduino IDE.
   Partition Scheme: **Default 4MB with spiffs**.
2. Sketch → Export Compiled Binary. Usa el archivo `.ino.bin` (no el merged / bootloader / partitions).
3. Súbelo en el Panel ESP32. El equipo lo instala en hasta 10 min.

# Firmware V13 · Router + repetidor (dos nombres de red)

Para cuando el repetidor tiene **otro nombre de red** (con la misma contraseña).

- En `WIFI_SSID_2` escribe el nombre **exacto** del repetidor. Si la contraseña es otra, ponla en `WIFI_PASSWORD_2`.
  Si se deja `CAMBIA_NOMBRE_REPETIDOR`, funciona igual que V12 (solo la red principal).
- Al arrancar, y cada vez que reinicia el WiFi, busca las dos redes y se conecta a la de **mejor señal**. Si no ve ninguna, alterna entre ellas.
- Cada 10 min, si la señal está débil (menos de −75 dBm), revisa si la otra red está 8 dB o más mejor y se cambia.
  Nunca durante un pulso, un registro de huella o Modo Evento.
- El panel muestra "Conectado al repetidor" o "Conectado al router principal".
- Servidor: `database/esp32_red_dos_redes_20261214.sql` (aplicada) agrega `p_red` opcional, así que V12 sigue funcionando.
