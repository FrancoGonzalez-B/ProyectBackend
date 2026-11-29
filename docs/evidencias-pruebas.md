# Evidencia de ejecución

## Validación de los cambios actuales

- `npm test`: 45 pruebas aprobadas, 0 fallidas.
- Las comprobaciones de sintaxis de Node.js, el parseo de OpenAPI y `git diff --check` pasaron.
- `npm run test:integration`: no pudo iniciar porque no hay MySQL/MariaDB escuchando en `127.0.0.1:3306` (`ECONNREFUSED`). El runner falla antes de crear cualquier base `tiendatest_*`.
- `npm start`: tampoco pudo completar el arranque por la misma falta de base local. No quedó ningún proceso activo.
- Las migraciones de recuperación se comprobaron con pruebas unitarias simuladas de `up`/`down`; la ejecución real contra MySQL queda pendiente.
- Se conservaron los nombres de las migraciones de recuperación porque no se pudo confirmar su estado en `SequelizeMeta` de entornos compartidos.

## Recuperación de contraseña en Entrega III

La rama `mejoras-seguridad` incorpora pruebas unitarias y de integración para recuperación.

### Resultado de la revisión anterior (histórico)

Ejecución realizada el 29 de noviembre de 2026 sobre MariaDB 11.4. Estos resultados son anteriores a los cambios actuales y no los validan:

- `npm test`: 37 pruebas aprobadas y 0 fallidas.
- `npm run test:integration`: 27 comprobaciones aprobadas y 0 fallidas.
- Se creó una base temporal `tiendatest_*` y se aplicaron todas las migraciones, incluidos el consumo seguro y la clave foránea.
- Las asociaciones `Producto`/`Variante` permitieron ejecutar los casos de catálogo, stock y pedidos.

### Preparación reproducible

Inicia MySQL/MariaDB localmente y configura en `.env` una cuenta de pruebas con permisos para crear bases temporales:

```bash
cp .env.example .env
npm ci
npm test
npm run test:integration
```

No deben compartirse `.env`, tokens reales, contraseñas ni resultados que contengan secretos. Las pruebas crean una base temporal con prefijo `tiendatest_`.

### Comprobaciones unitarias

- Respuesta genérica ante correos inexistentes.
- Rechazo de contraseñas menores de 12 caracteres.
- Rechazo de tokens alterados.
- Rechazo de tokens reutilizados.
- Cambio de hash y revocación de refresh tokens.
- Incremento de `tokenVersion` e invalidez del access token anterior.

### Comprobaciones de integración con MariaDB

| Comprobación | Validación |
| --- | --- |
| Respuesta genérica | El usuario inexistente recibe el mismo mensaje que el usuario existente. |
| Persistencia del token | Se crea una fila real con hash SHA-256 y fecha de expiración. |
| Contraseña corta | La API rechaza menos de 12 caracteres con HTTP 422. |
| Restablecimiento real | Cambia el hash, consume el registro y incrementa `tokenVersion`. |
| Reutilización | El mismo reset token devuelve HTTP 409 después de consumirse. |
| Invalidación | El access antiguo devuelve 401, la contraseña antigua pierde el login y la nueva obtiene una sesión válida. |

## Recuperación de las Entregas I y II

El 28 de noviembre de 2026 se comprobó el commit `a1e9756` en la rama `fgonzalez-basededatos`. Entorno: Windows, Node.js 24.22.3, npm 10.9.4 y MariaDB 11.4.10. Se usó una instancia local aislada y bases nuevas con prefijo `tiendatest_`.

| Comprobación | Resultado observado |
| --- | --- |
| `npm ci` | Instaló las dependencias del archivo de bloqueo. |
| `npm test` | 25 pruebas aprobadas, 0 fallidas. Incluye producto inactivo, stock insuficiente y stock exactamente igual a la cantidad pedida. |
| `npm run db:create`, `npm run db:migrate`, `npm run db:seed` | Una base nueva, 7 migraciones aplicadas y 2 seeders ejecutados. |
| `npm run auth:create-admin` y arranque de `app.js` | Cuenta de demostración creada. `GET /salud`, `GET /openapi.json` y `GET /api-docs/` respondieron 200. |
| Persistencia después de reiniciar la API | Creación de categoría 201. Se cerró el proceso, se inició otro contra la misma base y se leyó la categoría con 200. La eliminación de limpieza devolvió 204. |
| `npm run db:verify` | Sin inconsistencias en stock, SKU, totales, estados, referencias ni variantes históricas sin asignar en la base de demostración. |
| `npm run test:integration` | 21 de 21 comprobaciones aprobadas. Cubrió CRUD, filtros con orden y paginación, errores JSON, permisos, descuento y reversión de inventario, compras concurrentes, seeders y migración de datos anteriores. |

Para repetir la prueba de persistencia con la [colección Postman](pruebas.postman_collection.json), ejecuta los casos 10 y 11, reinicia solo el proceso de la API, consulta con el caso 12 y borra el dato temporal con el caso 13. El reporte de integración queda en `reports/integration.json`, fuera de Git. La [matriz de retroalimentación](retroalimentacion.md) vincula estos resultados con las observaciones de la pauta.

## Evidencia histórica del 2 de noviembre de 2026

Fecha de ejecución: 2 de noviembre de 2026. Ejecución local en Windows con Node.js 24.19.0, MySQL/MariaDB de XAMPP y una base de pruebas `tiendatest_*`; no se usó la base existente `backendTienda`.

## Resultados

| Comprobación | Resultado obtenido |
| --- | --- |
| `npm ci` | Instalación correcta; 0 vulnerabilidades reportadas. |
| `npm test` | 24 pruebas aprobadas, 0 fallidas. |
| `npm run test:integration` | 21 de 21 comprobaciones aprobadas sobre una base de integración nueva. |
| `npm run db:verify` | Sin problemas de stock, SKU, totales, estados, referencias de variantes ni pedidos históricos sin asignar. |
| Seeder de demostración | Repetible sin duplicar registros ni descontar stock dos veces; reversión y nueva carga verificadas en la integración. |
| `GET /salud` | HTTP 200. |
| `GET /openapi.json` | HTTP 200; contrato OpenAPI 3.0.3. |
| `GET /api-docs/` | HTTP 200; Swagger UI carga sus recursos. |

## Casos HTTP comprobados

| Caso | Resultado esperado | Resultado obtenido |
| --- | --- | --- |
| Consultar categorías | 200 con colección | Aprobado. |
| Listar productos ordenados y paginados | 200 con `items` y metadatos | Aprobado. |
| Filtrar, buscar, ordenar y paginar productos | 200; resultados pertenecen a la categoría consultada | Aprobado. |
| Intentar saltar `PENDIENTE` → `ENVIADO` | 409 de conflicto de estado | Aprobado. |
| Crear producto con DTO inválido | 422 y error JSON uniforme | Aprobado. |
| Consultar producto inexistente | 404 y error JSON uniforme | Aprobado. |
| Persistencia después de reiniciar API | La categoría creada antes del reinicio se puede volver a leer; limpieza con 204 | Aprobado: crear 201, leer tras reinicio 200, eliminar 204. |

La integración registra sus 21 resultados en `reports/integration.json`, archivo local ignorado por Git para evitar publicar datos de ejecución. Se puede reproducir con `npm test`, `npm run test:integration` y `npm run db:verify`; la integración crea una base nueva con prefijo `tiendatest_` y la conserva al finalizar.

## Datos de demostración en la base local aislada

`tiendatest_local` contiene el administrador local y los siguientes ejemplos tras ejecutar migraciones y seeders:

| Entidad | Registros de muestra |
| --- | ---: |
| Categorías | 2 |
| Productos | 2 |
| Variantes | 3 |
| Clientes | 2 |
| Pedidos | 2 |
| Detalles de pedido | 2 |

Los clientes de ejemplo no tienen contraseña y no son cuentas de inicio de sesión. El administrador se creó localmente; sus credenciales permanecen en `.env`, excluido de Git.

## Material asociado

- Casos importables: [pruebas.postman_collection.json](pruebas.postman_collection.json).
- Modelo y recorrido por capas: [modelo-y-arquitectura.md](modelo-y-arquitectura.md).
- Guion y alcance P1–P7 para preparar las diapositivas: [presentacion-y-defensa.md](presentacion-y-defensa.md).

## Requisitos grupales pendientes de verificación

La comprobación del repositorio remoto encontró un pull request abierto, el [PR #1](https://github.com/FrancoGonzalez-B/ProyectBackend/pull/1), de `prueba-proyecto` hacia `main`. El historial de esta rama contiene cinco etiquetas de autor con 2, 4, 1, 8 y 8 commits, respectivamente. No se puede asumir que esas etiquetas correspondan una a una a las personas del grupo. Si fueran autores distintos, tres no alcanzarían los cinco commits exigidos; además, cada integrante debe haber trabajado en una rama distinta de `main` y creado al menos un pull request.

El grupo informó cuatro integrantes y estas responsabilidades:

| Integrante | Responsabilidad |
| --- | --- |
| Benjamin Aedo | Coordinación y seguimiento; documentación e integración |
| Franco Gonzales | Dominio y datos |
| Lucas Martinez | API y lógica de negocio |
| Francisco Martinez | Calidad y pruebas |

Faltan los enlaces de rama y pull request de cada persona y confirmar qué etiquetas de autor corresponden a cada integrante (en particular, si `Franco` y `FrancoGonzalez-B` son la misma persona). La exposición sorteada, las preguntas y el ensayo de diez minutos sólo puede validarlos el grupo.
