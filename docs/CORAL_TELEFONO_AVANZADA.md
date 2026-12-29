# Coral por teléfono avanzada

Cuando alguien llama al número de la privada, Coral reconoce quién llama, responde con datos reales y puede hacer
por teléfono lo que el perfil de esa persona permite en la aplicación.

## Quién es quién

| Llama desde | Coral lo reconoce como | Qué puede consultar |
|---|---|---|
| Teléfono verificado de una casa | Residente de esa casa | Solo su casa: saldo, cuotas, fechas límite, pagos, comprobantes, controles, reservaciones, reportes, paquetes y visitas. Además, avisos, eventos, cuentas para pagar, horarios del portón (sin decir de qué casa son), reglamento y uso de la app. |
| Celular que Sistema Admin registró para un administrador | Administración | Cualquier casa, cobranza, adeudos, pendientes y cualquier tabla de solo lectura (menos gastos y chats). |
| Teléfono verificado de Sistema Admin | Sistema Admin | Todo, incluidas las finanzas. |

## Qué puede pedirle cada perfil

| Perfil | Acciones por teléfono |
|---|---|
| Residente | Levantar un reporte de mantenimiento, reportar un incidente, solicitar una reservación del portón (queda pendiente) y cancelar una reservación propia. |
| Administración | Publicar avisos, crear eventos, registrar paquetes, crear cuotas, registrar pagos y aprobar o rechazar comprobantes pendientes. |
| Sistema Admin | Todo lo anterior y además: cancelar eventos y reservaciones, aprobar o rechazar reservaciones, cambiar el estado de mantenimiento e incidentes, entregar paquetes, registrar gastos, suspender o reactivar controles, días adicionales, modos de basura y paquetería, mensajes a residentes y enseñarle a Coral de la app. El portón se sigue abriendo con su propio flujo («abre el portón» y la clave). |

La lista sale de los permisos reales de la base de datos: lo que la base de datos solo deja a Sistema Admin no se
le ofrece a Administración. Los gastos son solo de Sistema Admin. **Por teléfono no se borra nada** ni se cambian
roles, cuentas o contraseñas.

## Cómo se confirma un cambio

1. La persona pide algo con sus palabras («hay una fuga en mi baño, repórtala»).
2. Coral prepara la acción, sin cambiar nada, y la lee en voz alta: «Esto es lo que voy a hacer: …».
3. La persona marca en el teclado **su clave de Coral de 6 dígitos**. Asterisco o silencio cancelan.
4. El servidor valida la clave (`coral_tel_confirmar`). En el teléfono de una casa, la clave dice cuál residente
   de esa casa está llamando.
5. La acción se ejecuta con la **sesión de esa persona**: aplican los mismos permisos (RLS), reglas y auditoría que
   en la aplicación. La sesión se cierra al terminar.

Cada acción preparada vence a los 3 minutos y se usa una sola vez. Tres claves incorrectas bloquean los cambios por
teléfono durante una hora (en una casa, para toda la casa). Crear una clave nueva en la app los desbloquea.

## La clave

Cada persona crea la suya en **Teléfonos → Coral por teléfono**. El servidor solo guarda su huella (bcrypt).
Se rechazan las claves fáciles (repetidas o seguidas). Si dos residentes de la misma casa tuvieran la misma clave,
Coral no actúa y pide que una de ellas la cambie.

## Privacidad

* Nunca se guarda ni se dice el número de quien llama.
* La bitácora `access_private.coral_tel_acciones` guarda solo qué acción, el resultado y cuándo; nunca los datos
  de la acción.
* Un residente nunca recibe herramientas para consultar otras casas: la casa sale de la identificación de la
  llamada, no de lo que diga el modelo.

## Instalación

1. Aplicar `database/coral_telefono_avanzada_20261229.sql`.
2. Publicar la función `coral-telefono` (incluye `agente.ts` y `acciones.ts`, y usa `coral-nube/acciones.ts`,
   `coral-nube/core.ts` y `coral-nube/guia.ts`).
3. Opcional: el secreto `CORAL_TEL_MODELO` cambia el modelo del agente telefónico (por omisión, `gpt-4.1`).
