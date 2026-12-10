# Firmware V7 · Relevador de puerta peatonal (GPIO33)

V7 = V6 (lector de huellas R503 Pro) + un relevador más para la **puerta peatonal**.

## Conexión del nuevo relevador

| Módulo de relevador | ESP32 |
|---|---|
| IN (señal) | **GPIO33** |
| VCC | 5V (VIN) o 3.3V según el módulo (igual que el del portón) |
| GND | GND |

* Por defecto se activa en **LOW**, igual que los relevadores de GPIO25 (Evento) y GPIO26 (Portón).
* **Si al encender el ESP32 el relevador se queda prendido (LED rojo y verde)**, tu módulo se activa en HIGH:
  cambia `PEATONAL_ACTIVO_EN_ALTO = true;` al inicio del programa y vuelve a cargarlo.
  Prueba rápida: con IN desconectado del ESP32, toca IN a **GND** (¿clic?) y luego a **3.3V** (¿clic?).
  El que haga clic es el nivel que lo activa. (LED rojo = alimentación, siempre prendido; LED verde = relevador activado.)
* Cada apertura es un **pulso de 1 segundo**; el mismo temporizador apaga portón y peatonal.
* Contactos **COM / NO** del relevador → botón o cerradura eléctrica de la puerta peatonal.
* Haz las pruebas con los tornillos de carga **desconectados** hasta comprobar el pulso.

Pines ocupados: 16/17 huella · 25 Evento · 26 Portón · 27 Buzzer · 32 DHT11 · **33 Peatonal**.

## Cómo queda funcionando

* **Índice derecho** → abre el portón (GPIO26).
* **Índice izquierdo** → abre la puerta peatonal (GPIO33).
* El botón «🚶 Puerta peatonal» del Control digital y el índice izquierdo están en
  **«Próximamente»** hasta que Sistema Admin pulse **«🚶 Habilitar puerta peatonal»**
  (Control digital → Equipo de acceso). Mientras tanto el servidor nunca envía pulsos peatonales.
* Durante el Modo Evento el ESP32 no usa el relevador peatonal.

## Pasos

1. Conecta el relevador a GPIO33.
2. Carga `ESP32_Residencial_V7_PEATONAL.ino` (con tu WiFi y claves; **no lo subas a GitHub**).
3. En el Monitor Serie debe aparecer `Firmware: 7.0.0-peatonal-gpio33`.
4. Como Sistema Admin, habilita la puerta peatonal y prueba el botón (pulso de 1 s en GPIO33).

## Modo mantenimiento

En Control digital → Equipo de acceso, **«🛠️ Poner en mantenimiento»** (Administración o Sistema Admin):
los residentes, sus huellas, Paquetería, Camión de basura y los códigos de visita quedan bloqueados con un
aviso grande; Administración y Sistema Admin pueden seguir probando el equipo. «✅ Terminar mantenimiento» lo regresa a la normalidad.
