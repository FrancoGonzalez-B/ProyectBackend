'use strict';

module.exports = {
  async up(q, S) {
    const sql = (text, options) => q.sequelize.query(text, options);
    const normalize = (value) => String(value).replace(/\s/g, '').toUpperCase();
    const expectedStatus = normalize(
      "ENUM('PENDIENTE','CONFIRMADO','ENVIADO','ENTREGADO','CANCELADO')"
    );

    for (const suffix of ['insert', 'update', 'delete']) {
      await sql(
        `DROP TRIGGER IF EXISTS product_variants_after_${suffix}_sync_stock`
      );
    }

    const users = await q.describeTable('users');
    const products = await q.describeTable('products');
    const orders = await q.describeTable('pedidos');

    if (
      normalize(users.passwordHash.type) !== 'VARCHAR(255)' ||
      users.passwordHash.allowNull !== true
    ) {
      await sql(
        'ALTER TABLE users MODIFY COLUMN passwordHash VARCHAR(255) NULL'
      );
    }

    if (
      normalize(products.description.type) !== 'TEXT' ||
      products.description.allowNull !== true
    ) {
      await sql(
        'ALTER TABLE products MODIFY COLUMN description TEXT NULL'
      );
    }

    const orderChanges = [];

    if (
      normalize(orders.total.type) !== 'DECIMAL(14,2)' ||
      orders.total.allowNull !== false ||
      Number(orders.total.defaultValue) !== 0
    ) {
      orderChanges.push(
        'MODIFY COLUMN total DECIMAL(14,2) NOT NULL DEFAULT 0'
      );
    }

    const statusNeedsConversion =
      normalize(orders.estado.type) !== expectedStatus;

    if (statusNeedsConversion) {
      const [unknown] = await sql(
        "SELECT id FROM pedidos WHERE UPPER(estado) NOT IN ('PENDIENTE','PAGADO','CONFIRMADO','ENVIADO','ENTREGADO','CANCELADO')"
      );

      if (unknown.length) {
        throw new Error(
          'Hay estados desconocidos; corregir antes de migrar'
        );
      }

      orderChanges.push(
        "MODIFY COLUMN estado VARCHAR(20) NOT NULL DEFAULT 'PENDIENTE'"
      );
    }

    if (orderChanges.length) {
      await sql(`ALTER TABLE pedidos ${orderChanges.join(', ')}`);
    }

    if (statusNeedsConversion) {
      await sql(
        "UPDATE pedidos SET estado=CASE WHEN UPPER(estado)='PAGADO' THEN 'CONFIRMADO' ELSE UPPER(estado) END"
      );

      await sql(
        "ALTER TABLE pedidos MODIFY COLUMN estado ENUM('PENDIENTE','CONFIRMADO','ENVIADO','ENTREGADO','CANCELADO') NOT NULL DEFAULT 'PENDIENTE'"
      );
    }

    const columns = await q.describeTable('detalles_pedido');

    if (!columns.variante_id) {
      await q.addColumn('detalles_pedido', 'variante_id', {
        type: S.INTEGER,
        allowNull: true,
        references: {
          model: 'product_variants',
          key: 'id'
        },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT'
      });
    }

    const indexes = await q.showIndex('detalles_pedido');
    const detailChanges = [];

    if (
      !indexes.some(
        (index) => index.name === 'detalles_pedido_pedido_variante_unique'
      )
    ) {
      detailChanges.push(
        'ADD UNIQUE INDEX detalles_pedido_pedido_variante_unique (pedido_id, variante_id)'
      );
    }

    if (
      indexes.some(
        (index) => index.name === 'detalles_pedido_pedido_producto_unique'
      )
    ) {
      detailChanges.push(
        'DROP INDEX detalles_pedido_pedido_producto_unique'
      );
    }

    const [detailConstraints] = await sql(
      "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='detalles_pedido'"
    );

    const existingDetailConstraints = new Set(
      detailConstraints.map((row) => row.CONSTRAINT_NAME)
    );

    if (!existingDetailConstraints.has('detail_quantity_positive')) {
      detailChanges.push(
        'ADD CONSTRAINT detail_quantity_positive CHECK (cantidad>0)'
      );
    }

    if (!existingDetailConstraints.has('detail_price_nonnegative')) {
      detailChanges.push(
        'ADD CONSTRAINT detail_price_nonnegative CHECK (precio_unitario>=0)'
      );
    }

    await sql(
      `INSERT INTO product_variants (sku,size,color,stock,productId,createdAt,updatedAt)
       SELECT CONCAT('MIG-',UUID_SHORT()),'UNICA','ESTANDAR',p.stock,p.id,NOW(),NOW()
       FROM products p
       WHERE NOT EXISTS (
         SELECT 1 FROM product_variants v WHERE v.productId=p.id
       )`
    );

    await sql(
      `UPDATE detalles_pedido d
       JOIN (
         SELECT productId,MIN(id) AS variantId
         FROM product_variants
         GROUP BY productId
         HAVING COUNT(*)=1
       ) v ON v.productId=d.producto_id
       SET d.variante_id=v.variantId
       WHERE d.variante_id IS NULL`
    );

    await sql(
      'UPDATE pedidos p SET total=(SELECT COALESCE(SUM(d.cantidad*d.precio_unitario),0) FROM detalles_pedido d WHERE d.pedido_id=p.id)'
    );

    await sql(
      'UPDATE products p SET stock=(SELECT COALESCE(SUM(v.stock),0) FROM product_variants v WHERE v.productId=p.id)'
    );

    if (detailChanges.length) {
      await sql(
        `ALTER TABLE detalles_pedido ${detailChanges.join(', ')}`
      );
    }

    const [productConstraints] = await sql(
      "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='products'"
    );

    const existingProductConstraints = new Set(
      productConstraints.map((row) => row.CONSTRAINT_NAME)
    );

    const productChanges = [];

    if (!existingProductConstraints.has('product_stock_nonnegative')) {
      productChanges.push(
        'ADD CONSTRAINT product_stock_nonnegative CHECK (stock>=0)'
      );
    }

    if (productChanges.length) {
      await sql(`ALTER TABLE products ${productChanges.join(', ')}`);
    }

    const [variantConstraints] = await sql(
      "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='product_variants'"
    );

    if (
      !variantConstraints.some(
        (row) => row.CONSTRAINT_NAME === 'variant_stock_nonnegative'
      )
    ) {
      await sql(
        'ALTER TABLE product_variants ADD CONSTRAINT variant_stock_nonnegative CHECK (stock>=0)'
      );
    }

    const [orderConstraints] = await sql(
      "SELECT CONSTRAINT_NAME FROM information_schema.TABLE_CONSTRAINTS WHERE CONSTRAINT_SCHEMA=DATABASE() AND TABLE_NAME='pedidos'"
    );

    if (
      !orderConstraints.some(
        (row) => row.CONSTRAINT_NAME === 'order_total_nonnegative'
      )
    ) {
      await sql(
        'ALTER TABLE pedidos ADD CONSTRAINT order_total_nonnegative CHECK (total>=0)'
      );
    }

    if (!(await q.showAllTables()).includes('catalog_seed_records')) {
      await q.createTable('catalog_seed_records', {
        seed: {
          type: S.STRING(100),
          primaryKey: true,
          allowNull: false
        },
        tableName: {
          type: S.STRING(60),
          primaryKey: true,
          allowNull: false
        },
        rowId: {
          type: S.INTEGER,
          primaryKey: true,
          allowNull: false
        }
      });
    }

    await sql(
      `CREATE TRIGGER product_variants_after_insert_sync_stock
       AFTER INSERT ON product_variants FOR EACH ROW
       UPDATE products SET stock=stock+NEW.stock WHERE id=NEW.productId`
    );

    await sql(
      `CREATE TRIGGER product_variants_after_update_sync_stock
       AFTER UPDATE ON product_variants FOR EACH ROW
       BEGIN
         IF OLD.productId=NEW.productId THEN
           UPDATE products SET stock=stock+NEW.stock-OLD.stock WHERE id=NEW.productId;
         ELSE
           UPDATE products SET stock=stock-OLD.stock WHERE id=OLD.productId;
           UPDATE products SET stock=stock+NEW.stock WHERE id=NEW.productId;
         END IF;
       END`
    );

    await sql(
      `CREATE TRIGGER product_variants_after_delete_sync_stock
       AFTER DELETE ON product_variants FOR EACH ROW
       UPDATE products SET stock=stock-OLD.stock WHERE id=OLD.productId`
    );
  },

  async down() {
    throw new Error(
      'La conversión de datos históricos se revierte con otra migración; no eliminar variantes o estados de pedidos'
    );
  }
};
