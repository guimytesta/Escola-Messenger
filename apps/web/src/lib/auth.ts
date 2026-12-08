import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { twoFactor } from 'better-auth/plugins';
import { nextCookies } from 'better-auth/next-js';
import { hash, verify } from '@node-rs/argon2';
import { ARGON2_OPTIONS, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from '@escola/core';
import { pool } from './db.ts';
import { env } from './env.ts';
import { audit, clientIp } from './audit.ts';

function create() {
  const e = env();
  return betterAuth({
    appName: 'escola-messenger',
    baseURL: e.publicOrigin,
    basePath: `${e.basePath}/api/auth`,
    secret: e.authSecret,
    trustedOrigins: [e.publicOrigin],
    database: pool(),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // contas são criadas pela escola, nunca por autocadastro
      minPasswordLength: MIN_PASSWORD_LENGTH,
      maxPasswordLength: MAX_PASSWORD_LENGTH,
      revokeSessionsOnPasswordReset: true,
      // Primeiro acesso (convite) ou redefinição: a conta convidada passa a ativa.
      onPasswordReset: async ({ user }) => {
        await pool().query(
          `UPDATE users SET status = CASE WHEN status = 'invited' THEN 'active' ELSE status END, email_verified = true WHERE id = $1`,
          [user.id]);
        await audit({ actorUserId: user.id, action: 'auth.password_set', entityType: 'user', entityId: user.id });
      },
      password: {
        hash: (password) => hash(password, ARGON2_OPTIONS),
        verify: ({ hash: stored, password }) => verify(stored, password),
      },
    },
    user: {
      modelName: 'users',
      fields: {
        name: 'display_name', emailVerified: 'email_verified',
        createdAt: 'created_at', updatedAt: 'updated_at',
      },
    },
    session: {
      modelName: 'auth_sessions',
      fields: {
        userId: 'user_id', expiresAt: 'expires_at', ipAddress: 'ip_address',
        userAgent: 'user_agent', createdAt: 'created_at', updatedAt: 'updated_at',
      },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    account: {
      modelName: 'auth_accounts',
      fields: {
        userId: 'user_id', accountId: 'account_id', providerId: 'provider_id',
        accessToken: 'access_token', refreshToken: 'refresh_token', idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        createdAt: 'created_at', updatedAt: 'updated_at',
      },
    },
    verification: {
      modelName: 'auth_verifications',
      fields: { expiresAt: 'expires_at', createdAt: 'created_at', updatedAt: 'updated_at' },
    },
    advanced: {
      database: { generateId: false }, // UUID gerado pelo PostgreSQL
      cookiePrefix: 'escola',
      useSecureCookies: e.secureCookies,
      // Cookie restrito ao subdiretório para não colidir com o site da escola.
      defaultCookieAttributes: { path: e.basePath || '/', sameSite: 'lax', httpOnly: true },
    },
    rateLimit: {
      enabled: true,
      storage: 'memory', // instância única; trocar se houver mais de um contêiner do app
      window: 60,
      max: 100,
      customRules: {
        '/sign-in/email': { window: 300, max: 10 },
        '/reset-password': { window: 300, max: 10 },
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const r = await pool().query('SELECT status FROM users WHERE id = $1', [session.userId]);
            if (r.rows[0]?.status !== 'active') {
              throw new APIError('FORBIDDEN', { message: 'Conta inativa. Procure a secretaria da escola.' });
            }
          },
          after: async (session, ctx) => {
            // Com 2FA a sessão é criada duas vezes: a provisória (senha correta) e a definitiva
            // (código aceito). Só a segunda é um login.
            const r = await pool().query('SELECT two_factor_enabled AS tf FROM users WHERE id = $1', [session.userId]);
            const viaTwoFactor = (ctx?.path ?? '').startsWith('/two-factor/');
            if (r.rows[0]?.tf && !viaTwoFactor) return;
            await audit({
              actorUserId: session.userId, action: 'auth.login', entityType: 'user',
              entityId: session.userId, ip: session.ipAddress,
            });
          },
        },
      },
    },
    hooks: {
      // Tentativa de login falha em conta existente: fica na auditoria (e-mails desconhecidos não são gravados).
      after: createAuthMiddleware(async (ctx) => {
        if (ctx.path !== '/sign-in/email') return;
        if (!(ctx.context.returned instanceof APIError)) return;
        const email = typeof ctx.body?.email === 'string' ? ctx.body.email.trim().toLowerCase() : '';
        if (!email) return;
        const r = await pool().query('SELECT id FROM users WHERE email = $1', [email]);
        const id: string | undefined = r.rows[0]?.id;
        if (!id) return;
        await audit({
          actorUserId: id, action: 'auth.login_failed', entityType: 'user', entityId: id,
          ip: ctx.request ? clientIp(ctx.request.headers) : null,
        });
      }),
    },
    plugins: [
      twoFactor({
        issuer: 'Escola',
        schema: {
          user: { fields: { twoFactorEnabled: 'two_factor_enabled' } },
          twoFactor: {
            modelName: 'auth_two_factor',
            fields: {
              userId: 'user_id', backupCodes: 'backup_codes',
              failedVerificationCount: 'failed_verification_count', lockedUntil: 'locked_until',
            },
          },
        },
      }),
      nextCookies(),
    ],
  });
}

type Auth = ReturnType<typeof create>;
const g = globalThis as unknown as { __escolaAuth?: Auth };

export function auth(): Auth {
  g.__escolaAuth ??= create();
  return g.__escolaAuth;
}
