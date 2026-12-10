import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup';
import { CreateGoogleAccountsAndSessions1793109589589 } from '../src/database/migrations/1793109589589-CreateGoogleAccountsAndSessions';
import { ReplaceAddressesWithProfiles1793280000000 } from '../src/database/migrations/1793280000000-ReplaceAddressesWithProfiles';
import { CreateEmailNotificationsAndPasswordAccounts1795100000000 } from '../src/database/migrations/1795100000000-CreateEmailNotificationsAndPasswordAccounts';
import { CreateAdminAuditLogs1795910400000 } from '../src/database/migrations/1795910400000-CreateAdminAuditLogs';
import { AdminAccessService } from '../src/modules/admin-security/admin-access.service';
import { AdminAuditService } from '../src/modules/admin-security/admin-audit.service';
import type { AdminAuditLogPageDto } from '../src/modules/admin-security/dto/admin-audit-log.dto';
import { AdminAuditLog } from '../src/modules/admin-security/entities/admin-audit-log.entity';
import { AuthModule } from '../src/modules/auth/auth.module';
import { AccountToken } from '../src/modules/auth/entities/account-token.entity';
import { AuthRateLimit } from '../src/modules/auth/entities/auth-rate-limit.entity';
import { OAuthTransaction } from '../src/modules/auth/entities/oauth-transaction.entity';
import { Session } from '../src/modules/auth/entities/session.entity';
import { SessionsService } from '../src/modules/auth/sessions.service';
import { Mail } from '../src/modules/mail/entities/mail.entity';
import { Profile } from '../src/modules/users/entities/profile.entity';
import {
  AccountStatus,
  Role,
  User,
} from '../src/modules/users/entities/user.entity';

describe('T-005 — accès administrateur et traçabilité (PostgreSQL + HTTP)', () => {
  let app: INestApplication<App>;
  let db: DataSource;
  let access: AdminAccessService;
  let admin: User;
  let otherAdmin: User;
  let customer: User;

  const login = async (user: User) =>
    `Bearer ${await app.get(SessionsService).create(user)}`;
  const call = (method: 'get' | 'post', path: string, bearer: string) =>
    request(app.getHttpServer())
      [method](`/api/admin/${path}`)
      .set('Authorization', bearer);

  beforeAll(async () => {
    const database = process.env.TEST_DB_NAME;
    if (!database?.endsWith('_test'))
      throw new Error('TEST_DB_NAME doit finir par _test (base jetable).');
    const fixture = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          skipProcessEnv: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              CORS_ORIGIN: 'http://localhost:5173',
              AUTH_SUCCESS_URL: 'http://localhost:5173/compte',
            }),
          ],
        }),
        TypeOrmModule.forRoot({
          type: 'postgres',
          host: process.env.TEST_DB_HOST ?? '127.0.0.1',
          port: Number(process.env.TEST_DB_PORT ?? 5432),
          username: process.env.TEST_DB_USER ?? 'brume',
          password: process.env.TEST_DB_PASSWORD ?? 'change-me',
          database,
          entities: [
            User,
            Profile,
            Session,
            AccountToken,
            AuthRateLimit,
            OAuthTransaction,
            Mail,
            AdminAuditLog,
          ],
          migrations: [
            CreateGoogleAccountsAndSessions1793109589589,
            ReplaceAddressesWithProfiles1793280000000,
            CreateEmailNotificationsAndPasswordAccounts1795100000000,
            CreateAdminAuditLogs1795910400000,
          ],
          migrationsRun: true,
          synchronize: false,
          retryAttempts: 0,
        }),
        AuthModule,
      ],
    }).compile();
    app = fixture.createNestApplication();
    configureApp(app);
    await app.init();
    db = app.get(DataSource);
    access = app.get(AdminAccessService);
  });

  beforeEach(async () => {
    await db.query('TRUNCATE utilisateurs, admin_audit_logs CASCADE');
    [admin, otherAdmin, customer] = await db.getRepository(User).save([
      { email: 'admin@example.test', role: Role.ADMIN },
      { email: 'autre-admin@example.test', role: Role.ADMIN },
      { email: 'client@example.test', role: Role.CUSTOMER },
    ]);
  });

  afterAll(async () => {
    if (app) await app.close();
  });

  it('critère 1 : refuse un visiteur (401) et un client (403)', async () => {
    const bearer = await login(customer);
    for (const [method, path] of [
      ['get', 'audit-logs'],
      ['get', 'users/admins'],
      ['post', `users/${customer.id}/grant-admin`],
      ['post', `users/${admin.id}/revoke-admin`],
    ] as const) {
      const denied = await call(method, path, bearer).expect(403);
      expect(denied.body).toMatchObject({ code: 'FORBIDDEN' });
    }
    await request(app.getHttpServer()).get('/api/admin/audit-logs').expect(401);
  });

  it('critère 2 : consigne auteur, date et objet, sans secret de paiement', async () => {
    const resourceId = randomUUID();
    await app.get(AdminAuditService).record({
      actorId: admin.id,
      action: 'REFUND_CREATED',
      resourceType: 'refund',
      resourceId,
      metadata: {
        amountCents: 2490,
        clientSecret: 'pi_123_secret_xyz',
        note: 'carte 4242 4242 4242 4242',
      },
    });
    await access.grant({ id: customer.id }, { actorId: admin.id });

    const response = await call(
      'get',
      `audit-logs?resourceType=refund&actorId=${admin.id}`,
      await login(admin),
    ).expect(200);
    const { data, meta } = response.body as AdminAuditLogPageDto;
    expect(meta).toEqual({ page: 1, limit: 20, total: 1, totalPages: 1 });
    expect(data[0]).toMatchObject({
      actorId: admin.id,
      actorType: 'ADMIN',
      resourceType: 'refund',
      resourceId,
      metadata: {
        amountCents: 2490,
        clientSecret: '[REDACTED]',
        note: 'carte [REDACTED]',
      },
    });
    expect(Date.parse(String(data[0].createdAt))).not.toBeNaN();
  });

  it('critère 3 : un administrateur révoqué perd ses sessions et ses droits', async () => {
    const revoked = await login(otherAdmin);
    await call('get', 'audit-logs', revoked).expect(200);

    const response = await call(
      'post',
      `users/${otherAdmin.id}/revoke-admin`,
      await login(admin),
    ).expect(200);
    expect(response.body).toEqual({
      userId: otherAdmin.id,
      previousRole: Role.ADMIN,
      role: Role.CUSTOMER,
      revokedSessionsCount: 1,
    });

    await call('get', 'audit-logs', revoked).expect(401);
    await call('get', 'audit-logs', await login(otherAdmin)).expect(403);
    expect(await db.getRepository(AdminAuditLog).find()).toEqual([
      expect.objectContaining({
        actorId: admin.id,
        action: 'ADMIN_ROLE_REVOKED',
        resourceId: otherAdmin.id,
        requestId: response.headers['x-request-id'],
      }),
    ]);
  });

  it('garde toujours un administrateur, même avec deux révocations simultanées', async () => {
    // Retient les deux lignes pour que les révocations se chevauchent à coup sûr
    const { pending } = await db.transaction(async (manager) => {
      await manager.find(User, { lock: { mode: 'pessimistic_write' } });
      const pending = Promise.allSettled(
        [admin, otherAdmin].map(({ id }) =>
          access.revoke({ id }, { actorId: null }),
        ),
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      return { pending };
    });
    const results = await pending;
    expect(results.map(({ status }) => status).sort()).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await db.getRepository(User).countBy({ role: Role.ADMIN })).toBe(1);
  });

  it('promeut un compte actif par email et refuse les cibles invalides', async () => {
    const cli = { actorId: null };
    await access.grant({ email: customer.email }, cli);
    expect(await access.listAdmins()).toHaveLength(3);
    expect(await db.getRepository(AdminAuditLog).find()).toEqual([
      expect.objectContaining({
        actorType: 'CLI_SYSTEM',
        action: 'ADMIN_ROLE_GRANTED',
        resourceId: customer.id,
      }),
    ]);

    await access.revoke({ id: customer.id }, cli);
    await expect(access.revoke({ id: customer.id }, cli)).rejects.toMatchObject(
      { response: { code: 'NOT_AN_ADMIN' } },
    );
    await db
      .getRepository(User)
      .update(customer.id, { status: AccountStatus.BLOCKED });
    await expect(access.grant({ id: customer.id }, cli)).rejects.toMatchObject({
      response: { code: 'ACCOUNT_BLOCKED' },
    });
    await expect(access.grant({ id: randomUUID() }, cli)).rejects.toMatchObject(
      { response: { code: 'NOT_FOUND' } },
    );
  });
});
