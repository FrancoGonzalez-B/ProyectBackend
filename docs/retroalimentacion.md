# Retroalimentación de las Entregas I y II

Este registro corresponde al Grupo 8 del curso ICINF1108. La fuente es el informe docente **Revisión Proyecto Backend**, páginas 1 y 2 (`g8.pdf`). El informe asignó 15 de 30 puntos y nota 4,0. Se registra cada criterio para poder demostrar tanto las correcciones como los requisitos que ya habían obtenido puntaje completo.

## Registro de observaciones

La revisión del código parte de `57c59b7`. El diff con `9795d71` confirma que ese cambio eliminó los 19 archivos de `presentation/`. El fallo se reprodujo al resolver `./presentation/errorHandlers`. Las comprobaciones de cierre se ejecutaron en `a1e9756`. Consulta [los resultados y el entorno de prueba](evidencias-pruebas.md#recuperación-de-las-entregas-i-y-ii).

| ID y criterio | Observación docente | Cambio, archivos y referencia | Comprobación y estado |
| --- | --- | --- | --- |
| R-01 · Ejecución y endpoints | El commit final borra `presentation/` y la aplicación no arranca. | Se restauraron los 19 archivos de `presentation/` desde `9795d71` en `50eb987`. | Arranque de `app.js` y `GET /salud` con 200. Se contaron 24 operaciones de negocio en los routers recuperados, aparte de autenticación, administración de tablas, salud y documentación. **Resuelta.** |
| R-02 · Modelo de dominio | Cumple el mínimo de entidades y relaciones 1:N. | Conservar modelos y asociaciones de `infrastructure/models/`. Cardinalidades actualizadas en [el modelo de arquitectura](modelo-y-arquitectura.md), commit `7efe48a`. | Revisadas las entidades, sus asociaciones y la nulabilidad de los detalles históricos. Para la defensa, demostrar las relaciones con datos del catálogo y de un pedido. **Cumple según el informe.** |
| R-03 · REST, DTO y OpenAPI | Faltan descripciones y ejemplos en parte de las 32 operaciones documentadas. | Se completó [el contrato OpenAPI](openapi.json) en `23dc029` y se alinearon esquemas y errores en `a1e9756`. DTO y middlewares recuperados en `50eb987`. | Las 32 operaciones tienen descripción y ejemplos. Se cotejaron 66 ejemplos con los esquemas. Swagger y el contrato respondieron 200. La integración comprobó respuestas de validación como 422 para correo largo. **Resuelta.** |
| R-04 · CRUD y persistencia | El CRUD estaba escrito, pero se borraron los routers que lo conectaban. | Se recuperaron los routers de categorías, productos y clientes en `50eb987`. | Pasaron los casos de CRUD de integración. En una prueba adicional se creó una categoría, se reemplazó el proceso HTTP, se leyó la misma categoría y se eliminó. **Resuelta.** |
| R-05 · Validaciones y reglas | La disponibilidad y suficiencia de inventario se deciden dentro del repositorio SQL. | `Producto.validarDisponibilidadDeVariante` aplica la regla de dominio. `PedidoRepositorySQL.js` conserva la lectura bajo bloqueo y la escritura transaccional. Commit `949f6d0`. | Pasaron los casos de producto inactivo, stock insuficiente y stock exacto. En MariaDB pasó la prueba de dos compras simultáneas de la última unidad y solo se aceptó una. **Resuelta.** |
| R-06 · Errores HTTP | El manejador de errores eliminado ya no se puede registrar. | Se recuperó `presentation/errorHandlers.js` en `50eb987`. | Pasaron los casos de JSON mal formado 400, cuerpo demasiado grande 413, ruta inexistente 404 y DTO inválido 422. Se verificó la forma de error en las pruebas del manejador. **Resuelta.** |
| R-07 · Filtro, orden y paginación | La consulta existe en el repositorio y falta la ruta que la expone. | Se recuperó el router de productos en `50eb987`. `ProductoService.js` valida los criterios y `ProductoRepositorySQL.js` aplica la consulta. | El caso HTTP de integración aplicó categoría, búsqueda, orden y paginación y comprobó el contador y los resultados. **Resuelta.** |
| R-08 · Arquitectura | Las carpetas existen y falta la capa de presentación. | Capa HTTP recuperada en `50eb987` y regla de stock movida a dominio en `949f6d0`. El [modelo de arquitectura](modelo-y-arquitectura.md) explica el recorrido. | `POST /pedidos` verificado por HTTP con MySQL/MariaDB. La integración validó permisos, descuento y reversión de inventario. **Resuelta.** |
| R-09 · Migraciones y seeders | Cumple. Los archivos están versionados bajo `database/`. | Conservar `database/migrations/`, `database/seeders/` y sus rutas en `.sequelizerc`. | En una base desechable, ejecutar `npm run db:migrate`, `npm run db:seed` y `npm run db:verify`. **Cumple según el informe.** |
| R-10 · Pruebas iniciales | Tres archivos de prueba dependen de módulos eliminados. | `50eb987` recuperó los imports necesarios para `tests/api.test.js`, `tests/auth.test.js` y `tests/validation.test.js`. | `npm test` aprobó 25 pruebas y `npm run test:integration` aprobó 21 comprobaciones en `a1e9756`. **Resuelta.** |

## Evidencia de cierre

Para marcar una fila como resuelta, registrar el commit o PR, el comando o solicitud HTTP, el resultado observado y la fecha. [Las evidencias anteriores](evidencias-pruebas.md) documentan una ejecución histórica. El informe de la versión final debe vincular sus resultados al commit que se defiende.

- [Preparación en Linux](../README.md), commit `aa5a472`. Incluye una comprobación previa que detecta la ausencia de la capa HTTP sin instalar dependencias.
- [Guion de defensa](presentacion-y-defensa.md), commit `e1f463a`. Relaciona los escenarios demostrables con sus resultados esperados y los archivos que los ponen a prueba.

## Seguimiento después de integrar autenticación

Estos hallazgos surgieron al verificar la Entrega III. Complementan la revisión docente de las Entregas I y II.

| Hallazgo | Cambio y comprobación | Estado |
| --- | --- | --- |
| **S-01 · Catálogo después de la integración** | En `1abd6ec` faltaba la asociación Producto–Variante y la integración quedó en 9 de 21. Se recuperaron ambos alias en `8dc69a3` y se agregó una prueba en `tests/models.test.js`. Con `19e9b76` se verificaron 33 pruebas locales y 21 comprobaciones de integración. | Resuelto en la rama de trabajo. |
| **S-02 · Contrato y guía de uso** | `19e9b76` documenta las siete rutas de autenticación y distingue el JWT Bearer de la cookie de renovación. Se actualizó la configuración de ejemplo y el README con los pasos de Linux. Swagger respondió 200 y el perfil devolvió 200 con credencial y 401 sin ella. | Documentación actualizada. La ejecución se probó en Windows con MariaDB aislada. |
| **S-03 · Sesión y recuperación** | La ruta de la cookie difiere del montaje de Express. Falta entregar la recuperación por correo y comprobar la rotación y el uso único ante solicitudes simultáneas. El flujo completo requiere una prueba de extremo a extremo. | Pendiente de integración y verificación por el equipo. |

Consulta [los resultados de esta revisión](evidencias-pruebas.md#regresión-del-catálogo-después-de-integrar-jwt).
