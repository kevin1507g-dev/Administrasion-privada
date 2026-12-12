# Lector de huellas R503 Pro (firmware V6)

## Conexión (ESP32 Dev Module)

| Cable del R503 Pro | ESP32 |
|---|---|
| Rojo (V+ 3.3 V) | 3V3 |
| Negro (GND) | GND |
| Amarillo (TXD del lector) | GPIO16 (RX2) |
| Verde (RXD del lector) | GPIO17 (TX2) |
| Azul (WAKEUP) | sin conectar (no se usa) |
| Blanco (3.3VT, toque) | 3V3 (opcional) |

No usar 5 V en los cables del lector. Si el monitor serie dice `Huella: lector NO detectado`, intercambiar amarillo y verde.

## Cargar el firmware

1. Arduino IDE → Administrador de bibliotecas → instalar **Adafruit Fingerprint Sensor Library** (además de las de DHT que ya tenías).
2. Abrir `ESP32_Residencial_V6_HUELLA.ino` (la copia personalizada con tu WiFi y credenciales; esta versión del repositorio tiene `CAMBIA_...`). No subir la copia personalizada a GitHub.
3. Placa **ESP32 Dev Module**, esquema de particiones con OTA, y subir.
4. Monitor serie a 115200: debe aparecer `Huella: R503 detectado. Capacidad …`.

## Cómo funciona

- **Registrar**: en la plataforma (*Lector de huellas* o la solicitud del residente) se pulsa «🖐️ Capturar en el lector». El anillo se pone **azul** → poner el dedo; **morado** → retirarlo; **azul** otra vez → ponerlo de nuevo; **verde** = guardada, **rojo** = error. La página muestra cada paso.
- **Abrir**: al poner una huella registrada el ESP32 manda solo su número de posición. La plataforma revisa cuenta y casa activas, control suspendido, adeudo de 10 días sin prórroga, Modo Evento y equipo habilitado. Si autoriza, el ESP32 da el pulso de 1 s en GPIO26 (verde); si no, rojo.
- **Sistema Admin y Administración** también pueden tener huella: en *Lector de huellas* aparecen al inicio de la lista. Sistema Admin registra las de cualquier cuenta; cada admin solo la suya. Abren sin depender de adeudos ni de «habilitar para residentes» (igual que en el Control digital).
- **Borrar**: «🗑️ Borrar huella» la desactiva en la plataforma al instante y la borra del lector.
- Sin límites (desde V8.0.1): sin bloqueo por huellas no reconocidas, sin límite de aperturas ni de capturas por hora, y hasta 1499 huellas (toda la memoria del R503 Pro).
- Sin internet **no abre** (la decisión es de la plataforma).
- La plantilla biométrica queda solo dentro del lector; la plataforma guarda únicamente la posición (1–200).

## Seguridad

La credencial del equipo (`DEVICE_TOKEN`) ahora también permite pedir aperturas por huella para posiciones registradas. Si el archivo personalizado se filtra, volver a **Vincular ESP32** para rotarla. Administración puede pausar las aperturas con huella desde el panel del lector.

## Colores del anillo (firmware V11)

| Color | Significado |
|---|---|
| 🔵 Azul | Leyendo la huella / consultando la plataforma (registro: pon el dedo) |
| 🟣 Morado | Registro: retira el dedo |
| 🟢 Verde | Abrió (o huella registrada/borrada) |
| 🔴 Rojo | Huella no reconocida (o ya no existe en la plataforma) |
| 🩵 Cian | Huella leída, pero la casa no tiene acceso: adeudo, control suspendido, mantenimiento o aperturas pausadas |
| ⚪ Blanco | Huella leída, pero Modo Evento está activo |
| 🟡 Amarillo | Sin respuesta de la plataforma (revisa internet) |
