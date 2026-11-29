# Backend de tienda de ropa

API REST en Node.js y Express 5, con Sequelize 6 y MySQL/MariaDB. El proyecto gestiona catálogo, variantes por talla y color, clientes y pedidos con inventario transaccional.

## Instalación local en Linux

Necesitas Git, Node.js 22.12 o posterior, npm, Bash y un servidor MySQL o MariaDB activo. Los ejemplos HTTP usan curl. Usa una base local de desarrollo o demostración. Si vas a crearla con `db:create`, la cuenta configurada debe tener permiso para crearla. Para aplicar las migraciones necesita permisos de DDL, incluidos los de triggers, además de acceso de lectura y escritura a esa base.

```bash
git clone https://github.com/FrancoGonzalez-B/ProyectBackend.git
cd ProyectBackend
git rev-parse --short HEAD
node --version
npm --version
node -e 'console.log(require.resolve("./presentation/errorHandlers"))'
```

Usa la revisión acordada por el equipo. La capa HTTP se recuperó en `50eb987`. Si la comprobación devuelve `MODULE_NOT_FOUND`, revisa el hash de tu copia antes de preparar la base. El commit `57c59b7` eliminaba módulos que `app.js` necesita para arrancar.

```bash
npm ci
test -e .env || cp .env.example .env
node -e 'console.log(require("node:crypto").randomBytes(48).toString("hex"))'
${EDITOR:-vi} .env
```

Copia el secreto generado en `AUTH_SECRET` y completa las variables según tu instalación. Guarda `.env` localmente.

| Variable | Uso |
| --- | --- |
| `PORT` | Puerto HTTP. El valor predeterminado es `3000`. |
| `DB_HOST`, `DB_PORT` | Dirección y puerto de la base. El ejemplo usa `127.0.0.1:3306`. |
| `DB_NAME` | Nombre de la base principal. Para una demostración local puedes usar `backendtienda_demo`. |
| `DB_USER`, `DB_PASSWORD` | Credenciales locales de MySQL/MariaDB. Usa una cuenta con los permisos necesarios sobre la base elegida. |
| `AUTH_SECRET` | Secreto de firma de al menos 32 bytes. Usa un valor aleatorio propio del entorno. |
| `JWT_REFRESH_SECRET`, `JWT_RESET_SECRET` | Secretos independientes de al menos 32 bytes para refresh y recuperación. Si se omiten, se usa `AUTH_SECRET`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `MAIL_FROM` | Configuración opcional del proveedor SMTP. En producción se requieren host, puerto, emisor y URL de recuperación; usuario y contraseña SMTP deben configurarse juntos. |
| `PASSWORD_RESET_URL` | URL HTTPS de la pantalla cliente que recibe el parámetro `token`. Es obligatoria en producción. |
| `EXPOSE_RESET_TOKEN` | Por defecto `false`. Solo puede ser `true` con `NODE_ENV=development` o `test`; el servidor rechaza esa configuración en producción. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Solo se usan al crear una cuenta administradora. Se pueden entregar al comando como variables temporales. |
| `ADMIN_NAME`, `ADMIN_PHONE`, `ADMIN_ADDRESS` | Datos opcionales de la cuenta que crea el script. |
| `TEST_DB_NAME` | Nombre opcional para la suite de integración. Debe ser nuevo y empezar por `tiendatest_`. |

### Base y datos iniciales

Ejecuta los comandos en este orden. Si el equipo ya creó la base y te dio acceso, empieza con `npm run db:migrate`.

```bash
npm run db:create
npm run db:migrate
npm run db:seed
npm run db:verify
```

`db:create` crea la base configurada en `DB_NAME` si todavía no existe. Las migraciones crean o actualizan el esquema y conservan su historial. Los seeders agregan categorías, productos, variantes, dos clientes de muestra y dos pedidos con detalles. Esos clientes tienen la contraseña nula. `db:verify` revisa integridad de inventario y pedidos en la base configurada.

Trabaja sobre una base local de demostración para ensayar migraciones. Si necesitas actualizar una base con datos propios, respáldala antes. Crea una migración nueva para los cambios de esquema. El comando `db:migrate:undo` intenta revertir la última migración y la reconciliación histórica exige una migración de transición. `db:seed:undo` intenta revertir los datos de los seeders.

### Cuenta administradora y arranque

En Bash, define una clave de prueba única. La lectura silenciosa evita escribirla en el historial del shell.

```bash
read -r -s -p 'Contraseña del administrador de demostración: ' admin_password
printf '\n'
ADMIN_EMAIL=admin@example.test ADMIN_PASSWORD="$admin_password" npm run auth:create-admin
unset admin_password
```

El script exige una contraseña de 10 a 256 caracteres, la almacena como hash scrypt y rechaza crear una cuenta con un correo ya registrado. Una vez preparada la cuenta, inicia la API.

```bash
npm start
```

Abre otra terminal para comprobar la respuesta. Ajusta el puerto si cambiaste `PORT`.

```bash
curl -fsS http://localhost:3000/salud
curl -fsS -o /dev/null http://localhost:3000/openapi.json
```

Se espera `{"estado":"ok"}` en salud. En desarrollo puedes usar `npm run dev`, que reinicia el proceso cuando cambias código.

## Arquitectura y recorrido

| Lugar | Responsabilidad |
| --- | --- |
| `app.js` | Ensambla Express, conecta servicios y repositorios, monta rutas y arranca el servidor después de autenticar la conexión a MySQL. |
| `presentation/` | Traduce HTTP a llamadas de aplicación. Contiene routers, DTO, controladores y manejo de errores. |
| `application/services/` | Coordina casos de uso y valida los criterios de negocio que corresponden a cada servicio. |
| `domain/` | Define las entidades, estados, errores y contratos de repositorio. |
| `infrastructure/` | Implementa los repositorios y modelos Sequelize, las transacciones, el hash de contraseñas y la firma de tokens. |
| `database/` | Contiene la configuración de Sequelize CLI, las migraciones y los seeders. |

Para explicar `GET /productos`, sigue el router de productos y `ProductosController.js` en presentación, `ProductoService.js` en aplicación y `ProductoRepositorySQL.js` en infraestructura. El servicio valida página, límite y filtros. El repositorio aplica la consulta a Sequelize y el controlador devuelve el resultado JSON. El [modelo y los diagramas](docs/modelo-y-arquitectura.md) muestran también el flujo de pedidos.

## Contrato HTTP y autenticación

| Ruta | Operaciones |
| --- | --- |
| `/salud`, `/openapi.json`, `/api-docs/` | Salud, contrato OpenAPI y Swagger UI. |
| `POST /auth/registro`, `POST /auth/login` | Registro de cliente e inicio de sesión. El registro siempre asigna el rol `customer`. |
| `POST /api/auth/recuperar`, `POST /api/auth/restablecer` | Solicitud genérica y restablecimiento de contraseña con JWT de un solo uso. Las rutas heredadas `/auth/recuperar` y `/auth/restablecer` siguen disponibles. |
| `/categorias`, `/productos` | CRUD. Lecturas públicas y escrituras administrativas. |
| `/productos/:id/variantes` | Listado público. Crear, actualizar y eliminar requieren un administrador. |
| `/clientes` | CRUD administrativo. El alta de una cuenta con contraseña se realiza mediante el registro. |
| `/pedidos` | Crear, listar, consultar, avanzar estado o cancelar. Requiere autenticación. El cliente opera sobre sus propios pedidos. El administrador puede consultar todos y avanzar estados. |
| `/admin/tablas` | Registra y crea tablas personalizadas. Permite listar definiciones y exportar su migración. Requiere administrador y permisos de creación de tablas en la base. |

El [contrato OpenAPI](docs/openapi.json) define cuerpos, parámetros, permisos y respuestas. Con la API activa, abre `http://localhost:3000/api-docs/`. Para una operación protegida, inicia sesión con `POST /auth/login` y pega el valor de `token` en **Authorize**. Swagger añade el prefijo `Bearer`. En curl o en otro cliente, envía `Authorization: Bearer <token>`. La lógica de transporte y permisos se aplica en presentación y la firma y validación del token se implementan en `infrastructure/security/tokens.js`.

### Recuperación y restablecimiento de contraseña

`POST /api/auth/recuperar` acepta `{ "email": "persona@example.test" }` y devuelve el mismo mensaje tanto si la cuenta existe como si no. Para cuentas existentes envía un enlace mediante SMTP a `PASSWORD_RESET_URL`, agregando el JWT como parámetro `token`. Configura esa URL para que apunte a la pantalla de restablecimiento de tu cliente; este repositorio no incluye esa pantalla.

El JWT usa el propósito `password_reset`, vence a los 15 minutos y solo se conserva en la base su hash SHA-256 junto con el identificador de usuario, `jti` y expiración. `POST /api/auth/restablecer` acepta `{ "token": "...", "password": "..." }`; la clave debe tener entre 12 y 256 caracteres y no puede repetir la actual. El consumo del token, el cambio de contraseña, el incremento de `tokenVersion` y la revocación de refresh tokens ocurren en una transacción. Después, las sesiones previas requieren autenticarse nuevamente.

En producción, configura SMTP, una URL HTTPS y secretos de al menos 32 bytes para `AUTH_SECRET`, `JWT_REFRESH_SECRET` y `JWT_RESET_SECRET`. No se incluyen credenciales de proveedor. El servidor no devuelve ni registra el token en producción y se niega a iniciar si `EXPOSE_RESET_TOKEN=true`. Para una prueba local sin SMTP, activa el token de respuesta únicamente con `NODE_ENV=development` o `NODE_ENV=test` y `EXPOSE_RESET_TOKEN=true`; no habilites esa opción en un entorno compartido.

Ejemplo de consulta pública en Linux:

```bash
curl -fsS 'http://localhost:3000/productos?categoria=1&estado=DISPONIBLE&buscar=polera&ordenarPor=precio&descendente=true&pagina=1&limite=10'
```

Ajusta `categoria` al ID de tu base. La respuesta contiene `items`, `total`, `pagina`, `limite` y `totalPaginas`. El límite admitido va de 1 a 100.

Las respuestas de error de la API siguen la siguiente estructura:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Los datos enviados no cumplen las validaciones",
    "details": [{ "campo": "email", "mensaje": "Email inválido" }]
  }
}
```

Entre los estados que conviene mostrar en la defensa están `400` para una solicitud inválida, `401` para credenciales ausentes o inválidas, `403` para permisos insuficientes, `404` para un recurso inexistente, `409` para un conflicto y `422` para un cuerpo rechazado por validación. Consulta el contrato de cada operación para sus respuestas específicas.

### Inventario y pedidos

- El stock se controla por talla y color en `product_variants`. El stock del producto refleja el total de sus variantes.
- Si un producto tiene varias variantes, indica `varianteId` en el detalle de un pedido. El servidor calcula el precio unitario y el total desde la base.
- El dominio comprueba que el producto esté activo y que alcance el stock de la variante. El repositorio lee el stock bajo bloqueo y guarda el pedido, sus líneas y el descuento en la misma transacción. Si falla una operación, la transacción se revierte.
- La secuencia de avance es `PENDIENTE → CONFIRMADO → ENVIADO → ENTREGADO`. Solo se cancela un pedido pendiente. La cancelación repone el stock dentro de la transacción.

### Tablas personalizadas desde Swagger

Con una sesión administradora en una base de demostración, puedes enviar este cuerpo a `POST /admin/tablas`:

```json
{
  "nombre": "promociones",
  "columnas": [
    { "nombre": "titulo", "tipo": "texto", "longitud": 150, "obligatorio": true },
    { "nombre": "descuento", "tipo": "decimal", "obligatorio": true },
    { "nombre": "activa", "tipo": "booleano" }
  ]
}
```

La respuesta `201` identifica la tabla física `personalizada_promociones`. Usa `GET /admin/tablas/personalizada_promociones/migracion` para obtener el nombre de archivo y el contenido del cambio de esquema. La operación permite reproducir la tabla en otra base mediante una migración revisada. Para gestionar registros de esa tabla se necesitaría implementar su propio CRUD.

## Pruebas y evidencia

Ejecuta las pruebas desde la revisión que se va a defender:

```bash
git rev-parse HEAD
npm test
npm run test:integration
npm run db:verify
```

`npm test` ejecuta las pruebas de Node.js. La integración levanta la API, usa MySQL/MariaDB real y crea bases nuevas para los escenarios de prueba y migración. Usa credenciales de prueba con permiso para crearlas y para aplicar migraciones y triggers. Si omites `TEST_DB_NAME`, el script genera un nombre con prefijo `tiendatest_`. Las bases se conservan al finalizar y el reporte se escribe en `reports/integration.json`. `db:verify` consulta `DB_NAME` de tu entorno local.

Las pruebas unitarias no requieren SMTP. La integración necesita un servidor MySQL/MariaDB local disponible y permisos para crear bases temporales; no usa la base principal configurada en `DB_NAME`.

Para una comprobación manual, importa la [colección Postman](docs/pruebas.postman_collection.json) y configura `baseUrl`. Usa las credenciales de demostración únicamente en tu cliente local. La colección incluye casos de CRUD, validación, recursos inexistentes y consultas filtradas. Para demostrar persistencia, crea el dato de prueba, reinicia únicamente la API, vuelve a consultarlo y completa la limpieza del caso.

Registra comandos, resultados y el hash de Git en la evidencia de la revisión que vas a defender. [Evidencias registradas](docs/evidencias-pruebas.md) · [Retroalimentación](docs/retroalimentacion.md) · [Guion de defensa](docs/presentacion-y-defensa.md)

## Despliegue

Los pasos de este README preparan el entorno local. El procedimiento de contenedores, CI/CD y Kuberos UCT está pendiente de integración y verificación. Documenta los comandos de despliegue cuando el equipo los valide, junto con la URL institucional, la revisión desplegada, el procedimiento de migración, los logs, la comprobación de salud y los pasos de reversión. Mantén los secretos en el entorno de despliegue y fuera de Git.

## Equipo

| Integrante | Área principal |
| --- | --- |
| Benjamin Aedo | Coordinación, seguimiento, documentación e integración |
| Franco Gonzales | Dominio y datos. Para esta entrega también documenta la continuidad de las Entregas I y II. |
| Lucas Martinez | API y lógica de negocio |
| Francisco Martinez | Calidad y pruebas |

Al preparar la entrega, vincula las ramas y los pull requests verificados con sus responsables y con el commit evaluado.
