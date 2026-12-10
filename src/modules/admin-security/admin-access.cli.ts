import 'reflect-metadata';
import dataSource from '../../database/data-source';
import { AdminAccessService } from './admin-access.service';
import { AdminAuditService } from './admin-audit.service';

// Dans src/ et non scripts/ : doit être compilé dans dist pour l'image de production
async function main() {
  const [command, rawEmail] = process.argv.slice(2);
  const email = rawEmail?.trim().toLowerCase();
  if (!email || (command !== 'grant' && command !== 'revoke'))
    throw new Error('Usage : npm run admin:grant|admin:revoke -- <email>');

  await dataSource.initialize();
  try {
    const access = new AdminAccessService(
      dataSource,
      new AdminAuditService(dataSource),
    );
    const result = await access[command]({ email }, { actorId: null });
    process.stdout.write(`${JSON.stringify(result)}\n`);
  } finally {
    await dataSource.destroy();
  }
}

main().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
