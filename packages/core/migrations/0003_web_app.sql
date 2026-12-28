ALTER TYPE "public"."submission_status" ADD VALUE 'prepared' BEFORE 'pending';--> statement-breakpoint
ALTER TABLE "sponsorships" ADD COLUMN "reserve" numeric(39, 0) NOT NULL;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "signer" text;--> statement-breakpoint
ALTER TABLE "submissions" ADD COLUMN "github_id" bigint;