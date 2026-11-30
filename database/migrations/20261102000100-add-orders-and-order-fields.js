'use strict';

module.exports = {
  async up(queryInterface, Sequelize) {
    const sql = queryInterface.sequelize;

    await sql.query(`
      ALTER TABLE users
      ADD COLUMN telefono VARCHAR(30) NULL,
      ADD COLUMN direccion VARCHAR(500) NULL
    `);

    await sql.query(`
      ALTER TABLE products
      ADD COLUMN stock INT NOT NULL DEFAULT 0,
      ADD COLUMN sku VARCHAR(80) NULL
    `);

    await sql.query(
      "UPDATE products SET sku = CONCAT('SKU-', id) WHERE sku IS NULL",
    );

    await sql.query(`
      UPDATE products
      SET stock = (
        SELECT COALESCE(SUM(product_variants.stock), 0)
        FROM product_variants
        WHERE product_variants.productId = products.id
      )
    `);

    await sql.query(`
      ALTER TABLE products
      MODIFY COLUMN sku VARCHAR(80) NOT NULL,
      ADD CONSTRAINT products_sku_unique UNIQUE (sku)
    `);

    await queryInterface.createTable('pedidos', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      cliente_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'users', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      direccion_envio: { type: Sequelize.STRING(500), allowNull: false },
      estado: {
        type: Sequelize.ENUM(
          'PENDIENTE',
          'CONFIRMADO',
          'ENVIADO',
          'ENTREGADO',
          'CANCELADO',
        ),
        allowNull: false,
        defaultValue: 'PENDIENTE',
      },
      fecha: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.literal('CURRENT_TIMESTAMP'),
      },
      total: {
        type: Sequelize.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0,
      },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.createTable('detalles_pedido', {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      pedido_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'pedidos', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'CASCADE',
      },
      producto_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: 'products', key: 'id' },
        onUpdate: 'CASCADE',
        onDelete: 'RESTRICT',
      },
      cantidad: { type: Sequelize.INTEGER, allowNull: false },
      precio_unitario: { type: Sequelize.DECIMAL(10, 2), allowNull: false },
      createdAt: { type: Sequelize.DATE, allowNull: false },
      updatedAt: { type: Sequelize.DATE, allowNull: false },
    });

    await queryInterface.addConstraint('detalles_pedido', {
      fields: ['pedido_id', 'producto_id'],
      type: 'unique',
      name: 'detalles_pedido_pedido_producto_unique',
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable('detalles_pedido');
    await queryInterface.dropTable('pedidos');
    await queryInterface.removeConstraint('products', 'products_sku_unique');
    await queryInterface.removeColumn('products', 'sku');
    await queryInterface.removeColumn('products', 'stock');
    await queryInterface.removeColumn('users', 'direccion');
    await queryInterface.removeColumn('users', 'telefono');
  },
};
