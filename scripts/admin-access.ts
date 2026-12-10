import 'reflect-metadata';
import dataSource from '../src/database/data-source';
import { AdminAccessService } from '../src/modules/admin-security/admin-access.service';
import { AdminAuditService } from '../src/modules/admin-security/admin-audit.service';
import { AdminAuditLog } from '../src/modules/admin-security/entities/admin-audit-log.entity';

async function main() {
  const [command, rawEmail] = process.argv.slice(2);

  if (
    !command ||
    !['grant', 'revoke'].includes(command) ||
    !rawEmail?.trim()
  ) {
    process.stderr.write(
      'Usage: npm run admin:grant -- <email> | npm run admin:revoke -- <email>\n',
    );
    process.exit(1);
  }

  await dataSource.initialize();
  try {
    const auditRepo = dataSource.getRepository(AdminAuditLog);
    const auditService = new AdminAuditService(auditRepo);
    const accessService = new AdminAccessService(dataSource, auditService);

    const result =
      command === 'grant'
        ? await accessService.grantAdminByEmail(rawEmail, {
            actorId: null,
            actorType: 'CLI_SYSTEM',
          })
        : await accessService.revokeAdminByEmail(rawEmail, {
            actorId: null,
            actorType: 'CLI_SYSTEM',
          });

    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`Echec commande admin-access : ${message}\n`);
  process.exit(1);
});
