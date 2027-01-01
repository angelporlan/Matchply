# Para ti

En `/dashboard/for-you`, la persona puede ordenar ofertas verificadas por su afinidad con el CV base, comparar varias, abrir el enlace original, guardar una candidatura o iniciar la adaptación del CV. La adaptación se confirma en la ficha. Guardar una vacante nueva mantiene la cuota de descubrimiento existente. La clasificación, el resumen y las búsquedas diarias no invocan modelos, envían correos ni presentan candidaturas.

## Primer uso

1. Seleccionar el CV base y completar, si se conocen, los años de experiencia y las ubicaciones preferidas del perfil.
2. En **Buscar ofertas**, ejecutar una búsqueda y guardarla. Las ofertas verificadas manualmente también aparecen en **Para ti**.
3. En **Ajustar filtros**, elegir el máximo de inglés aceptable y revisar los filtros de tecnología y años.
4. En **Búsquedas diarias**, activar una búsqueda guardada. Por defecto todas están desactivadas. El panel muestra el estado, el último éxito y el próximo intento. Se puede pausar en cualquier momento.
5. Para medir resultados, registrar el envío y asociar el PDF exacto que se utilizó. Registrar después las respuestas y los cambios de fase.

## Qué se cuenta

| Indicador | Criterio |
| --- | --- |
| Muestra | Hasta las 500 verificaciones activas más recientes del usuario dentro de las últimas 24 horas. Se avisa si hay más. Se excluyen descartes, cierres conocidos, candidaturas en curso o terminadas y repeticiones por firma de empresa, puesto y lugar. Una ficha guardada como interesada sigue accesible. |
| Compatible | Pasa los filtros y comparte al menos una etiqueta canónica con el CV base. Las etiquetas públicas proceden de `radar_item.publicSkills` de la migración 0052. Sin evidencia para puntuar se muestran ofertas verificadas, guiones en los contadores de afinidad y valores nulos en la API. |
| Afinidad | Se redondea `95 × coincidencias / competencias públicas distintas` y se suman 5 puntos por ubicación preferida si hay coincidencia. Las reglas explícitas de idioma del perfil pueden limitar la puntuación. El porcentaje mide cobertura de términos. |
| Alta afinidad | Más del 85 % después de aplicar los límites. |
| Nueva compatible | Compatible sin guardar, anunciada por primera vez en la última ejecución correcta de alguna búsqueda activa. Abrir la página no la marca como leída. La primera verificación puede ser posterior a la fecha original del anuncio. |
| Recién publicada | Compatible con instante de publicación conocido, no futuro y de antigüedad estrictamente inferior a 24 horas. Una fecha sin hora o sin zona no acredita este dato. |
| Competencias por revisar | Hasta tres etiquetas públicas ausentes en el CV, una aparición por oferta compatible, con denominador visible. La ausencia de una mención no demuestra desconocimiento. |
| Seguimientos | Fecha de seguimiento vencida en interesadas, enviadas, entrevistas u ofertas. Se muestran las tres más antiguas con su enlace. |
| Versión y canal | Se agrupa el primer evento `sent` por candidatura con su `exportId` de la misma cuenta y el canal de origen de la ficha. Solo cuentan respuestas registradas y cambios a entrevista u oferta posteriores al envío, una vez por candidatura. Si falta el PDF inicial se omite la candidatura. Los reenvíos no cambian la atribución. Se muestran hasta cinco combinaciones, sin extrapolar tasas. |

El [detector](../src/lib/offer-radar/requirements.ts) interpreta requisitos explícitos en español e inglés. Estima C1 para «fluido» si falta un nivel concreto y trata nativo o bilingüe como la categoría superior. No usa el idioma del anuncio para inferir un requisito. El filtro adicional de inglés empieza sin máximo. Los filtros de años y tecnología empiezan activos y se pueden desactivar por separado. Los años desconocidos se distinguen de cero. Las familias de tecnología permiten reconocer, por ejemplo, Java y Spring Boot, C# y .NET, Go, COBOL o Python y sus frameworks. El cálculo de cobertura usa etiquetas exactas. Las expresiones ambiguas, la cobertura de etiquetas y la información incompleta de cada portal limitan la precisión.

## Datos y operación

- [0053](../drizzle/0053_for_you.sql) añade requisitos públicos, primera verificación activa, estado de programación, indicador de novedad e índices. Las búsquedas anteriores permanecen inactivas. [0054](../drizzle/0054_radar_preferences.sql) separa las preferencias del radar de `careerProfile` para conservar evaluaciones de IA previas.
- El [worker](../scripts/ai-worker.ts) reutiliza `ai_job` con `kind=offer_radar`. Procesa una búsqueda vencida por turno disponible y comprueba la cola de programación como máximo una vez cada diez segundos por proceso. El trabajo lleva criterios públicos e identificadores. El cruce con el CV y el perfil se hace al leer [el resumen](../src/lib/offer-radar/for-you.ts). Las fuentes opcionales Map e InfoJobs pueden recibir filtros de búsqueda según la configuración mostrada.
- El [planificador](../src/lib/offer-radar/schedule.ts) admite tres búsquedas activas por cuenta registrada. La primera queda disponible al activarla. Entre éxitos se mantiene un intervalo mínimo de 24 horas incluso si se pausa y reactiva. El inicio efectivo depende de la cola. Se comprueban automáticamente hasta 12 enlaces por pasada, dando prioridad a los nuevos y después a los pendientes o más antiguos. La búsqueda manual permite revisar el resto y continuar la paginación.
- Se reclama la fila con `SKIP LOCKED` y se serializan los cambios por usuario. El intento debe seguir vigente al publicar. Resultados, verificaciones, novedades y cursor de éxito se confirman juntos. Una pausa o la pérdida del intento impiden publicar. Si ninguna fuente responde o todos los enlaces agotan el tiempo, se conserva el cursor anterior. Un fallo terminal permite otro intento a partir de los 30 minutos desde la reserva. Una ejecución parcialmente válida puede conservar resultados de las fuentes disponibles.
- Una novedad requiere que la URL se viera desde la activación, que su primera verificación activa esté dentro del intervalo desde el último éxito y que la comprobación siga fresca al publicar (menos de 15 minutos). Se excluyen posibles republicaciones, ofertas guardadas, ocultas o vencidas. Un índice único parcial evita repetir el aviso en búsquedas solapadas.
- [MCP](../mcp/README.md) expone `matchply_for_you` con `{}` mediante `GET /api/v1/agent/radar?forYou=1`. Requiere conjuntamente `applications:read`, `profile:read` y `cv:read`. No incluye el texto del CV, ofertas completas, nombres de archivo ni enlaces de descarga. Los cambios de preferencias y programación requieren una sesión propia en la web.

## Verificación local

Usar PostgreSQL local aislado y seguir los perfiles de [CI](../.github/workflows/ci.yml). Las pruebas de migración y de navegador utilizan bases de prueba separadas. El servidor de navegador y los tests HTTP deben apuntar a la misma base y al mismo origen local. Para reproducir las comprobaciones dirigidas desde la raíz, después de preparar las variables de cada perfil, ejecutar los comandos correspondientes.

| Perfil | Comando |
| --- | --- |
| Requisitos y fechas, sin red | `node --import tsx --test scripts/offer-radar-fit.test.ts` |
| Base de datos | `npm run test:integration` y `npm run test:integration:single-connection` |
| Migraciones con datos anteriores | `npm run test:integration:migration` |
| Web standalone local | `npm run test:http` y `npm run test:e2e -- --project=regression e2e/for-you.regression.spec.ts` |
| MCP | `npm run mcp:build` y, tras compilar la web, `npm run test:radar:mcp` en la base vacía específica del script |

La variable opcional `FOR_YOU_SCREENSHOTS` apunta al directorio local de capturas. La regresión usa anuncios y usuarios sintéticos. El modo opcional `npm run test:radar:mcp -- --live` consulta una fuente pública y guarda una ficha temporal en la base local. Sus resultados dependen del catálogo disponible.
