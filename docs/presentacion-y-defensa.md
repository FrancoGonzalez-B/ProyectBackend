# Guion para la presentación y defensa

La exposición y la demostración duran 10 minutos y admiten hasta 15 diapositivas. La persona sorteada presenta y opera la API. Todo el equipo debe poder repetir los pasos y responder preguntas sobre el código.

## Problema y alcance P1–P7

- **P1 — Situación.** La tienda necesita coordinar el catálogo de ropa, las existencias por talla y color y los pedidos.
- **P2 — Actores.** Los clientes consultan el catálogo y gestionan sus pedidos. Los administradores mantienen el catálogo y gestionan los estados de pedidos.
- **P3 — Consecuencias.** Si catálogo e inventario se gestionan por separado, la tienda puede ofrecer una talla agotada o perder el seguimiento de una venta.
- **P4 — Información.** Categorías, productos, variantes con SKU, talla, color, precio y stock, clientes, direcciones, pedidos y detalles con su precio unitario.
- **P5 — Acciones.** Consultar y administrar el catálogo, filtrar y paginar productos, mantener variantes, registrar clientes, crear y consultar pedidos propios, confirmar y despachar pedidos, y cancelar los pendientes según el permiso.
- **P6 — Exclusiones.** El alcance evaluado es el backend. El proyecto deja fuera el cobro con pasarela y la integración con operadores logísticos.
- **P7 — Aceptación.** La revisión entregada debe exponer al menos 15 operaciones de negocio, además de autenticación, e incluir un CRUD completo y una consulta con filtro, orden y paginación. Debe devolver errores JSON uniformes, descontar stock al guardar un pedido y conservar datos después de reiniciar la API.

## Orden de exposición

| Bloque | Tiempo | Qué mostrar |
| --- | ---: | --- |
| Problema, actores y alcance | 0:50 | Explicar el problema con una talla agotada y un pedido realista. |
| Correcciones de las Entregas I y II | 1:20 | Mostrar en el registro la observación, el cambio, el commit y la prueba. Empezar por el arranque y el efecto que tuvo en CRUD, errores y filtros. |
| Datos y reglas de negocio | 1:10 | Mostrar producto → variantes y pedido → detalles. Explicar stock por variante, precio unitario tomado del catálogo y restricción de cancelación. |
| Recorrido y control de acceso | 1:25 | Seguir el recorrido de `POST /pedidos` en el código. Distinguir validación, identidad y permisos. Explicar el ciclo de tokens y el mecanismo de recuperación de la versión que se presenta. |
| Demostración HTTP | 2:20 | Con solicitudes preparadas, mostrar salud, una consulta filtrada, un pedido permitido y un rechazo de acceso. Mostrar el restablecimiento y el rechazo de un segundo uso cuando estén verificados. |
| Pruebas y persistencia | 1:00 | Mostrar los resultados del commit evaluado, un caso con su aserción y la evidencia de persistencia después de reiniciar la API. |
| CI/CD y Kuberos UCT | 1:15 | Mostrar la ejecución del pipeline, la revisión publicada y una respuesta de salud desde la URL institucional cuando estén disponibles. |
| Decisiones y límites | 0:40 | Justificar la transacción de inventario e identificar los límites del alcance. |
| **Total** | **10:00** | |

## Recorrido de un pedido, archivo por archivo

El recorrido HTTP se basa en la implementación conservada en `9795d71`. La revisión `57c59b7` eliminó `presentation/` aunque `app.js` sigue importándola. Antes de ensayar, confirmar que los archivos existen en el commit que se va a mostrar y comprobar que el flujo funciona.

1. [`app.js`](../app.js) ensambla Express, registra el middleware de autenticación de pedidos e inyecta `PedidoRepositorySQL` en `PedidoService`.
2. `presentation/middlewares/auth.js` verifica el Bearer y carga al usuario. `presentation/routes/pedidos.js` conecta el POST con `presentation/dtos/PedidoDTO.js` y con el controlador. El DTO comprueba la forma de la entrada, por ejemplo los IDs y las cantidades de los detalles.
3. `presentation/controllers/PedidosController.js` comprueba si el usuario puede crear el pedido para ese cliente. Llama al servicio y responde `201` cuando el pedido se guarda.
4. [`application/services/PedidoService.js`](../application/services/PedidoService.js) expone el caso de uso y delega la creación en el repositorio inyectado.
5. [`infrastructure/repositories/PedidoRepositorySQL.js`](../infrastructure/repositories/PedidoRepositorySQL.js) abre una transacción, bloquea las filas de los productos y variantes pertinentes, comprueba disponibilidad, calcula el importe con [`domain/money.js`](../domain/money.js) y guarda pedido, detalles y cambios de inventario. La transacción se revierte si falla una operación.
6. [`domain/entities/Pedido.js`](../domain/entities/Pedido.js) expresa las transiciones y permite cancelar solo pedidos pendientes. En el código revisado, la comprobación de disponibilidad y stock de la creación aún está en el repositorio. Para defender una futura extracción, mostrar la regla de dominio y comprobar que la lectura del stock y la escritura siguen dentro de la misma transacción.

## Demostraciones y evidencia

Registrar el hash con `git rev-parse HEAD`. Preparar una base de prueba, cuentas con los permisos adecuados y solicitudes con IDs de esa base. Cada prueba de la tabla indica qué debería ocurrir al ejecutarla en la revisión corregida.

| Comprobación | Resultado esperado | Dónde buscar evidencia |
| --- | --- | --- |
| `GET /salud` y Swagger | `200` en salud y carga del contrato desde `/openapi.json`. | [Pruebas de API](../tests/api.test.js) y [contrato OpenAPI](openapi.json). |
| CRUD de categorías | Crear con `201`, leer y actualizar con `200`, eliminar con `204`. | [Integración](../integration/run.cjs) y [colección Postman](pruebas.postman_collection.json). |
| `GET /productos` con categoría, orden y límite | `200`, resultados de la categoría solicitada y metadatos `total`, `pagina`, `limite` y `totalPaginas`. | Caso de filtro, orden y paginación en [integración](../integration/run.cjs). |
| `POST /pedidos` con un cliente autorizado y stock | `201` y descuento de la cantidad en la variante. Si falta stock, la operación se rechaza y se revierte la transacción. | Casos de stock, última unidad y reversión en [integración](../integration/run.cjs). |
| Ruta protegida sin credencial o con un rol insuficiente | `401` sin identidad válida y `403` cuando el usuario autenticado carece de permiso. | Caso `Protección401/403` en [integración](../integration/run.cjs). |
| Persistencia tras reiniciar la API | La categoría temporal creada antes del reinicio se puede leer después. Eliminarla al finalizar. | [Colección Postman](pruebas.postman_collection.json) y [registro de evidencias](evidencias-pruebas.md). |

En una revisión que arranque, `npm test` ejecuta el conjunto local y `npm run test:integration` ejecuta las comprobaciones de MySQL y HTTP. La integración escribe `reports/integration.json`. [El registro de evidencias](evidencias-pruebas.md) incluye resultados históricos. Para la defensa, reunir los resultados del commit evaluado y relacionarlos con los casos de la tabla y la observación que verifican. Evitar mostrar tokens, contraseñas o valores del entorno.

### Pendientes para la Entrega III

- Confirmar con API la recuperación de `presentation/` y volver a comprobar los flujos de las Entregas I y II. El registro en `docs/retroalimentacion.md` debe vincular las observaciones con los commits y sus comprobaciones.
- Confirmar en la revisión final el ciclo de JWT, renovación, cierre de sesión y recuperación de contraseña con rechazo del segundo uso. El código de seguridad revisado emite un token firmado propio para registro e inicio de sesión.
- Reunir resultados de pruebas unitarias, de integración y de extremo a extremo, incluidos los casos nuevos de seguridad. Guardar la salida del pipeline y el resultado de un control fallido que bloquee la promoción.
- Confirmar con integración y despliegue los contenedores, la URL de Kuberos UCT, el commit desplegado y la evidencia de salud. Llevar anotados el procedimiento de migración y la forma de volver a una revisión compatible.
- Confirmar para cada integrante el usuario, los commits y los enlaces a su rama y pull request. Ensayar la exposición completa con el mismo entorno de demostración.

## Preguntas para ensayar

**¿Por qué hay un producto y varias variantes?** El producto agrupa la prenda y la variante identifica lo que se vende en una talla y color. El stock se controla a ese nivel.

**¿Cómo se reparten el trabajo el DTO, la autenticación y la autorización?** El DTO valida datos como el ID y la cantidad. La autenticación identifica a quien llama. La autorización decide si esa persona puede operar sobre el cliente o pedido.

**¿Qué pasa si dos personas quieren comprar la última unidad?** La transacción bloquea las filas que va a usar. La siguiente compra comprueba el stock disponible después de la primera. La integración tiene un caso que espera una compra aceptada y la otra rechazada.

**¿Qué diferencia hay entre migración y seeder?** La migración versiona la estructura, por ejemplo una tabla o una clave foránea. Un seeder carga datos iniciales o de demostración para poder trabajar con esa estructura.

**¿Qué muestra OpenAPI y qué muestra una prueba?** OpenAPI describe el contrato HTTP. Una prueba ejecuta una solicitud y comprueba que la aplicación devuelve la respuesta esperada para esa entrada y ese estado de datos.

**¿Cómo se sabe que la corrección llegó a producción?** El hash del commit de la corrección debe poder relacionarse con el resultado del pipeline y con la revisión que responde desde Kuberos UCT.
