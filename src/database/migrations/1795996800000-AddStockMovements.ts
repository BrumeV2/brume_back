import { MigrationInterface, QueryRunner } from 'typeorm';

// US-005 : historique des mouvements de stock (ajustements back-office et stock initial)
export class AddStockMovements1795996800000 implements MigrationInterface {
  name = 'AddStockMovements1795996800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."stock_movements_type_enum" AS ENUM('INITIAL', 'ADJUSTMENT')`,
    );
    await queryRunner.query(
      `CREATE TABLE "stock_movements" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "formatId" uuid NOT NULL, "type" "public"."stock_movements_type_enum" NOT NULL, "delta" integer NOT NULL, "stockAfter" integer NOT NULL, "reason" character varying(200), "userId" uuid, CONSTRAINT "CHK_stock_movements_delta" CHECK ("delta" <> 0), CONSTRAINT "CHK_stock_movements_stock_after" CHECK ("stockAfter" >= 0), CONSTRAINT "CHK_stock_movements_reason" CHECK ("type" <> 'ADJUSTMENT' OR "reason" IS NOT NULL), CONSTRAINT "PK_stock_movements" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_stock_movements_format_created" ON "stock_movements" ("formatId", "created_at")`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_movements" ADD CONSTRAINT "FK_stock_movements_format" FOREIGN KEY ("formatId") REFERENCES "product_formats"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_movements" ADD CONSTRAINT "FK_stock_movements_user" FOREIGN KEY ("userId") REFERENCES "utilisateurs"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "stock_movements" DROP CONSTRAINT "FK_stock_movements_user"`,
    );
    await queryRunner.query(
      `ALTER TABLE "stock_movements" DROP CONSTRAINT "FK_stock_movements_format"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_stock_movements_format_created"`,
    );
    await queryRunner.query(`DROP TABLE "stock_movements"`);
    await queryRunner.query(`DROP TYPE "public"."stock_movements_type_enum"`);
  }
}
