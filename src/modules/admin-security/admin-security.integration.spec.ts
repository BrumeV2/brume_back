import { jest } from '@jest/globals';
import {
  Controller,
  Get,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ApiExceptionFilter } from '../../common/filters/api-exception.filter';
import { RequirePermissions } from '../../common/decorators/permissions.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { PermissionsGuard } from '../../common/guards/permissions.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminPermission } from '../../common/security/admin-permissions';
import { AuthConfig } from '../auth/auth.config';
import { SessionGuard } from '../auth/session.guard';
import { SessionsService } from '../auth/sessions.service';
import { AccountStatus, Role, User } from '../users/entities/user.entity';
import { AdminAccessController } from './admin-access.controller';
import { AdminAccessService } from './admin-access.service';
import { AdminAuditController } from './admin-audit.controller';
import { AdminAuditService } from './admin-audit.service';
import { sanitizeAuditMetadata } from './audit-sanitizer';

const ADMIN_1_ID = '00000000-0000-4000-8000-000000000001';
const ADMIN_2_ID = '00000000-0000-4000-8000-000000000002';
const CUSTOMER_ID = '00000000-0000-4000-8000-000000000003';
const TOKEN_ADMIN_1 = 'a'.repeat(43);
const TOKEN_ADMIN_2 = 'b'.repeat(43);
const TOKEN_CUSTOMER = 'c'.repeat(43);

@Controller('admin/protected-demo')
@Roles(Role.ADMIN)
@UseGuards(RolesGuard, PermissionsGuard)
class ProtectedDemoAdminController {
  @Get()
  @RequirePermissions(AdminPermission.ORDERS_MANAGE)
  check() {
    return { allowed: true };
  }
}

@Injectable()
class InMemorySecurityFixture {
  users = new Map<string, User>([
    [
      ADMIN_1_ID,
      {
        id: ADMIN_1_ID,
        role: Role.ADMIN,
        status: AccountStatus.ACTIVE,
        createdAt: new Date('2026-12-01T10:00:00.000Z'),
      } as User,
    ],
    [
      ADMIN_2_ID,
      {
        id: ADMIN_2_ID,
        role: Role.ADMIN,
        status: AccountStatus.ACTIVE,
        createdAt: new Date('2026-12-02T10:00:00.000Z'),
      } as User,
    ],
    [
      CUSTOMER_ID,
      {
        id: CUSTOMER_ID,
        role: Role.CUSTOMER,
        status: AccountStatus.ACTIVE,
        createdAt: new Date('2026-12-03T10:00:00.000Z'),
      } as User,
    ],
  ]);

  sessions = new Map<string, { id: string; userId: string; revoked: boolean }>([
    [TOKEN_ADMIN_1, { id: 'sess-1', userId: ADMIN_1_ID, revoked: false }],
    [TOKEN_ADMIN_2, { id: 'sess-2', userId: ADMIN_2_ID, revoked: false }],
    [TOKEN_CUSTOMER, { id: 'sess-3', userId: CUSTOMER_ID, revoked: false }],
  ]);

  auditLogs: Array<{
    id: string;
    createdAt: string;
    actorId: string | null;
    actorType: 'ADMIN' | 'CLI_SYSTEM';
    action: string;
    resourceType: string;
    resourceId: string;
    metadata: Record<string, unknown>;
    requestId: string | null;
  }> = [];

  authenticate(token?: string) {
    if (!token) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Authentification impossible.',
      });
    }
    const session = this.sessions.get(token);
    if (!session || session.revoked) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Authentification impossible.',
      });
    }
    const user = this.users.get(session.userId);
    if (!user || user.status !== AccountStatus.ACTIVE) {
      throw new UnauthorizedException({
        code: 'UNAUTHENTICATED',
        message: 'Authentification impossible.',
      });
    }
    return Promise.resolve({ id: session.id, user });
  }
}

describe('T-005 — Protection des operations administrateur et tracabilite (integration HTTP)', () => {
  async function createApp() {
    const store = new InMemorySecurityFixture();

    const auditService = {
      record: jest.fn((input: Record<string, unknown>) => {
        const entry = {
          id: `audit-${store.auditLogs.length + 1}`,
          createdAt: new Date().toISOString(),
          actorId: (input.actorId as string | null) ?? null,
          actorType: (input.actorType as 'ADMIN' | 'CLI_SYSTEM') ?? 'ADMIN',
          action: String(input.action),
          resourceType: String(input.resourceType),
          resourceId: String(input.resourceId),
          metadata: sanitizeAuditMetadata(
            input.metadata as Record<string, unknown> | undefined,
          ),
          requestId: (input.requestId as string | null) ?? null,
        };
        store.auditLogs.unshift(entry);
        return Promise.resolve(entry);
      }),
      list: jest.fn(() =>
        Promise.resolve({
          data: store.auditLogs,
          meta: {
            page: 1,
            limit: 20,
            total: store.auditLogs.length,
            totalPages: store.auditLogs.length ? 1 : 0,
          },
        }),
      ),
    };

    const accessService = {
      listAdmins: jest.fn(() =>
        Promise.resolve(
          [...store.users.values()]
            .filter((u) => u.role === Role.ADMIN)
            .map((u) => ({
              id: u.id,
              role: u.role,
              status: u.status,
              createdAt: u.createdAt.toISOString(),
            })),
        ),
      ),
      revokeAdminById: jest.fn(
        async (
          targetUserId: string,
          actor: { actorId: string | null; requestId?: string | null },
        ) => {
          const target = store.users.get(targetUserId)!;
          target.role = Role.CUSTOMER;
          let revokedCount = 0;
          for (const session of store.sessions.values()) {
            if (session.userId === targetUserId && !session.revoked) {
              session.revoked = true;
              revokedCount += 1;
            }
          }
          await auditService.record({
            actorId: actor.actorId,
            actorType: 'ADMIN',
            action: 'ADMIN_ROLE_REVOKED',
            resourceType: 'admin_access',
            resourceId: targetUserId,
            metadata: {
              previousRole: Role.ADMIN,
              newRole: Role.CUSTOMER,
              revokedSessionsCount: revokedCount,
              // Test defensif : un secret de paiement passe par erreur doit etre masque
              clientSecret: 'pi_123_secret_do_not_store',
            },
            requestId: actor.requestId ?? null,
          });
          return {
            userId: targetUserId,
            previousRole: Role.ADMIN,
            role: Role.CUSTOMER,
            revokedSessionsCount: revokedCount,
          };
        },
      ),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [
        AdminAccessController,
        AdminAuditController,
        ProtectedDemoAdminController,
      ],
      providers: [
        RolesGuard,
        PermissionsGuard,
        { provide: APP_GUARD, useClass: SessionGuard },
        {
          provide: SessionsService,
          useValue: {
            authenticate: (token?: string) => store.authenticate(token),
          },
        },
        {
          provide: AuthConfig,
          useValue: { allowedOrigins: ['http://localhost:4200'] },
        },
        { provide: AdminAuditService, useValue: auditService },
        { provide: AdminAccessService, useValue: accessService },
      ],
    }).compile();

    const app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.init();

    return {
      app,
      server: app.getHttpServer() as Parameters<typeof request>[0],
      store,
    };
  }

  it('critere 1 : refuse un compte client appelant directement les APIs administrateur', async () => {
    const { app, server } = await createApp();
    try {
      await request(server).get('/api/admin/audit-logs').expect(401);

      const deniedDemo = await request(server)
        .get('/api/admin/protected-demo')
        .set('Authorization', `Bearer ${TOKEN_CUSTOMER}`)
        .expect(403);
      expect(deniedDemo.body).toMatchObject({ code: 'FORBIDDEN' });

      const deniedAudit = await request(server)
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${TOKEN_CUSTOMER}`)
        .expect(403);
      expect(deniedAudit.body).toMatchObject({ code: 'FORBIDDEN' });

      await request(server)
        .post(`/api/admin/users/${ADMIN_2_ID}/revoke-admin`)
        .set('Authorization', `Bearer ${TOKEN_CUSTOMER}`)
        .expect(403);
    } finally {
      await app.close();
    }
  });

  it('criteres 2 et 3 : consigne auteur/date/objet sans secret et bloque immediatement l administrateur revoque', async () => {
    const { app, server, store } = await createApp();
    try {
      // Avant revocation : ADMIN_2 peut acceder aux operations protegees
      await request(server)
        .get('/api/admin/protected-demo')
        .set('Authorization', `Bearer ${TOKEN_ADMIN_2}`)
        .expect(200);

      // ADMIN_1 revoque ADMIN_2
      const revokeRes = await request(server)
        .post(`/api/admin/users/${ADMIN_2_ID}/revoke-admin`)
        .set('Authorization', `Bearer ${TOKEN_ADMIN_1}`)
        .expect(200);
      expect(revokeRes.body).toMatchObject({
        userId: ADMIN_2_ID,
        previousRole: Role.ADMIN,
        role: Role.CUSTOMER,
        revokedSessionsCount: 1,
      });

      // Critere 3 : l'ancien token de ADMIN_2 est immediatement rejete (401)
      await request(server)
        .get('/api/admin/protected-demo')
        .set('Authorization', `Bearer ${TOKEN_ADMIN_2}`)
        .expect(401);

      // Et meme si ADMIN_2 se reconnecte avec une nouvelle session, son role est desormais CUSTOMER -> 403
      const newTokenAfterRelogin = 'd'.repeat(43);
      store.sessions.set(newTokenAfterRelogin, {
        id: 'sess-new',
        userId: ADMIN_2_ID,
        revoked: false,
      });
      await request(server)
        .get('/api/admin/protected-demo')
        .set('Authorization', `Bearer ${newTokenAfterRelogin}`)
        .expect(403);

      // Critere 2 : l'audit consigne auteur, date et objet sans aucun secret de paiement
      const auditRes = await request(server)
        .get('/api/admin/audit-logs')
        .set('Authorization', `Bearer ${TOKEN_ADMIN_1}`)
        .expect(200);

      const serialized = JSON.stringify(auditRes.body);
      expect(serialized).not.toContain('pi_123_secret_do_not_store');

      const entries = (auditRes.body as { data: Record<string, unknown>[] })
        .data;
      expect(entries[0]).toMatchObject({
        actorId: ADMIN_1_ID,
        action: 'ADMIN_ROLE_REVOKED',
        resourceType: 'admin_access',
        resourceId: ADMIN_2_ID,
      });
      expect(typeof entries[0].createdAt).toBe('string');
    } finally {
      await app.close();
    }
  });
});
