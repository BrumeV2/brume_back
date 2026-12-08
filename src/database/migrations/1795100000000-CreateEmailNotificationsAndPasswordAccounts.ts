import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateEmailNotificationsAndPasswordAccounts1795100000000 implements MigrationInterface {
  name = 'CreateEmailNotificationsAndPasswordAccounts1795100000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "utilisateurs"
        ALTER COLUMN "google_sub" DROP NOT NULL,
        ALTER COLUMN "email_verifie_at" DROP NOT NULL,
        ADD COLUMN "password_hash" character varying(255)
    `);
    await queryRunner.query(`
      CREATE TABLE "account_tokens" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "user_id" uuid NOT NULL,
        "purpose" character varying(20) NOT NULL,
        "token_hash" character varying(64) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_account_tokens_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_account_tokens_token_hash" UNIQUE ("token_hash"),
        CONSTRAINT "CHK_account_tokens_purpose" CHECK ("purpose" IN ('confirm', 'reset')),
        CONSTRAINT "FK_account_tokens_user_id" FOREIGN KEY ("user_id")
          REFERENCES "utilisateurs"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_account_tokens_user_id" ON "account_tokens" ("user_id")`,
    );
    await queryRunner.query(`
      CREATE TABLE "email_notifications" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "event_key" character varying(200) NOT NULL,
        "kind" character varying(40) NOT NULL,
        "recipient" character varying(254) NOT NULL,
        "payload" text,
        "status" character varying(20) NOT NULL DEFAULT 'pending',
        "attempts" integer NOT NULL DEFAULT 0,
        "next_attempt_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "last_error" character varying(60),
        "provider_id" character varying(100),
        "sent_at" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_email_notifications_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_email_notifications_kind" CHECK ("kind" IN ('order.confirmed', 'account.confirm', 'account.reset')),
        CONSTRAINT "CHK_email_notifications_status" CHECK ("status" IN ('pending', 'sending', 'retry', 'sent', 'failed', 'uncertain', 'cancelled')),
        CONSTRAINT "CHK_email_notifications_attempts" CHECK ("attempts" >= 0)
      )
    `);
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_email_notifications_event_key" ON "email_notifications" ("event_key")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_email_notifications_status" ON "email_notifications" ("status")`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_email_notifications_next_attempt_at" ON "email_notifications" ("next_attempt_at")`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM "utilisateurs"
          WHERE "password_hash" IS NOT NULL OR "google_sub" IS NULL OR "email_verifie_at" IS NULL
        ) THEN
          RAISE EXCEPTION 'Rollback impossible : des comptes locaux ou non verifies existent.';
        END IF;
      END $$
    `);
    await queryRunner.query(`DROP TABLE "email_notifications"`);
    await queryRunner.query(`DROP TABLE "account_tokens"`);
    await queryRunner.query(`
      ALTER TABLE "utilisateurs"
        DROP COLUMN "password_hash",
        ALTER COLUMN "google_sub" SET NOT NULL,
        ALTER COLUMN "email_verifie_at" SET NOT NULL
    `);
  }
}
