import { MigrationInterface, QueryRunner } from 'typeorm';

/** Commandes figées et leurs lignes (DATA-MODEL.md), lues par l'historique US-050. */
export class CreateOrders1797465600000 implements MigrationInterface {
  name = 'CreateOrders1797465600000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "order_status" AS ENUM ('PENDING_PAYMENT', 'PAID', 'PREPARING', 'SHIPPED', 'DELIVERED', 'CANCELLED')`,
    );
    await queryRunner.query(
      `CREATE TYPE "order_cancellation_reason" AS ENUM ('PAYMENT_EXPIRED', 'CUSTOMER', 'ADMIN')`,
    );
    await queryRunner.query(
      `CREATE TYPE "order_product_type" AS ENUM ('TEA', 'COFFEE', 'CBD', 'BOX', 'ADVENT_CALENDAR', 'ACCESSORY')`,
    );
    await queryRunner.query(`CREATE TABLE "orders" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "created_at" timestamptz NOT NULL DEFAULT now(),
      "updated_at" timestamptz NOT NULL DEFAULT now(),
      "number" varchar(20) NOT NULL,
      "utilisateur_id" uuid NOT NULL,
      "status" "order_status" NOT NULL,
      "currency" char(3) NOT NULL DEFAULT 'EUR',
      "items_total_cents" int NOT NULL,
      "discount_cents" int NOT NULL DEFAULT 0,
      "shipping_cents" int NOT NULL,
      "total_cents" int NOT NULL,
      "vat_breakdown" jsonb NOT NULL,
      "shipping_address" jsonb NOT NULL,
      "shipping_method_code" varchar(30) NOT NULL,
      "shipping_method_name" varchar(100) NOT NULL,
      "age_declared_at" timestamptz,
      "reservation_expires_at" timestamptz NOT NULL,
      "paid_at" timestamptz,
      "cancelled_at" timestamptz,
      "cancellation_reason" "order_cancellation_reason",
      "refunded_cents" int NOT NULL DEFAULT 0,
      CONSTRAINT "PK_orders" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_orders_number" UNIQUE ("number"),
      CONSTRAINT "FK_orders_utilisateur" FOREIGN KEY ("utilisateur_id") REFERENCES "utilisateurs"("id") ON DELETE RESTRICT,
      CONSTRAINT "CHK_orders_currency" CHECK ("currency" = 'EUR'),
      CONSTRAINT "CHK_orders_amounts" CHECK ("items_total_cents" >= 0 AND "discount_cents" >= 0 AND "shipping_cents" >= 0),
      CONSTRAINT "CHK_orders_total" CHECK ("total_cents" = "items_total_cents" - "discount_cents" + "shipping_cents"),
      CONSTRAINT "CHK_orders_refunded" CHECK ("refunded_cents" >= 0 AND "refunded_cents" <= "total_cents")
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_orders_utilisateur_created" ON "orders" ("utilisateur_id", "created_at" DESC, "id" DESC)',
    );
    await queryRunner.query(`CREATE TABLE "order_items" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(),
      "order_id" uuid NOT NULL,
      "line_number" int NOT NULL,
      "format_id" uuid,
      "product_name" varchar(200) NOT NULL,
      "variant_label" varchar(100) NOT NULL,
      "sku" varchar(40) NOT NULL,
      "product_type" "order_product_type" NOT NULL,
      "unit_price_cents" int NOT NULL,
      "vat_rate_bps" int NOT NULL,
      "quantity" int NOT NULL,
      "line_total_cents" int NOT NULL,
      "age_restricted" boolean NOT NULL DEFAULT false,
      "components" jsonb,
      "image_url" text,
      CONSTRAINT "PK_order_items" PRIMARY KEY ("id"),
      CONSTRAINT "UQ_order_items_line" UNIQUE ("order_id", "line_number"),
      CONSTRAINT "FK_order_items_order" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE,
      CONSTRAINT "FK_order_items_format" FOREIGN KEY ("format_id") REFERENCES "product_formats"("id") ON DELETE SET NULL,
      CONSTRAINT "CHK_order_items_quantity" CHECK ("quantity" > 0),
      CONSTRAINT "CHK_order_items_amounts" CHECK ("unit_price_cents" >= 0 AND "vat_rate_bps" >= 0),
      CONSTRAINT "CHK_order_items_line_total" CHECK ("line_total_cents" = "unit_price_cents" * "quantity")
    )`);
    await queryRunner.query(
      'CREATE INDEX "IDX_order_items_format" ON "order_items" ("format_id")',
    );
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "order_items"');
    await queryRunner.query('DROP TABLE "orders"');
    await queryRunner.query('DROP TYPE "order_product_type"');
    await queryRunner.query('DROP TYPE "order_cancellation_reason"');
    await queryRunner.query('DROP TYPE "order_status"');
  }
}
