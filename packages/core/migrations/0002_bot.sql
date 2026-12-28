ALTER TABLE "commands" DROP CONSTRAINT "comment_commands_are_complete";--> statement-breakpoint
ALTER TABLE "commands" ALTER COLUMN "total" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "tips" ADD COLUMN "error_limit" numeric(39, 0);--> statement-breakpoint
ALTER TABLE "tips" ADD COLUMN "error_left" numeric(39, 0);--> statement-breakpoint
CREATE INDEX "commands_repo_id_thread_number_index" ON "commands" USING btree ("repo_id","thread_number");--> statement-breakpoint
CREATE INDEX "tips_command_id_index" ON "tips" USING btree ("command_id");--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "only_refused_commands_lack_a_total" CHECK ("commands"."error_code" is not null or ("commands"."total" is not null and ("commands"."source" <> 'comment' or "commands"."target" is not null)));--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "comment_commands_are_complete" CHECK ("commands"."source" <> 'comment' or num_nulls("commands"."comment_id", "commands"."command_index", "commands"."tipper_user_id") = 0);