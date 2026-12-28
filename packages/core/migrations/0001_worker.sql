ALTER TABLE "commands" DROP CONSTRAINT "comment_commands_have_a_position";--> statement-breakpoint
ALTER TABLE "tabs" DROP CONSTRAINT "tabs_user_id_users_id_fk";
--> statement-breakpoint
ALTER TABLE "commands" ADD COLUMN "target" text;--> statement-breakpoint
ALTER TABLE "commands" ADD COLUMN "tipper_user_id" uuid;--> statement-breakpoint
ALTER TABLE "commands" ADD COLUMN "error_code" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "tabs" ADD COLUMN "github_id" bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "commands_tipper_user_id_users_id_fk" FOREIGN KEY ("tipper_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "commands_tipper_user_id_created_at_index" ON "commands" USING btree ("tipper_user_id","created_at");--> statement-breakpoint
ALTER TABLE "tabs" DROP COLUMN "user_id";--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_key_unique" UNIQUE("key");--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "comment_commands_are_complete" CHECK ("commands"."source" <> 'comment' or num_nulls("commands"."comment_id", "commands"."command_index", "commands"."target", "commands"."tipper_user_id") = 0);--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "only_comment_commands_store_a_tipper" CHECK ("commands"."source" = 'comment' or "commands"."tipper_user_id" is null);