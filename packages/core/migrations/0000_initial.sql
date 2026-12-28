CREATE TYPE "public"."command_source" AS ENUM('comment', 'web', 'qr');--> statement-breakpoint
CREATE TYPE "public"."network" AS ENUM('testnet', 'mainnet');--> statement-breakpoint
CREATE TYPE "public"."session_kind" AS ENUM('web', 'extension');--> statement-breakpoint
CREATE TYPE "public"."submission_status" AS ENUM('pending', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."tip_state" AS ENUM('received', 'verifying', 'awaiting_tab', 'awaiting_merge', 'awaiting_signature', 'awaiting_deposit', 'submitting', 'held', 'paid', 'refunded', 'failed', 'rejected', 'cancelled');--> statement-breakpoint
CREATE TABLE "chain_events" (
	"network" "network" NOT NULL,
	"event_id" text NOT NULL,
	"ledger" integer NOT NULL,
	"type" text NOT NULL,
	"data" jsonb NOT NULL,
	CONSTRAINT "chain_events_network_event_id_pk" PRIMARY KEY("network","event_id")
);
--> statement-breakpoint
CREATE TABLE "commands" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"source" "command_source" NOT NULL,
	"comment_id" bigint,
	"command_index" integer,
	"repo_id" uuid NOT NULL,
	"thread_number" integer NOT NULL,
	"currency" text NOT NULL,
	"total" numeric(39, 0) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "commands_network_commentId_commandIndex_unique" UNIQUE("network","comment_id","command_index"),
	CONSTRAINT "comment_commands_have_a_position" CHECK ("commands"."source" <> 'comment' or ("commands"."comment_id" is not null and "commands"."command_index" is not null))
);
--> statement-breakpoint
CREATE TABLE "cursors" (
	"network" "network" NOT NULL,
	"stream" text NOT NULL,
	"position" text NOT NULL,
	CONSTRAINT "cursors_network_stream_pk" PRIMARY KEY("network","stream")
);
--> statement-breakpoint
CREATE TABLE "deposit_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"tip_id" uuid NOT NULL,
	"memo" text NOT NULL,
	"expected_amount" numeric(39, 0) NOT NULL,
	"refund_address" text,
	"shown_until" timestamp with time zone NOT NULL,
	CONSTRAINT "deposit_requests_network_memo_unique" UNIQUE("network","memo")
);
--> statement-breakpoint
CREATE TABLE "deposits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"operation_id" text NOT NULL,
	"memo" text,
	"currency" text NOT NULL,
	"amount" numeric(39, 0) NOT NULL,
	"from_address" text NOT NULL,
	"matched_tip_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "deposits_network_operationId_unique" UNIQUE("network","operation_id")
);
--> statement-breakpoint
CREATE TABLE "installations" (
	"github_installation_id" bigint PRIMARY KEY NOT NULL,
	"account_login" text NOT NULL,
	"suspended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "jobs_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"payload" jsonb NOT NULL,
	"run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_error" text
);
--> statement-breakpoint
CREATE TABLE "repos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"github_repo_id" bigint NOT NULL,
	"installation_id" bigint,
	"owner" text NOT NULL,
	"name" text NOT NULL,
	"is_private" boolean NOT NULL,
	"network" "network" DEFAULT 'testnet' NOT NULL,
	"default_currency" text DEFAULT 'XLM' NOT NULL,
	CONSTRAINT "repos_githubRepoId_unique" UNIQUE("github_repo_id")
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "session_kind" NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sponsorships" (
	"network" "network" NOT NULL,
	"github_id" bigint NOT NULL,
	"address" text NOT NULL,
	"tx_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sponsorships_network_github_id_pk" PRIMARY KEY("network","github_id")
);
--> statement-breakpoint
CREATE TABLE "submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"kind" text NOT NULL,
	"tx_hash" text NOT NULL,
	"envelope" text NOT NULL,
	"valid_until" timestamp with time zone NOT NULL,
	"status" "submission_status" DEFAULT 'pending' NOT NULL,
	"ledger" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "submissions_network_txHash_unique" UNIQUE("network","tx_hash")
);
--> statement-breakpoint
CREATE TABLE "tabs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"user_id" uuid NOT NULL,
	"owner_address" text NOT NULL,
	"currency" text NOT NULL,
	"remaining" numeric(39, 0) NOT NULL,
	"per_tip_cap" numeric(39, 0),
	"daily_cap" numeric(39, 0),
	"live_until_ledger" integer NOT NULL,
	"closed_at" timestamp with time zone,
	CONSTRAINT "tabs_network_ownerAddress_currency_unique" UNIQUE("network","owner_address","currency")
);
--> statement-breakpoint
CREATE TABLE "thread_comments" (
	"repo_id" uuid NOT NULL,
	"thread_number" integer NOT NULL,
	"github_comment_id" bigint NOT NULL,
	CONSTRAINT "thread_comments_repo_id_thread_number_pk" PRIMARY KEY("repo_id","thread_number")
);
--> statement-breakpoint
CREATE TABLE "tip_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "tip_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"tip_id" uuid NOT NULL,
	"from_state" "tip_state",
	"to_state" "tip_state" NOT NULL,
	"detail" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tips" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" "network" NOT NULL,
	"chain_tip_id" text,
	"command_id" uuid NOT NULL,
	"submission_id" uuid,
	"tipper_user_id" uuid,
	"hidden" boolean DEFAULT false NOT NULL,
	"receiver_github_id" bigint NOT NULL,
	"amount" numeric(39, 0) NOT NULL,
	"usd_cents" bigint,
	"reason" text,
	"state" "tip_state" NOT NULL,
	"error_code" text,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tips_network_chainTipId_unique" UNIQUE("network","chain_tip_id"),
	CONSTRAINT "tip_amount_is_positive" CHECK ("tips"."amount" > 0),
	CONSTRAINT "hidden_tips_store_no_tipper" CHECK (not "tips"."hidden" or "tips"."tipper_user_id" is null)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"github_id" bigint NOT NULL,
	"login" text NOT NULL,
	"avatar_url" text,
	"github_created_at" timestamp with time zone,
	"github_token_encrypted" text,
	"github_refresh_token_encrypted" text,
	"github_token_expires_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "users_githubId_unique" UNIQUE("github_id")
);
--> statement-breakpoint
CREATE TABLE "wallet_links" (
	"network" "network" NOT NULL,
	"github_id" bigint NOT NULL,
	"address" text NOT NULL,
	"relink_address" text,
	"relink_ready_at" timestamp with time zone,
	CONSTRAINT "wallet_links_network_github_id_pk" PRIMARY KEY("network","github_id")
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"delivery_id" text PRIMARY KEY NOT NULL,
	"event" text NOT NULL,
	"payload" jsonb NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "worker_heartbeats" (
	"worker" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "commands" ADD CONSTRAINT "commands_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposit_requests" ADD CONSTRAINT "deposit_requests_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "deposits" ADD CONSTRAINT "deposits_matched_tip_id_tips_id_fk" FOREIGN KEY ("matched_tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repos" ADD CONSTRAINT "repos_installation_id_installations_github_installation_id_fk" FOREIGN KEY ("installation_id") REFERENCES "public"."installations"("github_installation_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tabs" ADD CONSTRAINT "tabs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "thread_comments" ADD CONSTRAINT "thread_comments_repo_id_repos_id_fk" FOREIGN KEY ("repo_id") REFERENCES "public"."repos"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tip_events" ADD CONSTRAINT "tip_events_tip_id_tips_id_fk" FOREIGN KEY ("tip_id") REFERENCES "public"."tips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_command_id_commands_id_fk" FOREIGN KEY ("command_id") REFERENCES "public"."commands"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_submission_id_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tips" ADD CONSTRAINT "tips_tipper_user_id_users_id_fk" FOREIGN KEY ("tipper_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "jobs_run_at_index" ON "jobs" USING btree ("run_at");--> statement-breakpoint
CREATE INDEX "tip_events_tip_id_index" ON "tip_events" USING btree ("tip_id");--> statement-breakpoint
CREATE INDEX "tips_network_state_created_at_index" ON "tips" USING btree ("network","state","created_at");--> statement-breakpoint
CREATE INDEX "tips_network_receiver_github_id_index" ON "tips" USING btree ("network","receiver_github_id");