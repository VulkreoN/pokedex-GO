CREATE TABLE "pvp_battle_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"league" text NOT NULL,
	"format" text NOT NULL,
	"team_a" jsonb NOT NULL,
	"team_b" jsonb NOT NULL,
	"winner" integer,
	"source" text DEFAULT 'manual' NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pvp_battle_logs" ADD CONSTRAINT "pvp_battle_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "pvp_battle_logs_user_idx" ON "pvp_battle_logs" USING btree ("user_id");
--> statement-breakpoint
CREATE INDEX "pvp_battle_logs_league_created_idx" ON "pvp_battle_logs" USING btree ("league","created_at");
