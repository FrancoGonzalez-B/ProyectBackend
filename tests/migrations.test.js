const assert = require('node:assert/strict');
const test = require('node:test');
const Sequelize = require('sequelize');
const db = require('../infrastructure/models');

const migrationPaths = [
  '../database/migrations/20261028000100-create-users',
  '../database/migrations/20261028000200-create-categories',
  '../database/migrations/20261028000300-create-products',
  '../database/migrations/20261028000400-create-product-variants',
  '../database/migrations/20261102000100-add-orders-and-order-fields',
  '../database/migrations/20261103000100-reconcile-data-and-inventory',
  '../database/migrations/20261103000200-register-custom-tables',
  '../database/migrations/20261130000100-create-refresh-tokens',
  '../database/migrations/20261130000200-add-token-version-and-password-reset-tokens',
  '../database/migrations/20261130000300-add-password-reset-user-fk',
];

test('all migrations create every column required by the runtime models', async () => {
  const schema = new Map();

  const queryInterface = {
    sequelize: {
      query: async (statement) => {
        const alter = String(statement).match(
          /ALTER\s+TABLE\s+`?([a-zA-Z0-9_]+)`?\s+([\s\S]*)/i,
        );

        if (alter) {
          const [, table, changes] = alter;

          for (const match of changes.matchAll(
            /\bADD\s+COLUMN\s+`?([a-zA-Z0-9_]+)`?/gi,
          )) {
            schema.get(table)?.add(match[1]);
          }
        }

        return [[], {}];
      },
    },
    createTable: async (table, columns) =>
      schema.set(table, new Set(Object.keys(columns))),
    addColumn: async (table, column) => schema.get(table).add(column),
    changeColumn: async (table, column) => schema.get(table).add(column),
    addConstraint: async () => {},
    describeTable: async (table) =>
      Object.fromEntries([...schema.get(table)].map((key) => [key, {}])),
    showIndex: async () => [],
    addIndex: async () => {},
    removeIndex: async () => {},
    showAllTables: async () => [...schema.keys()],
  };

  for (const migrationPath of migrationPaths) {
    const migration = require(migrationPath);
    await migration.up(queryInterface, Sequelize);
  }

  const models = [
    db.Usuario,
    db.Categoria,
    db.Producto,
    db.Pedido,
    db.DetallePedido,
    db.Variante,
  ];

  for (const model of models) {
    const columns = schema.get(model.tableName);

    assert.ok(columns, `migration did not create ${model.tableName}`);

    for (const attribute of Object.values(model.rawAttributes)) {
      const column = attribute.field || attribute.fieldName;

      assert.ok(
        columns.has(column),
        `${model.tableName}.${column} is missing from migrations`,
      );
    }
  }
});
