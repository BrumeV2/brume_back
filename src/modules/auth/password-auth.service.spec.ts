import { jest } from '@jest/globals';
import {
  ForbiddenException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { DataSource } from 'typeorm';
import type { MailService } from '../mail/mail.service';
import { AccountStatus } from '../users/entities/user.entity';
import { hashPassword } from './password.util';
import { PasswordAuthService } from './password-auth.service';
import type { SessionsService } from './sessions.service';

describe('PasswordAuthService — journalisation des refus de connexion', () => {
  afterEach(() => jest.restoreAllMocks());

  function buildService(user: Record<string, unknown> | null) {
    const queryBuilder = {
      addSelect: jest.fn().mockReturnThis(),
      where: jest.fn().mockReturnThis(),
      setLock: jest.fn().mockReturnThis(),
      getOne: jest.fn<() => Promise<unknown>>().mockResolvedValue(user),
    };
    const manager = {
      getRepository: jest.fn().mockReturnValue({
        createQueryBuilder: jest.fn().mockReturnValue(queryBuilder),
      }),
    };
    const db = {
      transaction: jest.fn(
        async (callback: (em: unknown) => Promise<unknown>) =>
          callback(manager),
      ),
    } as unknown as DataSource;
    const emails = {} as unknown as MailService;
    const sessions = {
      create: jest
        .fn<() => Promise<string>>()
        .mockResolvedValue('session-token'),
    } as unknown as SessionsService;

    return new PasswordAuthService(db, emails, sessions);
  }

  it('emet AUTH_LOGIN_REJECTED sans email ni mot de passe si les identifiants sont invalides', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const service = buildService(null);

    await expect(
      service.login('secret.user@brume.test', 'SuperSecretPassword!'),
    ).rejects.toThrow(UnauthorizedException);

    expect(warnSpy).toHaveBeenCalledTimes(1);
    const logged = String(warnSpy.mock.calls[0][0]);
    expect(JSON.parse(logged)).toMatchObject({
      event: 'AUTH_LOGIN_REJECTED',
      reason: 'INVALID_CREDENTIALS',
    });
    expect(logged).not.toContain('secret.user@brume.test');
    expect(logged).not.toContain('SuperSecretPassword!');
  });

  it('emet AUTH_LOGIN_REJECTED avec reason ACCOUNT_BLOCKED si le compte est bloque', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const passwordHash = await hashPassword('MotDePasseValide123!');
    const service = buildService({
      id: 'user-1',
      email: 'blocked@brume.test',
      passwordHash,
      status: AccountStatus.BLOCKED,
      emailVerifiedAt: new Date(),
    });

    await expect(
      service.login('blocked@brume.test', 'MotDePasseValide123!'),
    ).rejects.toThrow(ForbiddenException);

    const logged = String(warnSpy.mock.calls[0][0]);
    expect(JSON.parse(logged)).toMatchObject({
      event: 'AUTH_LOGIN_REJECTED',
      reason: 'ACCOUNT_BLOCKED',
    });
    expect(logged).not.toContain('blocked@brume.test');
    expect(logged).not.toContain('MotDePasseValide123!');
  });

  it('emet AUTH_LOGIN_REJECTED avec reason EMAIL_NOT_CONFIRMED si l email n est pas confirme', async () => {
    const warnSpy = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const passwordHash = await hashPassword('MotDePasseValide123!');
    const service = buildService({
      id: 'user-2',
      email: 'pending@brume.test',
      passwordHash,
      status: AccountStatus.ACTIVE,
      emailVerifiedAt: null,
    });

    await expect(
      service.login('pending@brume.test', 'MotDePasseValide123!'),
    ).rejects.toThrow(ForbiddenException);

    const logged = String(warnSpy.mock.calls[0][0]);
    expect(JSON.parse(logged)).toMatchObject({
      event: 'AUTH_LOGIN_REJECTED',
      reason: 'EMAIL_NOT_CONFIRMED',
    });
    expect(logged).not.toContain('pending@brume.test');
  });
});
