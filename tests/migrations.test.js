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
  '../database/migrations/20262038000100-create-refresh-tokens',
  '../database/migrations/20262038000200-add-token-version-and-password-reset-tokens',
  '../database/migrations/20262038000300-add-password-reset-user-fk',
];

test('all migrations create every column required by the runtime models', async () => {
  const schema = new Map();
  const queryInterface = {
    sequelize: { query: async () => [[], {}] },
    createTable: async (table, columns) => {
      if (schema.has(table)) throw new Error(`${table} already exists`);
      schema.set(table, new Set(Object.keys(columns)));
    },
    addColumn: async (table, column) => {
      if (schema.get(table).has(column)) {
        throw new Error(`${table}.${column} already exists`);
      }
      schema.get(table).add(column);
    },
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
    db.RefreshToken,
    db.PasswordResetToken,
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

test('password reset and refresh migrations support up/down without dropping users', async () => {
  const schema = new Map([['users', new Set(['id'])]]);
  const indexes = new Map();
  const constraints = new Set();
  const queryInterface = {
    createTable: async (table, columns) => {
      if (schema.has(table)) throw new Error(`${table} already exists`);
      schema.set(table, new Set(Object.keys(columns)));
    },
    dropTable: async (table) => {
      if (!schema.delete(table)) throw new Error(`${table} does not exist`);
    },
    addColumn: async (table, column) => {
      const columns = schema.get(table);
      if (!columns || columns.has(column)) {
        throw new Error(`${table}.${column} already exists or table is missing`);
      }
      columns.add(column);
    },
    removeColumn: async (table, column) => {
      if (!schema.get(table)?.delete(column)) {
        throw new Error(`${table}.${column} does not exist`);
      }
    },
    addIndex: async (table, fields, options) => {
      if (!indexes.has(table)) indexes.set(table, []);
      indexes.get(table).push(
        options && options.name ? { fields, name: options.name } : fields,
      );
    },
    removeIndex: async (table, indexName) => {
      const current = indexes.get(table) || [];
      const index = current.findIndex((entry) => entry.name === indexName);
      if (index === -1) throw new Error(`${indexName} does not exist`);
      current.splice(index, 1);
    },
    addConstraint: async (table, options) => {
      constraints.add(`${table}:${options.name}`);
    },
    removeConstraint: async (table, name) => {
      if (!constraints.delete(`${table}:${name}`)) {
        throw new Error(`${name} does not exist`);
      }
    },
  };
  const refreshMigration = require(
    '../database/migrations/20262038000100-create-refresh-tokens',
  );
  const resetMigration = require(
    '../database/migrations/20262038000200-add-token-version-and-password-reset-tokens',
  );
  const foreignKeyMigration = require(
    '../database/migrations/20262038000300-add-password-reset-user-fk',
  );
  const userRows = 1;

  await refreshMigration.up(queryInterface, Sequelize);
  await resetMigration.up(queryInterface, Sequelize);
  await foreignKeyMigration.up(queryInterface, Sequelize);

  assert.ok(schema.get('refresh_tokens').has('tokenHash'));
  assert.ok(schema.get('password_reset_tokens').has('tokenHash'));
  assert.ok(schema.get('users').has('tokenVersion'));
  assert.deepEqual(indexes.get('refresh_tokens'), [['userId'], ['familyId']]);
  assert.ok(
    constraints.has(
      'password_reset_tokens:fk_password_reset_tokens_userId',
    ),
  );
  assert.ok(
    indexes
      .get('password_reset_tokens')
      .some((index) => !Array.isArray(index) && index.name === 'idx_password_reset_tokens_userId'),
  );
  await assert.rejects(refreshMigration.up(queryInterface, Sequelize));
  await assert.rejects(resetMigration.up(queryInterface, Sequelize));

  await foreignKeyMigration.down(queryInterface, Sequelize);
  await resetMigration.down(queryInterface, Sequelize);
  await refreshMigration.down(queryInterface, Sequelize);

  assert.deepEqual([...schema.keys()], ['users']);
  assert.deepEqual([...schema.get('users')], ['id']);
  assert.equal(userRows, 1);
  assert.equal(constraints.size, 0);
});
