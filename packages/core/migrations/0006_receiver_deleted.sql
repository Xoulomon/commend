ALTER TABLE "tips" ADD COLUMN "receiver_deleted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Every receiver has a row in "users" until they delete their account.
UPDATE "tips" SET "receiver_deleted" = true WHERE NOT EXISTS (SELECT FROM "users" WHERE "users"."github_id" = "tips"."receiver_github_id");--> statement-breakpoint
-- Deleting an account used to leave the notes on tips sent from the website.
UPDATE "commands" SET "note" = NULL WHERE "note" IS NOT NULL AND EXISTS (SELECT FROM "tips" JOIN "users" ON "users"."id" = "tips"."tipper_user_id" WHERE "tips"."command_id" = "commands"."id" AND "users"."deleted_at" IS NOT NULL);
