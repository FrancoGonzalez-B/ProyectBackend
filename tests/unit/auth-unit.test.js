const assert = require('node:assert/strict');
const test = require('node:test');
const {
  signToken,
  verifyToken,
  signRefreshToken,
  signPasswordResetToken,
  verifyPasswordResetToken,
} = require('../../infrastructure/security/tokens');
const {
  crearAutenticacion,
  autorizarRoles,
  soloAdmin,
  exigirPropietario,
} = require('../../presentation/middlewares/auth');
const { crearRouterAuth } = require('../../presentation/routes/auth');

const SECRET = 'test-secret-key-for-unit-tests-123456';

function crearResMock() {
  return {
    statusCode: 200,
    body: null,
    headers: {},
    cookiesSet: {},
    cookiesCleared: [],
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
    send(payload) {
      this.body = payload ?? null;
      return this;
    },
    set(name, val) {
      this.headers[name] = val;
    },
    cookie(name, val, opts) {
      this.cookiesSet[name] = { val, opts };
    },
    clearCookie(name, opts) {
      this.cookiesCleared.push({ name, opts });
    },
  };
}

test('unit: rechaza access JWT manipulado, expirado o de otro proposito', () => {
  const validToken = signToken(7, { role: 'customer', secret: SECRET, ttl: 900 });
  assert.ok(verifyToken(validToken, { secret: SECRET }));

  const tampered = `${validToken.slice(0, -4)}xxxx`;
  assert.equal(verifyToken(tampered, { secret: SECRET }), null);

  const nowMs = Date.now();
  const expired = signToken(7, {
    role: 'customer',
    secret: SECRET,
    ttl: 60,
    now: nowMs - 120000,
  });
  assert.equal(verifyToken(expired, { secret: SECRET, now: nowMs }), null);

  const resetToken = signPasswordResetToken(7, { secret: SECRET }).token;
  assert.equal(verifyToken(resetToken, { secret: SECRET }), null);
});

test('unit: distingue token de recuperacion valido vs expirado o refresh', () => {
  const reset = signPasswordResetToken(3, { secret: SECRET, ttl: 300 });
  const verified = verifyPasswordResetToken(reset.token, { secret: SECRET });
  assert.equal(verified.sub, 3);
  assert.equal(verified.typ, 'password_reset');

  const refresh = signRefreshToken(3, { secret: SECRET }).token;
  assert.equal(verifyPasswordResetToken(refresh, { secret: SECRET }), null);

  const nowMs = Date.now();
  const expiredReset = signPasswordResetToken(3, {
    secret: SECRET,
    ttl: 30,
    now: nowMs - 100000,
  }).token;
  assert.equal(
    verifyPasswordResetToken(expiredReset, { secret: SECRET, now: nowMs }),
    null,
  );
});

test('unit: autenticar devuelve 401 sin token o con token invalido', async () => {
  const fakeUsers = {
    findByPk: async () => ({ id: 10, role: 'customer' }),
  };
  const authMw = crearAutenticacion({ usuarios: fakeUsers, secret: SECRET });

  const resSinToken = crearResMock();
  let calledNext = false;
  await authMw({ headers: {} }, resSinToken, () => {
    calledNext = true;
  });
  assert.equal(resSinToken.statusCode, 401);
  assert.equal(calledNext, false);

  const tamperedAccess = `${signToken(10, { role: 'customer', secret: SECRET }).slice(0, -4)}zzzz`;
  const resInvalid = crearResMock();
  await authMw(
    { headers: { authorization: `Bearer ${tamperedAccess}` } },
    resInvalid,
    () => {
      calledNext = true;
    },
  );
  assert.equal(resInvalid.statusCode, 401);
  assert.equal(calledNext, false);
});

test('unit: access token queda invalidado al cambiar tokenVersion', async () => {
  const access = signToken(10, {
    role: 'customer',
    tokenVersion: 1,
    secret: SECRET,
  });
  const fakeUsers = {
    findByPk: async () => ({
      id: 10,
      role: 'customer',
      tokenVersion: 2,
    }),
  };
  const authMw = crearAutenticacion({ usuarios: fakeUsers, secret: SECRET });
  const res = crearResMock();
  let calledNext = false;

  await authMw(
    { headers: { authorization: `Bearer ${access}` } },
    res,
    () => {
      calledNext = true;
    },
  );

  assert.equal(res.statusCode, 401);
  assert.equal(calledNext, false);
});

test('unit: autorizarRoles, soloAdmin y exigirPropietario aplican 403 y permiten acceso valido', () => {
  const adminOnly = autorizarRoles('admin');
  const resForbidden = crearResMock();
  let nextCount = 0;
  adminOnly({ usuario: { id: 2, role: 'customer' } }, resForbidden, () => {
    nextCount++;
  });
  assert.equal(resForbidden.statusCode, 403);
  assert.equal(nextCount, 0);

  const resAdminOk = crearResMock();
  soloAdmin({ usuario: { id: 1, role: 'admin' } }, resAdminOk, () => {
    nextCount++;
  });
  assert.equal(nextCount, 1);

  const ownerCheck = exigirPropietario('id', 'params');
  const resNotOwner = crearResMock();
  ownerCheck(
    { usuario: { id: 2, role: 'customer' }, params: { id: '5' } },
    resNotOwner,
    () => {
      nextCount++;
    },
  );
  assert.equal(resNotOwner.statusCode, 403);
  assert.equal(nextCount, 1);
});

test('unit: login rechaza credenciales invalidas con 401 y politica rechaza clave menor a 12 chars', async () => {
  const fakeUsers = {
    findOne: async () => null,
    create: async () => {
      throw new Error('No deberia crear usuario con clave invalida');
    },
  };
  const router = crearRouterAuth({ usuarios: fakeUsers, secret: SECRET });
  const loginHandler = router.stack.find(
    (layer) => layer.route?.path === '/login' && layer.route.methods.post,
  ).route.stack.at(-1).handle;

  const resLogin = crearResMock();
  await loginHandler(
    { body: { email: 'noexiste@tienda.cl', password: 'Password123!' }, ip: '127.0.0.1' },
    resLogin,
    (err) => {
      if (err) throw err;
    },
  );
  assert.equal(resLogin.statusCode, 401);
  assert.equal(resLogin.body.error.code, 'UNAUTHORIZED');

  const regHandler = router.stack.find(
    (layer) => layer.route?.path === '/registro' && layer.route.methods.post,
  ).route.stack.at(-1).handle;
  const resShortPass = crearResMock();
  await regHandler(
    {
      body: {
        nombre: 'Ana Perez',
        email: 'ana@tienda.cl',
        password: 'Corta123!',
      },
      ip: '127.0.0.1',
    },
    resShortPass,
    (err) => {
      if (err) throw err;
    },
  );
  assert.equal(resShortPass.statusCode, 422);
  assert.equal(resShortPass.body.error.code, 'VALIDATION_ERROR');
});

test('unit: refresh detecta reutilizacion de token revocado y revoca toda la familia', async () => {
  const revokedRefresh = signRefreshToken(9, { familyId: 'fam-99', secret: SECRET });
  let revokedFamilyCalled = null;

  const fakeRefreshRepo = {
    findByTokenHash: async () => ({
      userId: 9,
      familyId: 'fam-99',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60000),
    }),
    revokeFamily: async (fid) => {
      revokedFamilyCalled = fid;
    },
  };

  const router = crearRouterAuth({
    usuarios: { findByPk: async () => ({ id: 9, role: 'customer', tokenVersion: 0 }) },
    refreshTokens: fakeRefreshRepo,
    secret: SECRET,
    refreshSecret: SECRET,
  });
  const refreshHandler = router.stack.find(
    (layer) => layer.route?.path === '/refresh' && layer.route.methods.post,
  ).route.stack.at(-1).handle;

  const resReuse = crearResMock();
  await refreshHandler(
    {
      cookies: { refreshToken: revokedRefresh.token },
      body: {},
      ip: '127.0.0.1',
    },
    resReuse,
    (err) => {
      if (err) throw err;
    },
  );

  assert.equal(resReuse.statusCode, 401);
  assert.equal(resReuse.body.error.code, 'TOKEN_REUSE_DETECTED');
  assert.equal(revokedFamilyCalled, 'fam-99');
});
