import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAdminAuditLogs1795910400000 implements MigrationInterface {
  name = 'CreateAdminAuditLogs1795910400000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "admin_audit_logs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "actor_id" uuid,
        "actor_type" character varying(20) NOT NULL DEFAULT 'ADMIN',
        "action" character varying(80) NOT NULL,
        "resource_type" character varying(60) NOT NULL,
        "resource_id" character varying(100) NOT NULL,
        "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "request_id" character varying(64),
        CONSTRAINT "PK_admin_audit_logs_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_admin_audit_logs_actor_type" CHECK ("actor_type" IN ('ADMIN', 'CLI_SYSTEM')),
        CONSTRAINT "FK_admin_audit_logs_actor" FOREIGN KEY ("actor_id")
          REFERENCES "utilisateurs"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_audit_logs_created_at" ON "admin_audit_logs" ("created_at" DESC)`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_audit_logs_resource" ON "admin_audit_logs" ("resource_type", "resource_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_audit_logs_actor_id" ON "admin_audit_logs" ("actor_id")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_admin_audit_logs_action" ON "admin_audit_logs" ("action")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "IDX_admin_audit_logs_action"`);
    await queryRunner.query(`DROP INDEX "IDX_admin_audit_logs_actor_id"`);
    await queryRunner.query(`DROP INDEX "IDX_admin_audit_logs_resource"`);
    await queryRunner.query(`DROP INDEX "IDX_admin_audit_logs_created_at"`);
    await queryRunner.query(`DROP TABLE "admin_audit_logs"`);
  }
}
