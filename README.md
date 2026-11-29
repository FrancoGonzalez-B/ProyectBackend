# Backend de tienda de ropa

La API lleva el catálogo, el stock por talla y color y los pedidos de la tienda. Está hecha con Node.js, Express, Sequelize y MySQL/MariaDB.

## Levantar el proyecto en Linux

Necesitas Git, Node.js 22.12 o posterior, npm y un servidor MySQL o MariaDB activo. Los comandos usan Bash. Para las consultas de ejemplo, instala también curl.

```bash
git clone https://github.com/FrancoGonzalez-B/ProyectBackend.git
cd ProyectBackend
git rev-parse --short HEAD
npm ci

if [ ! -f .env ]; then
  cp .env.example .env
  node -e 'const { randomBytes } = require("node:crypto"); for (const key of ["AUTH_SECRET", "JWT_REFRESH_SECRET", "JWT_RESET_SECRET"]) console.log(key + "=" + randomBytes(48).toString("hex"))' >> .env
fi

${EDITOR:-vi} .env
```

En `.env`, cambia `DB_USER` y `DB_PASSWORD` por los datos de tu servidor. Si ya tienes una base con datos, elige otra para la demostración, por ejemplo `backendtienda_demo`. Guarda los secretos generados en ese archivo local.

| Variable | Para qué sirve |
| --- | --- |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Base y cuenta de la aplicación. La cuenta necesita permiso de creación si usas `db:create` y permisos para tablas y triggers al migrar. |
| `DB_HOST`, `DB_PORT`, `PORT` | Dirección y puerto de MySQL/MariaDB y puerto HTTP de la API. Los valores locales son `127.0.0.1`, `3306` y `3000`. |
| `AUTH_SECRET`, `JWT_REFRESH_SECRET`, `JWT_RESET_SECRET` | Secretos de firma de acceso, renovación y recuperación. Genera un valor distinto de al menos 32 bytes para cada uno. |
| `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL` | Vida útil en segundos. Por defecto, 15 minutos para acceso y 7 días para renovación. |
| `CORS_ORIGINS` | Orígenes del frontend permitidos, separados por comas. |
| `COOKIE_SECURE`, `COOKIE_SAMESITE` | Ajustes de la cookie. La plantilla usa HTTP local con `false` y `lax`. Para HTTPS se requiere `COOKIE_SECURE=true`. |
| `EXPOSE_RESET_TOKEN` | Mantén el valor `false` para impedir que el token de recuperación aparezca en la respuesta HTTP. |

### Preparar la base y arrancar

```bash
npm run db:create
npm run db:migrate
npm run db:seed
npm run db:verify
```

Las migraciones preparan las tablas y los seeders cargan un catálogo pequeño con clientes y pedidos de muestra. Esos clientes sirven para consultar datos. Para iniciar sesión como administrador, crea una cuenta local con este comando y elige una contraseña de al menos 12 caracteres.

```bash
read -r -s -p 'Contraseña del administrador local: ' admin_password
printf '\n'
ADMIN_EMAIL=admin@example.test ADMIN_PASSWORD="$admin_password" npm run auth:create-admin
unset admin_password
npm start
```

En otra terminal, comprueba que el servidor conteste.

```bash
curl -fsS http://localhost:3000/salud
```

Deberías recibir `{"estado":"ok"}`. Usa `npm run dev` si quieres que Express se reinicie cada vez que guardes cambios. Para cambiar el esquema, agrega una migración nueva. Haz un respaldo antes de actualizar una base que ya tenga datos.

## Probar la API

Abre [Swagger UI en local](http://localhost:3000/api-docs/) o importa la [colección Postman](docs/pruebas.postman_collection.json). Para una primera prueba, consulta el catálogo público.

```bash
curl -fsS 'http://localhost:3000/productos?categoria=1&ordenarPor=precio&descendente=true&pagina=1&limite=10'
```

Ajusta el ID de categoría a tus datos. La respuesta incluye `items`, `total`, `pagina`, `limite` y `totalPaginas`. El límite admite valores de 1 a 100.

| Ruta | Qué puedes hacer |
| --- | --- |
| `/categorias`, `/productos` y `/productos/:id/variantes` | Consultar el catálogo. Para crear, editar o borrar necesitas una cuenta administradora. |
| `/clientes` | Administrar los datos de clientes. El alta con contraseña se hace por registro. |
| `/pedidos` | Crear y consultar pedidos propios. El administrador puede consultar todos y avanzar su estado. La cancelación se aplica a pedidos pendientes. |
| `/admin/tablas` | Crear tablas personalizadas, listar sus definiciones y exportar su migración con permisos de administrador. |

### Iniciar sesión y revisar permisos

En Swagger, abre `POST /auth/login` e inicia sesión con la cuenta de prueba. Copia el campo `token` y pégalo en **Authorize**. Prueba `GET /auth/perfil` para ver la cuenta asociada. En otros clientes HTTP envía el JWT como `Authorization: Bearer <token>`. Un `401` indica que faltan credenciales válidas y un `403` que la cuenta no tiene permiso para esa operación.

El router incluye `POST /auth/registro`, `/auth/refresh`, `/auth/logout`, `/auth/recuperar` y `/auth/restablecer`. El registro crea clientes y pide al menos 12 caracteres, al igual que el restablecimiento. Los cuerpos, permisos y errores se detallan en el [contrato OpenAPI](docs/openapi.json).

Para publicar la autenticación aún hay que alinear la ruta de la cookie con `/auth`, completar la entrega de recuperación por correo y verificar el uso único de los tokens con solicitudes simultáneas. Con la configuración de ejemplo, la recuperación responde sin incluir el token mientras se implementa la entrega por correo.

## Cómo se guarda un pedido

Express valida el cuerpo en `presentation/` y el controlador comprueba quién puede pedir. `PedidoService`, en `application/`, entrega el caso al repositorio de `infrastructure/`. El repositorio bloquea las filas de inventario, consulta la regla de disponibilidad en `domain/` y guarda el pedido, sus líneas y el descuento de stock en la misma transacción. Si falla un paso, la operación se revierte.

El stock pertenece a cada variante. Si un producto tiene varias tallas o colores, manda el `varianteId` de lo que quieres pedir. La API calcula el precio con los datos de la base. Los estados avanzan de `PENDIENTE` a `CONFIRMADO`, `ENVIADO` y `ENTREGADO`. Cancelar un pedido pendiente repone sus unidades. [Diagrama y recorrido por archivo](docs/modelo-y-arquitectura.md)

## Pruebas

```bash
git rev-parse HEAD
npm test
npm run test:integration
npm run db:verify
```

`npm test` ejecuta las pruebas de Node.js. La integración levanta la API con MySQL/MariaDB real y necesita una cuenta que pueda crear bases, migrar y crear triggers. El comando genera una base separada con prefijo `tiendatest_` y guarda el resultado en `reports/integration.json`. Si indicas `TEST_DB_NAME`, usa un nombre nuevo con ese mismo prefijo. `db:verify` comprueba el inventario y los pedidos en la base configurada en `.env`.

Para probar la persistencia a mano, ejecuta los casos 10 y 11 de Postman, reinicia solo la API, recupera la categoría con el caso 12 y bórrala con el 13. [Evidencias por commit](docs/evidencias-pruebas.md) · [Retroalimentación](docs/retroalimentacion.md) · [Guion de defensa](docs/presentacion-y-defensa.md)

## Despliegue

La rama DevOps tiene una propuesta de Docker Compose con API, MySQL, phpMyAdmin y un migrador. Queda pendiente probarla con el código integrado y documentar la URL de Kuberos UCT, los comandos de operación y el procedimiento para volver a una versión compatible. [Rama de integración DevOps](https://github.com/FrancoGonzalez-B/ProyectBackend/tree/implementacion-devops-backend)
