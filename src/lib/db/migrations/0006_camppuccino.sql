-- The "Camppuccino" group (kind 'cafe') is created by the Camppuccino sync, not here: migrations
-- run in one transaction, and Postgres can't use an enum value in the transaction that adds it
ALTER TYPE "ulmiversitaet"."category_kind" ADD VALUE 'cafe';--> statement-breakpoint
CREATE TABLE "ulmiversitaet"."camppuccino_openings" (
	"id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "ulmiversitaet"."camppuccino_openings_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 2147483647 START WITH 1 CACHE 1),
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	CONSTRAINT "camppuccino_openings_range_check" CHECK (ends_at > starts_at)
);
--> statement-breakpoint
CREATE INDEX "camppuccino_openings_ends_at_idx" ON "ulmiversitaet"."camppuccino_openings" USING btree ("ends_at");