# Captación de Matchply desde T3

**Objetivo.** Llegar a personas con dos vacantes reales, ayudarles a terminar la primera candidatura y averiguar cuántas vuelven por otra y pagan. El correo atiende peticiones concretas. Los talleres, la distribución pública y el buscador aportan nuevas visitas. [Criterios y experimentos](mercado.md).

## Abrir el ciclo

En el proyecto de Matchply, ejecutar **Captación · Ciclo comercial** o invocar `$matchply-captacion`. En una copia nueva con las dependencias del repositorio y Python 3.9 o posterior con zonas horarias, la skill se puede instalar con `ln -s ../../docs/captacion/matchply-captacion .agents/skills/matchply-captacion` si la carpeta de destino aún no existe y el directorio padre está creado. El registro de este Mac se comparte entre las ejecuciones del mismo usuario. No usar varias máquinas de envío.

| Acción de T3 | Equivalente en la raíz del proyecto | Resultado |
| --- | --- | --- |
| Ciclo comercial | `npm run -s captacion:ciclo` | Verifica los enlaces públicos, revisa las solicitudes si hay acceso de API, carga el cupo y genera panel, borradores, oportunidades y CSV en el visor |
| Panel y Excel | `npm run -s captacion:panel` | Nueva ejecución en el visor local, cola de solicitudes, oportunidades y CSV con separador punto y coma y UTF-8 |
| Solicitudes de Gmail | `npm run -s captacion -- bandeja --abrir-si-falta-api` | Con API, revisa y prepara borradores locales. Sin API, abre la búsqueda de la guía en Chrome en macOS |
| Propuestas y publicaciones | `npm run -s captacion -- canales` | Lista las piezas, su vía de presentación y el estado actual |
| Cupo y cola | `npm run -s captacion -- estado` | Muestra plazas, pausas, solicitudes pendientes e histórico |
| Pausar envíos | `npm run -s captacion -- pausar` | Detiene las reservas de salida de T3. Mantiene el acceso de lectura |
| Pruebas sin envíos | `npm run -s test:captacion` | Usa Excel, Gmail y SQLite de prueba |

Todos los controles son puntuales. Ninguno envía mensajes, programa una tarea o cambia el estado de Openbot. Comprobar si el flujo antiguo sigue actuando antes de utilizar una salida. Para el relevo, coordinar su pausa, conciliar el último Excel y los hilos abiertos, y comprobar que T3 es el único emisor. El registro local desconoce las acciones posteriores de otros sistemas hasta que se concilian. Un límite de volumen no protege frente a quejas ni garantiza la entrega.

El ciclo comprueba dos rutas públicas fijas de Matchply, sin cookies ni datos de los contactos. Reconoce la entrada a la prueba sin seguir la redirección que crea al invitado. Si el comparador no responde con los campos de los dos anuncios, prepara publicaciones para la prueba directa. Si la prueba tampoco está disponible, retira los enlaces y los textos de respuesta del informe. Estas comprobaciones no sustituyen el ensayo de la descarga ni la comprobación del buzón. Sin API, el panel incluye un enlace a la búsqueda exacta en Gmail. La acción **Panel y Excel** funciona sin conexión.

## Registro y exclusiones

```sh
npm run -s captacion -- importar "/ruta/privada/F334.xlsx"
npm run -s captacion -- estado
npm run -s captacion:panel
```

El importador lee `Hoja 1` y `Config` por cabecera. Ignora la hoja de respaldo, las notas y el texto de los correos. Rechaza identidades cambiadas, cabeceras ambiguas o exportaciones que hayan perdido fichas anteriores. Las bajas y bloqueos se acumulan. Una fila marcada «listo» nunca genera permiso para escribir. El Excel sirve para conciliar, sin necesidad de acceder a Google Sheets en cada paso. Conservar el original bajo acceso restringido.

El fichero `~/.local/share/matchply-acquisition/capter.sqlite3` requiere permisos 0600 en directorio 0700. Conserva identificadores, fechas, estados y huellas HMAC locales de dirección, hilo, prueba y justificante. Reconoce alias de Gmail de consumo. La clave vive junto a las huellas, así que hay que proteger el conjunto como datos personales seudonimizados. El buzón es la evidencia original. Revisar la necesidad de conservarla y de guardar los informes al terminar cada campaña. No borrar exclusiones al depurar análisis. No incluir contenidos privados en commits, argumentos del shell, tickets ni registros.

Para una baja, rechazo, queja o rebote confirmado, pasar un JSON por entrada estándar a `npm run -s captacion -- excluir`, con `email` y `reason` igual a `unsubscribe`, `declined`, `complaint` o `bounced`. Una queja deja el circuito en pausa. Tres rebotes diferentes en el día, o un umbral inferior del Excel, agotan el cupo. `reanudar` levanta la pausa local después de comprobar la causa. Las bajas y los límites diarios siguen vigentes.

## Distribución y seguimiento

1. Elegir una pieza de `canales`. Releer la convocatoria en la web de origen, los requisitos del organizador y la vigencia de los enlaces. Descartar los canales que no encajan. Usar material formativo que se pueda hacer sin cuenta, datos reales o pago.
2. Marcar `npm run -s captacion -- canal femcoders en_revision` antes de preparar la actuación. Si ya hay otro operador, la segunda reserva falla. Revisar el historial del canal original, especialmente tras un cierre inesperado.
3. Tras presentar una propuesta autorizada, anotar `presentado`. Si la aceptan, `aceptado`. Cuando la sesión se haya realizado o el recurso se haya publicado, `publicado`. Las piezas propias pasan de `en_revision` a `publicado`. Usar `descartado` para cerrar una acción que no proceda. Los códigos cerrados no reaparecen como disponibles.
4. Si el comparador aún no está publicado, usar el enlace existente a `/try?via=workshop`, `community` o `linkedin` y adaptar el texto a la experiencia disponible. Mantener el ejercicio de dos ofertas con la ficha en papel. No inventar avales, disponibilidad ni plazas. Las convocatorias de charlas no autorizan publicidad a sus miembros.
5. Cada pieza nueva necesita un código único en [channels.json](../../scripts/acquisition/channels.json). Evitar variantes repetidas. Comprobar el resultado en el panel antes de distribuir.

## Peticiones y respuestas

El botón de la guía abre un borrador en el cliente de correo del visitante. Solo una petición efectivamente recibida, vigente y verificable habilita una respuesta. Un clic, una cuenta, un correo público o una descarga no autorizan campañas. En España aplicar los [artículos 20 a 22 de la LSSI](https://www.boe.es/buscar/act.php?id=BOE-A-2002-13758#a21) y las [indicaciones de la AEPD](https://www.aepd.es/areas-de-actuacion/publicidad-no-deseada). El flujo adopta la regla prudente de una respuesta solicitada sin seguimiento, también para usuarios registrados. Revisar la jurisdicción antes de abrir otros mercados y las [directrices de Gmail](https://support.google.com/a/answer/81126?hl=es).

### Vía del buzón de producto

La API necesita un token OAuth temporal de la cuenta indicada en [acquisition-mail.json](../../src/lib/acquisition-mail.json) mediante `MATCHPLY_GMAIL_TOKEN`. El acceso de lectura `gmail.readonly` permite revisar. El envío exige además `gmail.send`. Usar una autorización propia revisada para esos [permisos](https://developers.google.com/workspace/gmail/api/auth/scopes). Nunca usar las cookies de Chrome, imprimir el token, escribirlo en un archivo del proyecto ni usar la contraseña del VPS para el correo.

`npm run -s captacion -- bandeja` consulta las solicitudes de los últimos siete días. La automatización de lectura admite un único remitente y destinatario, un solo mensaje en el hilo y el asunto y cuerpo exactos que publica la web. Excluye listas, reenvíos, cabeceras de respuesta, cambios de destinatario y otros mensajes del mismo contacto. Los casos dudosos se revisan fuera de la salida directa.

Solo ante autorización de envío, `npm run -s captacion -- responder ID --autorizar-envio` vuelve a comprobar una única petición de la guía, hace una reserva duradera y responde [en el mismo hilo](https://developers.google.com/workspace/gmail/api/guides/threads). Se registra el identificador de Gmail como huella. No hay reintentos. La sesión web de Gmail y la autorización de API son independientes.

### Vía de Chrome y conversaciones anteriores

Revisar la conversación original y los enviados de todas las cuentas de la campaña. Si existe una respuesta con el enlace, registrar `external` en una solicitud pendiente. Si hay una baja, usar `excluir`. No interpretar texto citado, una respuesta ambigua, un correo automático ni una petición a otra persona como permiso.

El agente entrega por entrada estándar un objeto con estos ocho campos a `npm run -s captacion -- borrador` y, tras una **nueva lectura** y con autorización de envío, a `npm run -s captacion -- reservar ID`. Este ejemplo es ficticio. Conservar el formato original del identificador del hilo que figure en el Excel.

```json
{
  "email": "persona@example.org",
  "thread": "conversation123",
  "mailbox": "founder",
  "received": "2026-12-25T09:00:00+01:00",
  "checked": "2026-12-25T09:01:00+01:00",
  "inbound": "Sí, pásame el enlace",
  "last": "requester",
  "already_sent": false
}
```

`received` identifica la petición y no cambia. `checked` es la hora real de cada lectura, con zona y antigüedad máxima de cinco minutos. `mailbox` admite `founder` para enlace directo o `support` para la guía. Mantener el contenido exacto del fragmento recibido, sin parte citada. Si la reserva devuelve `reserved`, solo quien la obtuvo puede responder una vez en ese hilo. Comprobar justo antes de pulsar que no haya otra respuesta ni una baja. Un borrador local no es un borrador creado en Gmail.

Tras actuar, ejecutar `npm run -s captacion -- resultado ID sent` con `{"receipt":"identificador-de-mensaje"}` real por entrada estándar. Usar `external` con justificante si respondió otro emisor, `closed` si se cerró sin enviar y `unknown` si el resultado es incierto. Una reserva o un resultado incierto quedan retenidos incluso si se reinicia T3. Revisar Enviados y conciliar, sin volver a pulsar. El cupo suma actividades del Excel con fecha de hoy y reservas de T3, con un máximo de diez en Europe/Madrid. Puede descontar dos veces una actuación si otro sistema vuelve a copiarla al Excel. Es una cautela deliberada hasta conciliar el relevo.

## Revisión semanal

Empezar por **Primera adaptación**. Cuenta el primer trabajo principal de cada perfil conservado del periodo, incluidos los invitados y el trabajo que transfirieron al registrarse. Excluye perfiles administradores, solicitudes realizadas por otra cuenta y versiones adicionales. Los trabajos pendientes no entran en la tasa hasta terminar. «Éxito posterior» significa que se registró una primera adaptación después de solicitar el trabajo fallido. No demuestra qué cambio resolvió el problema. Los perfiles invitados pueden corresponder a una misma persona.

Si hay un fallo de configuración, revisar la disponibilidad del proveedor antes de distribuir. Si faltan versiones válidas, consultar las categorías agregadas de `cv_variant_repair` y reproducir con un CV ficticio. Conservar todas las validaciones de hechos. No pegar CV, ofertas ni mensajes de error del proveedor en el informe. Separar las pruebas sintéticas de la actividad de clientes.

En `/admin/traffic`, usar las cuentas de los últimos 30 días para revisar el piloto y las de 90 días para incluir el histórico reciente. El filtro de tráfico tiene su propio periodo. El indicador semanal solo incluye cuentas que ya dispusieron de siete días desde la primera adaptación, aunque adaptasen como invitadas. Cuenta las que conservan al menos dos fichas creadas antes de ese plazo y al menos una creada desde la adaptación. No prueba un regreso en otro día. Un guion en un evento del canal indica un dato ausente.

Separar visitantes, eventos, personas, pruebas con tarjeta y facturas pagadas. Guardar los agregados en un informe privado. Cada informe adicional se abre con `npm run -s gtm:run -- start --bot "Captación T3" --title "Revisión semanal"`, se escribe en la carpeta devuelta y se cierra con `npm run -s gtm:run -- finish --run ID --status completed --summary "Conclusión"`. El panel normal ya lo hace por sí solo. No sobrescribir informes anteriores ni subir `docs/gtm` a Git.
