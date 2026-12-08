import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddGenericEmailKind1795120000000 implements MigrationInterface {
  name = 'AddGenericEmailKind1795120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_notifications"
        DROP CONSTRAINT "CHK_email_notifications_kind",
        ADD CONSTRAINT "CHK_email_notifications_kind"
          CHECK ("kind" IN ('order.confirmed', 'account.confirm', 'account.reset', 'email.generic'))
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "email_notifications"
        DROP CONSTRAINT "CHK_email_notifications_kind",
        ADD CONSTRAINT "CHK_email_notifications_kind"
          CHECK ("kind" IN ('order.confirmed', 'account.confirm', 'account.reset'))
    `);
  }
}
