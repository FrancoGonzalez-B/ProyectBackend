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
const {
  hashPassword,
  verifyPassword,
} = require('../../infrastructure/security/credentials');
const {
  validatePasswordResetMailerConfig,
} = require('../../infrastructure/email/passwordResetMailer');

const SECRET = 'test-secret-key-for-unit-tests-123456';

function createTransactionManager() {
  const transaction = { LOCK: { UPDATE: 'UPDATE' } };
  return {
    transaction: (callback) => callback(transaction),
    current: transaction,
  };
}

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
  const validToken = signToken(7, {
    role: 'customer',
    secret: SECRET,
    ttl: 900,
  });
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
  assert.equal(verified.typ, 'password-reset');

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

test('unit: mailer exige SMTP y URL HTTPS en producción', () => {
  assert.throws(() =>
    validatePasswordResetMailerConfig({
      NODE_ENV: 'production',
      PASSWORD_RESET_URL: 'https://example.test/reset',
    }),
  );
  assert.throws(() =>
    validatePasswordResetMailerConfig({
      NODE_ENV: 'production',
      EXPOSE_RESET_TOKEN: 'true',
      SMTP_HOST: 'smtp.example.test',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      MAIL_FROM: 'noreply@example.test',
      PASSWORD_RESET_URL: 'https://example.test/reset',
    }),
  );
  assert.doesNotThrow(() =>
    validatePasswordResetMailerConfig({
      NODE_ENV: 'production',
      SMTP_HOST: 'smtp.example.test',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      MAIL_FROM: 'noreply@example.test',
      PASSWORD_RESET_URL: 'https://example.test/reset',
    }),
  );
  assert.throws(() =>
    validatePasswordResetMailerConfig({
      NODE_ENV: 'production',
      SMTP_HOST: 'smtp.example.test',
      SMTP_PORT: '587',
      SMTP_SECURE: 'false',
      MAIL_FROM: 'noreply@example.test',
      PASSWORD_RESET_URL: 'http://example.test/reset',
    }),
  );
});

test('unit: el restablecimiento rechaza un JWT expirado o de proposito distinto', async () => {
  const router = crearRouterAuth({
    usuarios: {},
    resetTokens: {
      findOne: async () => {
        throw new Error('No debe consultar un token inválido');
      },
    },
    secret: SECRET,
    resetSecret: SECRET,
  });
  const handler = router.stack
    .find(
      (layer) =>
        layer.route?.path === '/restablecer' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;
  const tokens = [
    signPasswordResetToken(18, {
      secret: SECRET,
      now: Date.now() - 60000,
      ttl: 30,
    }).token,
    signToken(18, { secret: SECRET }),
  ];

  for (const token of tokens) {
    const res = crearResMock();
    await handler(
      { body: { token, password: 'Clave-Nueva-2026!' }, ip: '127.0.0.1' },
      res,
      (error) => {
        if (error) throw error;
      },
    );
    assert.equal(res.statusCode, 400);
    assert.equal(res.body.error.code, 'INVALID_RESET_TOKEN');
  }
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

  await authMw({ headers: { authorization: `Bearer ${access}` } }, res, () => {
    calledNext = true;
  });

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
  const loginHandler = router.stack
    .find((layer) => layer.route?.path === '/login' && layer.route.methods.post)
    .route.stack.at(-1).handle;

  const resLogin = crearResMock();
  await loginHandler(
    {
      body: { email: 'noexiste@tienda.cl', password: 'Password123!' },
      ip: '127.0.0.1',
    },
    resLogin,
    (err) => {
      if (err) throw err;
    },
  );
  assert.equal(resLogin.statusCode, 401);
  assert.equal(resLogin.body.error.code, 'UNAUTHORIZED');

  const regHandler = router.stack
    .find(
      (layer) => layer.route?.path === '/registro' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;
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
  const revokedRefresh = signRefreshToken(9, {
    familyId: 'fam-99',
    secret: SECRET,
  });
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
    usuarios: {
      findByPk: async () => ({ id: 9, role: 'customer', tokenVersion: 0 }),
    },
    refreshTokens: fakeRefreshRepo,
    secret: SECRET,
    refreshSecret: SECRET,
  });
  const refreshHandler = router.stack
    .find(
      (layer) => layer.route?.path === '/refresh' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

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

test('unit: recuperación responde igual aunque el usuario no exista', async () => {
  const router = crearRouterAuth({
    usuarios: { findOne: async () => null },
    secret: SECRET,
    resetSecret: SECRET,
  });
  const recuperarHandler = router.stack
    .find(
      (layer) => layer.route?.path === '/recuperar' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

  const res = crearResMock();
  await recuperarHandler(
    { body: { email: 'desconocido@tienda.cl' }, ip: '127.0.0.1' },
    res,
    (err) => {
      if (err) throw err;
    },
  );

  assert.equal(res.statusCode, 200);
  assert.equal(
    res.body.mensaje,
    'Si el correo está registrado, se han enviado instrucciones para restablecer la contraseña',
  );
  assert.equal(res.body.resetToken, undefined);
});

test('unit: restablecer rechaza contraseña corta y token alterado', async () => {
  const router = crearRouterAuth({
    usuarios: {},
    secret: SECRET,
    resetSecret: SECRET,
  });
  const restablecerHandler = router.stack
    .find(
      (layer) =>
        layer.route?.path === '/restablecer' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

  const reset = signPasswordResetToken(13, { secret: SECRET });
  const resShort = crearResMock();
  await restablecerHandler(
    {
      body: { token: reset.token, password: 'Corta123!' },
      ip: '127.0.0.1',
    },
    resShort,
    (err) => {
      if (err) throw err;
    },
  );
  assert.equal(resShort.statusCode, 422);
  assert.equal(resShort.body.error.code, 'VALIDATION_ERROR');

  const tampered = `${reset.token.slice(0, -4)}xxxx`;
  const resTampered = crearResMock();
  await restablecerHandler(
    {
      body: { token: tampered, password: 'Nueva-Clave-2026!' },
      ip: '127.0.0.1',
    },
    resTampered,
    (err) => {
      if (err) throw err;
    },
  );
  assert.equal(resTampered.statusCode, 400);
  assert.equal(resTampered.body.error.code, 'INVALID_RESET_TOKEN');
});

test('unit: restablecer rechaza un token ya consumido', async () => {
  const reset = signPasswordResetToken(14, { secret: SECRET });
  const database = createTransactionManager();
  const router = crearRouterAuth({
    usuarios: {
      findByPk: async () => ({
        id: 14,
        passwordHash: 'hash-anterior',
        tokenVersion: 0,
      }),
    },
    resetTokens: {
      findOne: async () => ({
        userId: 14,
        jti: reset.jti,
        usedAt: new Date(),
        expiresAt: new Date(Date.now() + 60000),
        update: async () => {},
      }),
      update: async () => [0],
    },
    database,
    secret: SECRET,
    resetSecret: SECRET,
  });
  const restablecerHandler = router.stack
    .find(
      (layer) =>
        layer.route?.path === '/restablecer' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

  const res = crearResMock();
  await restablecerHandler(
    {
      body: {
        token: reset.token,
        password: 'Nueva-Clave-2026!',
        userId: 999,
      },
      ip: '127.0.0.1',
    },
    res,
    (err) => {
      if (err) throw err;
    },
  );

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error.code, 'TOKEN_ALREADY_USED');
});

test('unit: restablecer consume el token, cambia hash y revoca sesiones', async () => {
  const reset = signPasswordResetToken(15, { secret: SECRET });
  const database = createTransactionManager();
  const oldPassword = 'Clave-Anterior-2026!';
  let updatedUser = null;
  let lookedUpUserId = null;
  let revokedUserId = null;

  const usuario = {
    id: 15,
    role: 'customer',
    tokenVersion: 3,
    passwordHash: await hashPassword(oldPassword),
    update: async (changes, options) => {
      assert.equal(options.transaction, database.current);
      updatedUser = changes;
      usuario.passwordHash = changes.passwordHash;
      usuario.tokenVersion = changes.tokenVersion;
    },
  };
  const router = crearRouterAuth({
    usuarios: {
      findByPk: async (id) => {
        lookedUpUserId = id;
        return usuario;
      },
    },
    refreshTokens: {
      revokeAllForUser: async (id, _revokedAt, transaction) => {
        assert.equal(transaction, database.current);
        revokedUserId = id;
      },
    },
    resetTokens: {
      findOne: async (options) => {
        assert.equal(options.transaction, database.current);
        return {
          userId: 15,
          jti: reset.jti,
          usedAt: null,
          expiresAt: new Date(Date.now() + 60000),
          update: async () => {},
        };
      },
      update: async (_changes, options) => {
        assert.equal(options.transaction, database.current);
        return [1];
      },
    },
    database,
    secret: SECRET,
    resetSecret: SECRET,
  });
  const restablecerHandler = router.stack
    .find(
      (layer) =>
        layer.route?.path === '/restablecer' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

  const res = crearResMock();
  await restablecerHandler(
    {
      body: {
        token: reset.token,
        password: 'Clave-Nueva-2026!',
        userId: 999,
      },
      ip: '127.0.0.1',
    },
    res,
    (err) => {
      if (err) throw err;
    },
  );

  assert.equal(res.statusCode, 200);
  assert.equal(lookedUpUserId, 15);
  assert.equal(revokedUserId, 15);
  assert.equal(updatedUser.tokenVersion, 4);
  assert.equal(
    await verifyPassword('Clave-Nueva-2026!', usuario.passwordHash),
    true,
  );
  assert.equal(await verifyPassword(oldPassword, usuario.passwordHash), false);
});

test('unit: solo el primer restablecimiento concurrente consume el token', async () => {
  const reset = signPasswordResetToken(16, { secret: SECRET });
  const database = createTransactionManager();
  let consumed = false;

  const usuario = {
    id: 16,
    role: 'customer',
    tokenVersion: 0,
    passwordHash: await hashPassword('Clave-Anterior-2026!'),
    update: async (changes) => {
      usuario.passwordHash = changes.passwordHash;
      usuario.tokenVersion = changes.tokenVersion;
    },
  };
  const resetModel = {
    findOne: async () => ({
      userId: 16,
      jti: reset.jti,
      usedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    }),
    update: async (_changes, options) => {
      assert.equal(options.transaction, database.current);
      if (consumed) return [0];
      consumed = true;
      return [1];
    },
  };
  const router = crearRouterAuth({
    usuarios: { findByPk: async () => usuario },
    refreshTokens: { revokeAllForUser: async () => {} },
    resetTokens: resetModel,
    database,
    secret: SECRET,
    resetSecret: SECRET,
  });
  const restablecerHandler = router.stack
    .find(
      (layer) =>
        layer.route?.path === '/restablecer' && layer.route.methods.post,
    )
    .route.stack.at(-1).handle;

  const [first, second] = await Promise.all(
    ['Clave-Primera-2026!', 'Clave-Segunda-2026!'].map(async (password) => {
      const res = crearResMock();
      await restablecerHandler(
        { body: { token: reset.token, password }, ip: '127.0.0.1' },
        res,
        (err) => {
          if (err) throw err;
        },
      );
      return res.statusCode;
    }),
  );

  assert.ok(
    (first === 200 && second === 409) || (first === 409 && second === 200),
  );
});
