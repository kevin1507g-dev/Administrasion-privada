# Firmware V8 · 4.º relevador: portón de 2 hojas (GPIO18)

V8 = V7 (peatonal GPIO33) + un relevador para abrir **las 2 hojas** del portón.

## Conexión

| Relevador | ESP32 |
|---|---|
| IN | **GPIO18** |
| VCC | VIN (5V) |
| GND | GND |

Pines ocupados: 16/17 huella · 18 **2 hojas** · 25 Evento · 26 Portón (1 hoja) · 27 Buzzer · 32 DHT11 · 33 Peatonal.

### Dos formas de cablearlo (constante `DOS_HOJAS_PULSA_AMBOS`)

* `false` (por defecto): el control del portón tiene una entrada **«2 hojas / total»** y otra de **«1 hoja / peatonal»**.
  GPIO26 va a «1 hoja» y GPIO18 va a «2 hojas». Para abrir 2 hojas solo se pulsa GPIO18.
* `true`: cada hoja tiene su propio relevador (GPIO26 = hoja 1, GPIO18 = hoja 2). Para abrir 2 hojas se pulsan los dos juntos.

### Nivel del módulo (constante `PORTON2_ACTIVO_EN_ALTO`)

Igual que el peatonal: si al encender el ESP32 se queda prendido el LED verde del relevador, tu módulo se activa en HIGH
→ pon `true`. Prueba: con IN desconectado, tócalo a GND y a 3.3V; el que haga «clic» es el nivel que lo activa.

## Cómo funciona en la plataforma

* **Residentes**: el botón «Portón» abre 1 hoja, como siempre.
* **Administración / Sistema Admin**: al tocar «Portón» el botón se divide en **«1 hoja» | «2 hojas»**.
  Si no eligen en 8 segundos, vuelve a la normalidad. El servidor rechaza «2 hojas» para cualquier otra cuenta.
* **Camión de basura**: al iniciar su ventana, el pulso inicial del Modo Evento va a **2 hojas** (GPIO18); luego GPIO25 se mantiene como antes.
  Reservaciones y Paquetería siguen abriendo 1 hoja.

## Huella para abrir las 2 hojas

* **Pulgar derecho** → abre las **2 hojas** (GPIO18). Solo se puede registrar en cuentas de **Administración y Sistema Admin**
  (Huellas → «Registrar pulgar derecho»). El servidor rechaza el pulgar en residentes y personas sin cuenta,
  y si la cuenta deja de ser administrativa, su pulgar deja de abrir.
* Índice derecho → portón 1 hoja · Índice izquierdo → puerta peatonal.
