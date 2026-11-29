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
| Recorrido y control de acceso | 1:25 | Seguir `POST /pedidos` en el código. Usar `GET /auth/perfil` para explicar qué valida el JWT de acceso y dónde se comprueba el permiso. |
| Demostración HTTP | 2:20 | Con solicitudes preparadas, mostrar salud, una consulta filtrada, un pedido permitido y un rechazo de acceso. Mostrar el restablecimiento y el rechazo de un segundo uso cuando estén verificados. |
| Pruebas y persistencia | 1:00 | Mostrar los resultados del commit evaluado, un caso con su aserción y la evidencia de persistencia después de reiniciar la API. |
| CI/CD y Kuberos UCT | 1:15 | Mostrar la ejecución del pipeline, la revisión publicada y una respuesta de salud desde la URL institucional cuando estén disponibles. |
| Decisiones y límites | 0:40 | Justificar la transacción de inventario e identificar los límites del alcance. |
| **Total** | **10:00** | |

## Recorrido de un pedido, archivo por archivo

La capa HTTP de este recorrido se recuperó en `50eb987`. Antes de ensayar, usa la revisión que se va a mostrar y comprueba que responda.

1. [`app.js`](../app.js) ensambla Express, registra el middleware de autenticación de pedidos e inyecta `PedidoRepositorySQL` en `PedidoService`.
2. [`presentation/middlewares/auth.js`](../presentation/middlewares/auth.js) verifica el JWT Bearer y carga el usuario, el rol y la versión de sus tokens. [`presentation/routes/pedidos.js`](../presentation/routes/pedidos.js) conecta el POST con [`presentation/dtos/PedidoDTO.js`](../presentation/dtos/PedidoDTO.js) y con el controlador. El DTO comprueba la forma de la entrada, por ejemplo los IDs y las cantidades de los detalles.
3. `presentation/controllers/PedidosController.js` comprueba si el usuario puede crear el pedido para ese cliente. Llama al servicio y responde `201` cuando el pedido se guarda.
4. [`application/services/PedidoService.js`](../application/services/PedidoService.js) expone el caso de uso y delega la creación en el repositorio inyectado.
5. [`infrastructure/repositories/PedidoRepositorySQL.js`](../infrastructure/repositories/PedidoRepositorySQL.js) abre una transacción, bloquea las filas de los productos y variantes pertinentes, comprueba disponibilidad, calcula el importe con [`domain/money.js`](../domain/money.js) y guarda pedido, detalles y cambios de inventario. La transacción se revierte si falla una operación.
6. [`domain/entities/Producto.js`](../domain/entities/Producto.js) decide si un producto activo tiene existencias suficientes para la cantidad solicitada. La lectura protegida y la escritura siguen en el repositorio. [`domain/entities/Pedido.js`](../domain/entities/Pedido.js) expresa las transiciones y permite cancelar solo pedidos pendientes.

## Autenticación y recuperación

[`presentation/routes/auth.js`](../presentation/routes/auth.js) define registro, login, perfil, renovación, cierre de sesión y recuperación. [`infrastructure/security/tokens.js`](../infrastructure/security/tokens.js) firma y verifica JWT específicos para acceso, renovación y restablecimiento. Para seguir el flujo, partir desde login y abrir el middleware que protege el perfil.

| Flujo | Qué hace el código revisado | Qué falta confirmar |
| --- | --- | --- |
| Login y perfil | Login devuelve el JWT de acceso. `GET /auth/perfil` usa el Bearer y comprueba que la versión del token coincida con la del usuario. | En `19e9b76` se verificó el perfil con 200 y el rechazo sin credencial con 401. Repetirlo en el entorno final. |
| Renovación y cierre de sesión | `POST /auth/refresh` rota el token de renovación y `POST /auth/logout` revoca el token de renovación recibido. | Validar la cookie desde el navegador. Su ruta actual es `/api/auth` y Express monta los endpoints en `/auth`. Revisar también que la rotación evite emitir dos tokens sucesores ante renovaciones simultáneas. |
| Recuperación | `POST /auth/recuperar` genera un JWT de recuperación. `POST /auth/restablecer` comprueba vigencia y uso previo, cambia la contraseña e incrementa la versión de los tokens del usuario. | Configurar la entrega por correo y desactivar la exposición del token en las respuestas del entorno publicado. Verificar con datos de prueba el rechazo del segundo uso y el consumo del token ante peticiones simultáneas. |

El cierre de sesión revoca la renovación. La invalidación del JWT de acceso por cambio de versión ocurre al restablecer la contraseña. Distinguir estos efectos al explicar qué credenciales se pueden seguir usando después de cada acción.

## Demostraciones y evidencia

Registrar el hash con `git rev-parse HEAD`. Preparar una base de prueba, cuentas con los permisos adecuados y solicitudes con IDs de esa base. Cada prueba de la tabla indica qué debería ocurrir al ejecutarla en la revisión corregida.

| Comprobación | Resultado esperado | Dónde buscar evidencia |
| --- | --- | --- |
| `GET /salud` y Swagger | `200` en salud y carga del contrato desde `/openapi.json`. | [Pruebas de API](../tests/api.test.js) y [contrato OpenAPI](openapi.json). |
| CRUD de categorías | Crear con `201`, leer y actualizar con `200`, eliminar con `204`. | [Integración](../integration/run.cjs) y [colección Postman](pruebas.postman_collection.json). |
| `GET /productos` con categoría, orden y límite | `200`, resultados de la categoría solicitada y metadatos `total`, `pagina`, `limite` y `totalPaginas`. | Caso de filtro, orden y paginación en [integración](../integration/run.cjs). |
| `POST /pedidos` con un cliente autorizado y stock | `201` y descuento de la cantidad en la variante. Si falta stock, la operación se rechaza y se revierte la transacción. | Casos de stock, última unidad y reversión en [integración](../integration/run.cjs). |
| Ruta protegida sin credencial o con un rol insuficiente | `401` sin identidad válida y `403` cuando el usuario autenticado carece de permiso. | Caso `Protección401/403` en [integración](../integration/run.cjs). |
| JWT de acceso en `GET /auth/perfil` | `200` con el perfil del usuario autenticado y `401` sin credencial. | [Evidencia HTTP](evidencias-pruebas.md#regresión-del-catálogo-después-de-integrar-jwt) y [pruebas unitarias de autenticación](../tests/unit/auth-unit.test.js) para la expiración y la versión del token. |
| Persistencia tras reiniciar la API | La categoría temporal creada antes del reinicio se puede leer después. Eliminarla al finalizar. | [Colección Postman](pruebas.postman_collection.json) y [registro de evidencias](evidencias-pruebas.md). |

`npm test` ejecuta el conjunto local y `npm run test:integration` ejecuta las comprobaciones de MySQL y HTTP. La integración escribe `reports/integration.json`. Consulta [el registro de evidencias](evidencias-pruebas.md) para ver qué se ejecutó, sobre qué revisión y con qué resultado. Usa los resultados del commit evaluado al explicar los casos de la tabla. Mantén en privado los tokens, contraseñas y valores del entorno.

### Pendientes para la Entrega III

- Repetir los flujos de las Entregas I y II sobre la revisión que el equipo integre para la entrega. El [registro de retroalimentación](retroalimentacion.md) vincula los cambios con sus comprobaciones.
- Repetir las pruebas HTTP del ciclo de sesión y recuperación cuando estén resueltas la ruta de la cookie, la entrega por correo y las operaciones concurrentes. Mostrar el rechazo del segundo uso si se confirma en esa revisión.
- Reunir resultados de pruebas unitarias, de integración y de extremo a extremo, incluidos los casos nuevos de seguridad. Guardar la salida del pipeline y el resultado de un control fallido que bloquee la promoción.
- Confirmar con integración y despliegue los contenedores, la URL de Kuberos UCT, el commit desplegado y la evidencia de salud. Llevar anotados el procedimiento de migración y la forma de volver a una revisión compatible.
- Confirmar para cada integrante el usuario, los commits y los enlaces a su rama y pull request. Ensayar la exposición completa con el mismo entorno de demostración.

## Preguntas para ensayar

**¿Por qué hay un producto y varias variantes?** El producto agrupa la prenda y la variante identifica lo que se vende en una talla y color. El stock se controla a ese nivel.

**¿Cómo se reparten el trabajo el DTO, la autenticación y la autorización?** El DTO valida datos como el ID y la cantidad. La autenticación identifica a quien llama. La autorización decide si esa persona puede operar sobre el cliente o pedido.

**¿Por qué hay varios JWT?** El token de acceso acompaña a las peticiones protegidas. El de renovación permite emitir una nueva sesión. El de restablecimiento autoriza el cambio de contraseña. El código verifica el propósito de cada uno antes de aceptar su uso.

**¿Qué pasa si dos personas quieren comprar la última unidad?** La transacción bloquea las filas que va a usar. La siguiente compra comprueba el stock disponible después de la primera. La integración tiene un caso que espera una compra aceptada y la otra rechazada.

**¿Qué diferencia hay entre migración y seeder?** La migración versiona la estructura, por ejemplo una tabla o una clave foránea. Un seeder carga datos iniciales o de demostración para poder trabajar con esa estructura.

**¿Qué muestra OpenAPI y qué muestra una prueba?** OpenAPI describe el contrato HTTP. Una prueba ejecuta una solicitud y comprueba que la aplicación devuelve la respuesta esperada para esa entrada y ese estado de datos.

**¿Cómo se sabe que la corrección llegó a producción?** El hash del commit de la corrección debe poder relacionarse con el resultado del pipeline y con la revisión que responde desde Kuberos UCT.
