CREATE TABLE "extension_posts" (
	"user_id" uuid NOT NULL,
	"request_id" uuid NOT NULL,
	"comment_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "extension_posts_user_id_request_id_pk" PRIMARY KEY("user_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "extension_posts" ADD CONSTRAINT "extension_posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;