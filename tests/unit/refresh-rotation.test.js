const assert = require('node:assert/strict');
const test = require('node:test');
const { signRefreshToken } = require('../../infrastructure/security/tokens');
const { crearRouterAuth } = require('../../presentation/routes/auth');

const SECRET = 'test-secret-key-for-refresh-rotation-123456';

function createTransactionManager(state) {
  const transaction = { id: 'refresh-transaction' };
  let queue = Promise.resolve();

  return {
    transaction(callback) {
      const execution = queue.then(async () => {
        const previousActive = state.active;
        const previousCreatedLength = state.created.length;

        try {
          return await callback(transaction);
        } catch (error) {
          state.active = previousActive;
          state.created.length = previousCreatedLength;
          throw error;
        }
      });

      queue = execution.catch(() => {});
      return execution;
    },
  };
}

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    cookiesSet: {},
    cookiesCleared: [],
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    cookie(name, value, options) {
      this.cookiesSet[name] = { value, options };
    },
    clearCookie(name, options) {
      this.cookiesCleared.push({ name, options });
    },
  };
}

function createRefreshEnvironment(options = {}) {
  const initialRefresh = signRefreshToken(9, {
    familyId: 'refresh-family-test',
    secret: SECRET,
  });

  const state = {
    active: true,
    created: [],
    revokedFamilies: [],
  };

  const database = createTransactionManager(state);

  const refreshTokens = {
    findByTokenHash: async () => ({
      userId: options.storedUserId ?? 9,
      familyId: options.storedFamilyId ?? 'refresh-family-test',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    }),

    markRotated: async (
      tokenHash,
      replacementHash,
      revokedAt,
      transaction,
    ) => {
      assert.equal(tokenHash, initialRefresh.tokenHash);
      assert.ok(replacementHash);
      assert.ok(revokedAt instanceof Date);
      assert.ok(transaction);

      if (!state.active) return 0;

      state.active = false;
      return 1;
    },

    create: async (data, transaction) => {
      assert.ok(transaction);

      if (options.failCreate) {
        throw new Error('Fallo simulado al crear el refresh token');
      }

      state.created.push(data);
      return data;
    },

    revokeFamily: async (familyId) => {
      state.revokedFamilies.push(familyId);
    },
    revokeByTokenHash: async () => {},
  };

  const router = crearRouterAuth({
    usuarios: {
      findByPk: async () => ({
        id: 9,
        role: 'customer',
        tokenVersion: 0,
      }),
    },
    refreshTokens,
    database,
    secret: SECRET,
    refreshSecret: SECRET,
  });

  const route = router.stack.find(
    (layer) =>
      layer.route?.path === '/refresh' &&
      layer.route.methods.post,
  );

  assert.ok(route, 'La ruta POST /refresh debe existir');

  return {
    token: initialRefresh.token,
    state,
    handler: route.route.stack.at(-1).handle,
  };
}

async function executeRefresh(handler, token) {
  const response = createResponse();
  let receivedError = null;

  await handler(
    {
      cookies: { refreshToken: token },
      body: {},
      ip: '127.0.0.1',
    },
    response,
    (error) => {
      receivedError = error;
    },
  );

  return { response, receivedError };
}

test('refresh: rota correctamente el token dentro de una transacción', async () => {
  const environment = createRefreshEnvironment();

  const result = await executeRefresh(
    environment.handler,
    environment.token,
  );

  assert.equal(result.receivedError, null);
  assert.equal(result.response.statusCode, 200);
  assert.equal(environment.state.active, false);
  assert.equal(environment.state.created.length, 1);
  assert.equal(
    environment.state.created[0].userId,
    9,
  );
  assert.ok(
    result.response.cookiesSet.refreshToken,
    'Debe establecer la cookie del nuevo refresh token',
  );
});

test('refresh: dos solicitudes simultáneas solo permiten una rotación', async () => {
  const environment = createRefreshEnvironment();

  const results = await Promise.all([
    executeRefresh(environment.handler, environment.token),
    executeRefresh(environment.handler, environment.token),
  ]);

  const successful = results.filter(
    (result) => result.response.statusCode === 200,
  );

  const rejected = results.filter(
    (result) => result.response.statusCode === 401,
  );

  assert.equal(successful.length, 1);
  assert.equal(rejected.length, 1);
  assert.equal(
    rejected[0].response.body.error.code,
    'TOKEN_ALREADY_ROTATED',
  );
  assert.equal(environment.state.created.length, 1);
  assert.equal(environment.state.active, false);
});

test('refresh: revierte la transacción si falla la creación del nuevo token', async () => {
  const environment = createRefreshEnvironment({
    failCreate: true,
  });

  const result = await executeRefresh(
    environment.handler,
    environment.token,
  );

  assert.ok(result.receivedError);
  assert.match(
    result.receivedError.message,
    /Fallo simulado/,
  );
  assert.equal(environment.state.active, true);
  assert.equal(environment.state.created.length, 0);
});


test('refresh: rechaza un userId almacenado que no coincide con el JWT', async () => {
  const environment = createRefreshEnvironment({
    storedUserId: 99,
  });

  const result = await executeRefresh(
    environment.handler,
    environment.token,
  );

  assert.equal(result.receivedError, null);
  assert.equal(result.response.statusCode, 401);
  assert.equal(
    result.response.body.error.code,
    'UNAUTHORIZED',
  );
  assert.deepEqual(
    environment.state.revokedFamilies,
    ['refresh-family-test'],
  );
  assert.equal(environment.state.created.length, 0);
  assert.ok(
    result.response.cookiesCleared.some(
      (cookie) => cookie.name === 'refreshToken',
    ),
  );
});

test('refresh: rechaza un familyId almacenado que no coincide con el JWT', async () => {
  const environment = createRefreshEnvironment({
    storedFamilyId: 'different-family',
  });

  const result = await executeRefresh(
    environment.handler,
    environment.token,
  );

  assert.equal(result.receivedError, null);
  assert.equal(result.response.statusCode, 401);
  assert.equal(
    result.response.body.error.code,
    'UNAUTHORIZED',
  );
  assert.deepEqual(
    environment.state.revokedFamilies,
    ['different-family'],
  );
  assert.equal(environment.state.created.length, 0);
  assert.ok(
    result.response.cookiesCleared.some(
      (cookie) => cookie.name === 'refreshToken',
    ),
  );
});
