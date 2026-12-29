# Matchply en Amplify Gen 3

Esta rama se ejecuta en una aplicación independiente y exclusivamente en el entorno `preview`. El VPS conserva el dominio y los datos originales. La rama no se fusiona en main. No usar la conexión de producción para la web, el worker ni las migraciones.

## Preparación

- Usar Node 22.12 o posterior, npm y AWS CLI con soporte para amplifygen3. Instalar con npm ci en un checkout sin dependencias.
- Ejecutar `npm run build:amplify` para crear el paquete de Next.js con sus dos funciones, middleware y servidor. Comprobar `/api/health` y `/api/pdf-worker`.
- Ejecutar `npm run build:lambda` para generar `dist/matchply-worker.zip`. La función puede ejecutar hasta un trabajo de investigación y uno de IA por invocación.
- Ejecutar `node aws/prepare.mjs` desde la rama aws-amplify, con todos los cambios guardados en Git. La ruta devuelta contiene solo las fuentes seleccionadas del último commit y las migraciones Drizzle convertidas a nombres válidos en Amplify. Desplegar desde esa ruta. Las migraciones se aplican antes del build. No ejecutar db:push ni aplicar las mismas migraciones de nuevo con Drizzle.

## Despliegue de prueba

1. Crear la aplicación matchply-aws-trial en una cuenta de prueba con el plan Basic. Comprobar la región de la cuenta y mantener todos los recursos en la misma región. Restringir el acceso a la URL de preview antes de importar cualquier dato real.
2. Guardar en PREVIEW_AUTH_SHA256 el SHA-256 hexadecimal de la cabecera Basic completa generada con una clave aleatoria de 192 bits. El build privado deniega el acceso si falta el hash. Usar HTTPS. La cabecera Basic ocupa Authorization, de modo que esta puerta es solo para la prueba web y no permite probar directamente los clientes Bearer. Configurar NEXTAUTH_SECRET nuevo, NEXTAUTH_URL de la web de prueba, AUTH_TRUST_HOST=true, DATABASE_POOL_MAX=4 y PDF_WORKER_POOL_SIZE=0 en el servidor. No incluir secretos en variables públicas ni activar Stripe en vivo, envíos de correo o analítica real. NextAuth sigue gestionando los usuarios.
3. Ejecutar `aws amplifygen3 deploy --env preview` desde el directorio preparado. Verificar los permisos del rol y la URL. Amplify inyecta el ARN de la rama y el host de PostgreSQL. El conector obtiene credenciales temporales de IAM. El rol de la web debe poder enviar mensajes únicamente a la cola de la prueba. El modo scoped puede bloquear SQS incluso si el rol lo permite. Revisar la política efectiva antes de cambiar el modo en la aplicación aislada.
4. Subir el ZIP privado a S3 en la misma región. Crear la pila de CloudFormation con worker.yml, el ARN de la rama preview, el nombre y host de su base y la ubicación del ZIP. La pila crea el rol web PreviewRole. Comprobar que solo tiene PreviewOnly antes de asignarlo al entorno de prueba. Configurar MATCHPLY_WORKER_QUEUE_URL con la salida QueueUrl. Configurar las claves de prueba necesarias de IA en el servidor y en Lambda. Habilitar ResearchEnabled al validar el proveedor. SQS transporta solo avisos, PostgreSQL mantiene la cola. EventBridge recupera trabajos cada dos horas. Estos recursos quedan fuera del plan Basic de Amplify.
5. Validar el acceso privado, la denegación de la API de datos y la conexión al destino exacto. Solo entonces crear en el destino vacío la marca `CREATE TABLE public.matchply_aws_private_preview (id integer PRIMARY KEY)`. La marca por sí sola no protege el acceso.
6. Ejecutar `node aws/copy-preview.mjs` con SOURCE_READ_URL de solo lectura, PREVIEW_HOST y PREVIEW_WRITE_URL obtenida para esa rama mediante `aws amplifygen3 db token --env preview`. Inyectar las URI desde un proceso seguro, fuera de Git y de los argumentos de consola. Las conexiones remotas requieren sslmode=verify-full. Se compara el número de filas de cada tabla dentro de una transacción. Los datos personales de negocio permanecen en la copia. No se transfieren contraseñas, sesiones, claves de extensión o API, identificadores de cobro ni eventos de Stripe. Los trabajos pendientes se marcan fallidos para evitar dobles ejecuciones. Habilitar acceso de prueba solo a la cuenta designada.
7. Comparar CV, ofertas, contactos y empresas. Verificar el login, la generación y descarga de PDF y un trabajo nuevo de cada cola. Comprobar que no hubo envíos ni cambios de datos en el VPS y medir el consumo mensual proyectado antes de decidir una migración.

Umami, el correo, los proveedores de IA y la configuración externa de Google y Stripe requieren sus propios entornos de prueba. Un build local no verifica esos servicios.

## Copia cifrada desde el VPS

Para la prueba en Estocolmo se puede usar un archivo filtrado en vez de conectar directamente ambas bases. Este flujo no necesita la marca de la copia directa. Antes de importar, verificar en la URL de preview que el acceso sin autorización recibe 401 y que la clave correcta permite comprobar la salud de PostgreSQL. Comprobar que la entrega de registros SQL esté apagada.

1. Generar SQL con `node aws/snapshot-sql.mjs`. Ejecutarlo en origen con psql -XqAt -v ON_ERROR_STOP=1 en una transacción de solo lectura y pasar la salida directamente a `node aws/seal-snapshot.mjs seal RUTA_CLAVE`. Guardar la salida binaria cifrada fuera del repositorio con umask 077 y pipefail. La clave se crea una sola vez. Conservarla aparte.
2. Pasar la salida de `node aws/seal-snapshot.mjs open RUTA_CLAVE < ARCHIVO_CIFRADO` a `node aws/restore-preview.mjs --verify` sin guardar datos descifrados. Revisar los conteos.
3. Repetir con `--restore-private-preview` en lugar de `--verify` solo en una preview vacía. Definir AWS_BIN, AWS_PROFILE, AWS_REGION y PREVIEW_HOST. El importador coteja el host con el que devuelve AWS CLI para la rama privada. Los datos se insertan en una única transacción y se verifican los conteos antes de confirmar.

Esta copia de negocio no sirve como copia completa de recuperación del VPS. No contiene las credenciales de los usuarios ni permite iniciar sesión con sus contraseñas originales.
