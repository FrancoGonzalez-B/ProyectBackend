# Modelo de dominio y arquitectura

## Diagrama de clases del dominio

```mermaid
classDiagram
    class Cliente {
        +id
        +nombre
        +email
        +telefono
        +direccion
    }
    class Categoria {
        +id
        +nombre
        +descripcion
        +activa
        +fechaCreacion
    }
    class Producto {
        +id
        +nombre
        +sku
        +precio
        +stock
        +estado
    }
    class Variante {
        +id
        +productoId
        +sku
        +talla
        +color
        +precio
        +stock
    }
    class Pedido {
        +id
        +clienteId
        +direccionEnvio
        +estado
        +fecha
        +total
        +avanzarEstado()
        +cancelar()
    }
    class DetallePedido {
        +id
        +pedidoId
        +productoId
        +varianteId
        +cantidad
        +precioUnitario
        +subtotal
    }
    Categoria "1" --> "0..*" Producto : clasifica
    Producto "1" --> "0..*" Variante : ofrece
    Cliente "1" --> "0..*" Pedido : realiza
    Pedido "1" --> "1..*" DetallePedido : contiene
    Variante "0..1" --> "0..*" DetallePedido : identifica
    Producto "1" --> "0..*" DetallePedido : referencia
```

`Cliente` corresponde al usuario con rol `customer`; las cuentas administrativas son usuarios con rol `admin`. `Producto.stock` es un total derivado de las variantes; la existencia por talla/color se conserva en `Variante.stock`.

Crear un producto genera una variante estándar. Un producto puede quedar sin variantes si se elimina la última y ningún pedido la referencia. Al crear pedidos nuevos, cada detalle queda asociado a una variante. Un detalle histórico puede conservar `variante_id` nulo cuando no fue posible identificar su talla o color.

## Diagrama de datos persistentes

```mermaid
erDiagram
    categories ||--o{ products : clasifica
    products ||--o{ product_variants : ofrece
    users ||--o{ pedidos : realiza
    pedidos ||--o{ detalles_pedido : contiene
    products ||--o{ detalles_pedido : referencia
    product_variants |o--o{ detalles_pedido : identifica

    categories {
        int id PK
        string name
        string slug UK
        string description
        boolean isActive
    }
    products {
        int id PK
        string name
        string slug UK
        decimal price
        int stock
        string sku UK
        int categoryId FK
    }
    product_variants {
        int id PK
        string sku UK
        string size
        string color
        decimal price
        int stock
        int productId FK
    }
    users {
        int id PK
        string firstName
        string lastName
        string email UK
        string role
        string telefono
        string direccion
    }
    pedidos {
        int id PK
        int cliente_id FK
        string direccion_envio
        string estado
        datetime fecha
        decimal total
    }
    detalles_pedido {
        int id PK
        int pedido_id FK
        int producto_id FK
        int variante_id FK
        int cantidad
        decimal precio_unitario
    }
```

Las claves foráneas, restricciones e índices se crean mediante las migraciones versionadas de `database/migrations/`. Los nombres físicos de columnas coinciden con `field` en los modelos Sequelize. El diagrama ER expresa las restricciones de la base. La exigencia de al menos un detalle al crear un pedido se valida en el flujo de la API.

## Diagrama de capas y recorrido de una solicitud

El commit `50eb987` recuperó desde `9795d71` la capa HTTP que usa este recorrido. El cierre de la incidencia está en [el registro de retroalimentación](retroalimentacion.md).

```mermaid
flowchart LR
    Cliente["Cliente HTTP"] --> App["app.js: montaje y autenticación"]
    App --> Ruta["Router de pedidos y DTO"]
    Ruta --> Controlador["Controlador: autorización y respuesta"]
    Controlador --> Servicio["PedidoService"]
    Servicio --> Repositorio["PedidoRepositorySQL inyectado"]
    Servicio -.-> Contrato["PedidoRepository: métodos esperados"]
    Repositorio --> Disponibilidad["Producto: regla de disponibilidad"]
    Repositorio --> Modelo["Modelos Sequelize"]
    Modelo --> MySQL[("MySQL / MariaDB")]
```

### Recorrido de `POST /pedidos`

1. `app.js` monta el router e inyecta `PedidoRepositorySQL` al construir `PedidoService`. El middleware de autenticación valida el token antes de llegar al router.
2. `presentation/routes/pedidos.js` aplica `validarPedidoCrear`, de `presentation/dtos/PedidoDTO.js`, para revisar el cuerpo de la solicitud.
3. `presentation/controllers/PedidosController.js` verifica que la identidad coincida con el cliente del pedido o tenga rol de administrador. Delega la creación y devuelve `201` con el pedido si se guarda.
4. `application/services/PedidoService.js` delega al repositorio que recibió en el constructor. `domain/repositories/PedidoRepository.js` documenta operaciones como crear, listar y obtener. En ejecución, el servicio llama directamente a la implementación inyectada.
5. `infrastructure/repositories/PedidoRepositorySQL.js` abre una transacción, bloquea las filas que necesita para leer el inventario y llama a `Producto.validarDisponibilidadDeVariante` con el estado del producto, el stock de la variante y la cantidad solicitada. El repositorio calcula el total, guarda el pedido y sus detalles y descuenta el inventario. Si se produce una excepción, la transacción se revierte.

## Qué ocurre al iniciar sesión

1. [El router de autenticación](../presentation/routes/auth.js) valida el inicio de sesión y consulta al usuario. [El código de credenciales](../infrastructure/security/credentials.js) comprueba la contraseña con el hash guardado.
2. [El módulo de tokens](../infrastructure/security/tokens.js) firma el JWT de acceso y el de renovación. [El repositorio de renovación](../infrastructure/repositories/RefreshTokenRepositorySQL.js) guarda el hash del token de renovación y sus datos de sesión. El router prepara la respuesta HTTP y la cookie.
3. En una solicitud protegida, [el middleware de autenticación](../presentation/middlewares/auth.js) valida el JWT Bearer y compara su versión con la de la cuenta en la base. El rol y, donde corresponde, la propiedad del recurso determinan si la operación queda permitida.

La versión actual guarda las sesiones de renovación en `refresh_tokens` y registra los tokens de restablecimiento en `password_reset_tokens`. Consulta el [guion de defensa](presentacion-y-defensa.md#autenticación-y-recuperación) para ver qué partes del flujo están listas para demostrar y qué falta por verificar antes de publicar.
