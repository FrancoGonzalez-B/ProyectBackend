const assert = require('node:assert/strict');
const test = require('node:test');
const express = require('express');
const {
  hashPassword,
  verifyPassword,
} = require('../infrastructure/security/credentials');
const {
  signToken,
  verifyToken,
  validarConfiguracionAuth,
  hashToken,
} = require('../infrastructure/security/tokens');
const {
  crearAutenticacion,
  soloAdmin,
  exigirPropietario,
} = require('../presentation/middlewares/auth');
const { crearRouterAuth } = require('../presentation/routes/auth');
const SECRET = 'unit-test-secret-with-more-than-thirty-two-bytes';

function createTransactionManager() {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  return {
    transaction: (callback) => callback(transaction),
    current: transaction,
  };
}

test('password hashing uses random salt and verifies without storing plaintext', async () => {
  const first = await hashPassword('Password-12345');
  const second = await hashPassword('Password-12345');
  assert.notEqual(first, second);
  assert.equal(first.includes('Password-12345'), false);
  assert.equal(await verifyPassword('Password-12345', first), true);
  assert.equal(await verifyPassword('wrong-password', first), false);
  assert.equal(await verifyPassword('anything', null), false);
});

test('tokens reject tampering, expiration and weak secrets', () => {
  const token = signToken(8, { secret: SECRET, now: 1000000, ttl: 60 });
  assert.equal(verifyToken(token, { secret: SECRET, now: 1010000 }).sub, 8);
  assert.equal(verifyToken(token, { secret: SECRET, now: 1060000 }), null);
  assert.equal(
    verifyToken(token + 'a', { secret: SECRET, now: 1010000 }),
    null,
  );
  assert.equal(
    verifyToken(token, {
      secret: 'another-long-secret-over-thirty-two-bytes',
      now: 1010000,
    }),
    null,
  );
  assert.throws(() => validarConfiguracionAuth('weak'));
});

test('auth checks current account, roles and ownership', async () => {
  const users = {
    findByPk: async (id) => (id === 4 ? { id, role: 'customer' } : null),
  };
  const middleware = crearAutenticacion({ usuarios: users, secret: SECRET });
  const res = {
    status(n) {
      this.statusCode = n;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
  const req = {
    headers: { authorization: 'Bearer ' + signToken(4, { secret: SECRET }) },
    params: { id: '4' },
  };
  let calls = 0;
  await middleware(req, res, () => calls++);
  assert.equal(calls, 1);
  exigirPropietario('id')(req, res, () => calls++);
  assert.equal(calls, 2);
  req.params.id = '5';
  exigirPropietario('id')(req, res, () => calls++);
  assert.equal(res.statusCode, 403);
  soloAdmin(req, res, () => calls++);
  assert.equal(res.statusCode, 403);
  await middleware({ headers: {} }, res, () => calls++);
  assert.equal(res.statusCode, 401);
  await middleware(
    {
      headers: { authorization: 'Bearer ' + signToken(10, { secret: SECRET }) },
    },
    res,
    () => calls++,
  );
  assert.equal(res.statusCode, 401);
});

test('registration cannot escalate role and login never returns hashes', async () => {
  const stored = [];
  const users = {
    create: async (data) => {
      const user = { id: 1, ...data };
      stored.push(user);
      return user;
    },
    findOne: async ({ where }) =>
      stored.find((user) => user.email === where.email),
  };
  const app = express();
  app.use(express.json());
  app.use('/auth', crearRouterAuth({ usuarios: users, secret: SECRET }));
  const server = app.listen(0);
  try {
    const base = `http://127.0.0.1:${server.address().port}/auth`;
    const post = (route, data) =>
      fetch(base + route, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(data),
      });
    const registration = await post('/registro', {
      nombre: 'Cliente Prueba',
      email: 'client@example.test',
      telefono: '+56912345678',
      direccion: 'Calle de prueba 123',
      password: 'Password-12345',
      role: 'admin',
    });
    assert.equal(registration.status, 201);
    const json = await registration.json();
    assert.equal(json.usuario.role, 'customer');
    assert.equal(json.usuario.passwordHash, undefined);
    assert.equal(stored[0].role, 'customer');
    assert.notEqual(stored[0].passwordHash, 'Password-12345');
    const login = await post('/login', {
      email: 'client@example.test',
      password: 'Password-12345',
    });
    assert.equal(login.status, 200);
    assert.ok((await login.json()).token);
    const absent = await post('/login', {
      email: 'absent@example.test',
      password: 'Password-12345',
    });
    const bad = await post('/login', {
      email: 'client@example.test',
      password: 'bad',
    });
    assert.equal(absent.status, 401);
    assert.deepEqual(await absent.json(), await bad.json());
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('password recovery sends a one-time link and gives both emails the same HTTP response', async () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    EXPOSE_RESET_TOKEN: process.env.EXPOSE_RESET_TOKEN,
  };
  process.env.NODE_ENV = 'test';
  process.env.EXPOSE_RESET_TOKEN = 'false';

  const user = { id: 21, email: 'known@example.test' };
  const records = [];
  const deliveries = [];
  const database = createTransactionManager();
  const router = crearRouterAuth({
    usuarios: {
      findOne: async ({ where }) =>
        where.email === user.email ? user : null,
    },
    resetTokens: {
      update: async () => [1],
      create: async (record, options) => {
        assert.equal(options.transaction, database.current);
        records.push(record);
      },
    },
    database,
    secret: SECRET,
    resetSecret: SECRET,
    resetMailer: {
      sendPasswordResetEmail: async (message) => deliveries.push(message),
    },
  });
  const app = express();
  app.use(express.json());
  app.use('/auth', router);
  const server = app.listen(0);

  try {
    const base = `http://127.0.0.1:${server.address().port}/auth/recuperar`;
    const request = (email) =>
      fetch(base, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
    const [known, missing] = await Promise.all([
      request(user.email),
      request('missing@example.test'),
    ]);
    assert.equal(known.status, 200);
    assert.equal(missing.status, 200);
    const knownBody = await known.json();
    const missingBody = await missing.json();
    assert.deepEqual(knownBody, missingBody);
    assert.equal(knownBody.resetToken, undefined);
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0].to, user.email);
    assert.equal(records.length, 1);
    assert.equal(records[0].tokenHash, hashToken(deliveries[0].token));
    assert.equal(Object.values(records[0]).includes(deliveries[0].token), false);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (originalEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv.NODE_ENV;
    if (originalEnv.EXPOSE_RESET_TOKEN === undefined) {
      delete process.env.EXPOSE_RESET_TOKEN;
    } else {
      process.env.EXPOSE_RESET_TOKEN = originalEnv.EXPOSE_RESET_TOKEN;
    }
  }
});

test('production never exposes a reset token even when the opt-in flag is true', async () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    EXPOSE_RESET_TOKEN: process.env.EXPOSE_RESET_TOKEN,
  };
  process.env.NODE_ENV = 'production';
  process.env.EXPOSE_RESET_TOKEN = 'true';
  const database = createTransactionManager();
  let deliveredToken;
  const app = express();
  app.use(express.json());
  app.use(
    '/auth',
    crearRouterAuth({
      usuarios: { findOne: async () => ({ id: 22, email: 'user@example.test' }) },
      resetTokens: {
        update: async () => [1],
        create: async () => {},
      },
      database,
      secret: SECRET,
      resetSecret: SECRET,
      resetMailer: {
        sendPasswordResetEmail: async ({ token }) => {
          deliveredToken = token;
        },
      },
    }),
  );
  const server = app.listen(0);

  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/auth/recuperar`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'user@example.test' }),
      },
    );
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.resetToken, undefined);
    assert.equal(typeof deliveredToken, 'string');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (originalEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv.NODE_ENV;
    if (originalEnv.EXPOSE_RESET_TOKEN === undefined) {
      delete process.env.EXPOSE_RESET_TOKEN;
    } else {
      process.env.EXPOSE_RESET_TOKEN = originalEnv.EXPOSE_RESET_TOKEN;
    }
  }
});

test('password recovery delivery errors never log the token, password, or email', async () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    EXPOSE_RESET_TOKEN: process.env.EXPOSE_RESET_TOKEN,
  };
  const originalConsoleError = console.error;
  const logEntries = [];
  const database = createTransactionManager();
  const tokenSentToMailer = 'secret-reset-token';
  const password = 'secret-new-password';
  process.env.NODE_ENV = 'test';
  process.env.EXPOSE_RESET_TOKEN = 'false';
  console.error = (...values) => logEntries.push(JSON.stringify(values));

  const app = express();
  app.use(express.json());
  app.use(
    '/auth',
    crearRouterAuth({
      usuarios: { findOne: async () => ({ id: 23, email: 'private@example.test' }) },
      resetTokens: {
        update: async () => [1],
        create: async () => {},
      },
      database,
      secret: SECRET,
      resetSecret: SECRET,
      resetMailer: {
        sendPasswordResetEmail: async () => {
          throw Object.assign(
            new Error(`${tokenSentToMailer} ${password} private@example.test`),
            { code: 'EAUTH' },
          );
        },
      },
    }),
  );
  const server = app.listen(0);

  try {
    const response = await fetch(
      `http://127.0.0.1:${server.address().port}/auth/recuperar`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: 'private@example.test' }),
      },
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).resetToken, undefined);
    const logs = JSON.stringify(logEntries);
    assert.match(logs, /EAUTH/);
    assert.equal(logs.includes(tokenSentToMailer), false);
    assert.equal(logs.includes(password), false);
    assert.equal(logs.includes('private@example.test'), false);
  } finally {
    console.error = originalConsoleError;
    await new Promise((resolve) => server.close(resolve));
    if (originalEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv.NODE_ENV;
    if (originalEnv.EXPOSE_RESET_TOKEN === undefined) {
      delete process.env.EXPOSE_RESET_TOKEN;
    } else {
      process.env.EXPOSE_RESET_TOKEN = originalEnv.EXPOSE_RESET_TOKEN;
    }
  }
});

test('database failures keep password recovery responses generic without logging request data', async () => {
  const originalEnv = {
    NODE_ENV: process.env.NODE_ENV,
    EXPOSE_RESET_TOKEN: process.env.EXPOSE_RESET_TOKEN,
  };
  const originalConsoleError = console.error;
  const logEntries = [];
  process.env.NODE_ENV = 'test';
  process.env.EXPOSE_RESET_TOKEN = 'false';
  console.error = (...values) => logEntries.push(JSON.stringify(values));

  const router = crearRouterAuth({
    usuarios: {
      findOne: async ({ where }) =>
        where.email === 'private@example.test'
          ? { id: 24, email: 'private@example.test' }
          : null,
    },
    resetTokens: {},
    database: {
      transaction: async () => {
        throw Object.assign(
          new Error('private@example.test secret-token secret-password'),
          { code: 'ER_BAD_DB_ERROR' },
        );
      },
    },
    secret: SECRET,
    resetSecret: SECRET,
  });
  const handler = router.stack.find(
    (layer) => layer.route?.path === '/recuperar' && layer.route.methods.post,
  ).route.stack.at(-1).handle;
  const invoke = async (email) => {
    const response = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };
    await handler({ body: { email }, ip: '127.0.0.1' }, response, (error) => {
      if (error) throw error;
    });
    return response;
  };

  try {
    const [existing, missing] = await Promise.all([
      invoke('private@example.test'),
      invoke('missing@example.test'),
    ]);
    assert.equal(existing.statusCode, 200);
    assert.deepEqual(existing.body, missing.body);
    const logs = JSON.stringify(logEntries);
    assert.match(logs, /ER_BAD_DB_ERROR/);
    assert.equal(logs.includes('private@example.test'), false);
    assert.equal(logs.includes('secret-token'), false);
    assert.equal(logs.includes('secret-password'), false);
  } finally {
    console.error = originalConsoleError;
    if (originalEnv.NODE_ENV === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnv.NODE_ENV;
    if (originalEnv.EXPOSE_RESET_TOKEN === undefined) {
      delete process.env.EXPOSE_RESET_TOKEN;
    } else {
      process.env.EXPOSE_RESET_TOKEN = originalEnv.EXPOSE_RESET_TOKEN;
    }
  }
});
