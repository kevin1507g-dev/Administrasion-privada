// Guía de uso de Administración Residencial. Los temas salen de la función asistente-residencial-ia.
export const SECCIONES:Record<string,string>={
 "Inicio": "todos; resumen y botón Abrir portón",
 "Casas": "administración; alta y datos de casas",
 "Residentes": "administración; usuarios y sus cuentas",
 "Aprobar registros": "administración; aceptar o rechazar cuentas nuevas",
 "Cuotas": "todos; mensualidades, reportar pago (residente) y pagos reportados (administración)",
 "Pagos": "administración; registrar pagos",
 "Deuda total": "administración; adeudo por casa",
 "Métodos de pago": "cuentas para depositar",
 "Finanzas": "solo Sistema Admin; ingresos, gastos y ajustes",
 "Aclaración de gastos": "administración; registrar gastos",
 "Control digital": "abrir portón, modo basura y paquetería",
 "Control de acceso": "controles por casa, mora y prórrogas",
 "Panel ESP32": "estado del equipo del portón y modo evento",
 "Huellas digitales": "lector de huellas",
 "Cámaras": "solo cuentas autorizadas",
 "Teléfonos y avisos de corte": "teléfonos del interfón y llamadas automáticas antes del corte",
 "Registrar visitas y códigos": "códigos temporales y permanentes",
 "Portal de repartidores y visitas": "QR del Portero Virtual, su estado y proveedores",
 "Paquetería": "paquetes recibidos y entregados",
 "Historial de accesos": "entradas y salidas",
 "Mantenimiento": "reportes de fallas",
 "Incidentes": "reportes privados",
 "Avisos y multas": "expedientes: tres avisos antes de poder autorizar una multa, y aclaraciones",
 "Reservaciones": "reservar el portón para eventos",
 "Eventos": "calendario",
 "Avisos": "anuncios para la privada",
 "Notificaciones": "avisos recibidos",
 "Documentos": "reglamento y formatos",
 "Contactos de emergencia": "teléfonos útiles",
 "Historial por casa": "actividad reciente de una casa",
 "Miembros de mi casa": "residente; agregar a alguien de su casa",
 "Comunicación": "residente; escribir a administración o pedir contacto con otra casa",
 "Conocimientos de IA": "solo Sistema Admin; enseñar a la Coral residencial",
 "Panel Sistema Admin": "solo Sistema Admin; roles, cuentas y acciones recientes"
};
export const TEMAS:{roles:string[],titulo:string,texto:string}[]=[
 {
  "roles": [
   "residente"
  ],
  "titulo": "Cómo pagar y enviar tu comprobante",
  "texto": "1) En Cuotas → «🏠 Mis mensualidades» ves cuánto debes y los métodos de pago.\n2) Paga por transferencia o depósito.\n3) En Cuotas → «📤 Reportar pago» elige la cuota y sube la foto o captura del comprobante. La plataforma lee sola el folio, el monto (termine en pesos, MXN o $) y la fecha; revisa que estén bien antes de enviar.\n4) Administración lo revisa. Al aprobarse se registra tu pago y, si tenías el acceso suspendido, se reactiva automáticamente.\nTu comprobante queda guardado: lo vuelves a ver en «Mis reportes» o en Pagos con el botón «📄 Comprobante»."
 },
 {
  "roles": [
   "admin",
   "owner"
  ],
  "titulo": "Revisar comprobantes y registrar pagos",
  "texto": "Los comprobantes de los residentes llegan a Cuotas → «📥 Pagos reportados». Verás la foto y el folio, monto y fecha leídos automáticamente. Al aprobar se registra el pago y se aplica a las cuotas (y se reactiva el acceso si estaba suspendido); al rechazar indica el motivo para que el residente lo corrija. Los comprobantes quedan guardados de forma permanente. Los pagos en efectivo se registran en la sección Pagos. Solo Sistema Admin puede eliminar pagos o deudas."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Fecha límite y corte por adeudo",
  "texto": "La cuota mensual automática vence el ÚLTIMO día del mes: tienes el mes completo para pagar. Si el día 1 del mes siguiente sigue pendiente, la plataforma suspende automáticamente el Control Digital y los controles de la casa. En cuanto se registra o se aprueba el pago, el acceso se reactiva solo.\nEn otras cuotas el corte es la fecha de vencimiento más sus días de gracia (normalmente 10).\nSi la casa tiene teléfono registrado, recibe una llamada de recordatorio 3 días y 1 día antes del corte. Sistema Admin puede otorgar días adicionales (prórroga) en casos justificados."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Abrir el portón",
  "texto": "Para abrir desde tu celular entra a «Control Digital» (o usa «Abrir portón» en Inicio). Funciona si la casa está al corriente, su control no está suspendido y el equipo del portón (ESP32) está conectado.\nSi no abre: 1) pregúntame «¿Cuánto debo?» para ver si tu acceso está suspendido; 2) pregúntame «¿Cómo está el ESP32?»; 3) si todo está bien, escribe a Administración por el Chat. Los mandos físicos de radiofrecuencia funcionan aparte."
 },
 {
  "roles": [
   "residente"
  ],
  "titulo": "Registrar tu teléfono",
  "texto": "En «Teléfonos del interfón» registras el teléfono principal y uno de respaldo de tu casa. Se usan para que el interfón te llame cuando alguien toca y para avisarte por llamada antes de la fecha de corte. Los números se guardan cifrados y nunca se muestran a otros residentes."
 },
 {
  "roles": [
   "admin",
   "owner"
  ],
  "titulo": "Teléfonos y llamadas de aviso",
  "texto": "En «📞 Teléfonos y avisos de corte»: la pestaña «📋 Quién falta» muestra qué casas no tienen teléfono o no lo han verificado (con botón para recordarles) y «⏰ Avisos de corte» configura las llamadas automáticas antes del corte. Los números se guardan cifrados."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Reservar el portón para un evento",
  "texto": "Si tendrás un evento puedes solicitar una reservación del portón con fecha, horario y motivo. La solicitud queda pendiente hasta que Administración la aprueba; no abre el portón automáticamente. Puedes pedírmela aquí escribiendo «Quiero reservar el portón»."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Visitas, repartidores y paquetes",
  "texto": "En «Visitas» generas códigos para tus invitados: temporales (con horario) o permanentes (hasta que los revoques). Para repartidores hay un QR en la entrada: lo escanean, escriben el número de casa y te llega una notificación sin compartir tu teléfono. Los paquetes que recibe la caseta aparecen en «📦 Paquetería»."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Huellas digitales",
  "texto": "El registro de huellas se hace en persona en el lector de la entrada; pídelo a la administración. En «Huellas digitales» consultas las que tienes registradas. La plataforma solo guarda el número de posición, nunca la imagen de tu huella, y cada apertura revisa adeudo y suspensión igual que el Control Digital."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Reportar una falla",
  "texto": "Para reportar una falla (portón, iluminación, fuga de agua, limpieza, áreas comunes…) usa «Reportes de mantenimiento»: elige categoría y prioridad y agrega una foto si quieres. Si es un tema delicado o de seguridad entre vecinos, usa «Reportes privados de incidentes»: es confidencial y solo lo ve la administración."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Quejas e incidentes",
  "texto": "Para una queja o incidente entre vecinos usa «Reportes privados de incidentes». Tu reporte es confidencial: otros residentes no pueden verlo; solo la administración te identifica y le da seguimiento. En una emergencia real llama primero al 911."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Emergencias",
  "texto": "En una emergencia real llama primero al 911. En «🚨 Contactos de emergencia» están los teléfonos de seguridad, administración y servicios de la privada."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Reglamento y documentos",
  "texto": "El reglamento, los comunicados y los formatos de la privada están en «📄 Documentos del condominio»."
 },
 {
  "roles": [
   "residente"
  ],
  "titulo": "Agregar a alguien de tu casa",
  "texto": "En «Miembros de mi casa» puedes agregar a otra persona que vive contigo; su cuenta queda activa de inmediato sin esperar aprobación."
 },
 {
  "roles": [
   "residente"
  ],
  "titulo": "Avisos de la administración",
  "texto": "Los avisos de la administración aparecen en «📢 Avisos y notificaciones» y, si activaste las notificaciones, también te llegan al celular."
 },
 {
  "roles": [
   "admin",
   "owner"
  ],
  "titulo": "Cámaras",
  "texto": "Las cámaras se ven en «📹 Cámaras», solo para cuentas autorizadas. Por privacidad, el asistente no muestra video ni imágenes de las cámaras."
 },
 {
  "roles": [
   "residente"
  ],
  "titulo": "Cámaras",
  "texto": "Por privacidad, las cámaras solo las ve personal autorizado y el asistente no muestra video. Si necesitas revisar una grabación por un incidente, crea un «Reporte privado de incidente» o escribe a Administración por el Chat."
 },
 {
  "roles": [
   "residente",
   "admin",
   "owner"
  ],
  "titulo": "Hablar con la administración",
  "texto": "Puedes escribir directamente a Administración o a Sistema Admin desde la pestaña «Chat» de este asistente. Tus conversaciones son privadas y nada se envía sin que pulses Enviar."
 }
];
