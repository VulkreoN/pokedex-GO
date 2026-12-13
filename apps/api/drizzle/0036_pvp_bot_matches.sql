CREATE TABLE "pvp_bot_matches" (
	"id" text PRIMARY KEY NOT NULL,
	"league" text NOT NULL,
	"format" text NOT NULL,
	"difficulty" text NOT NULL,
	"team_a" jsonb NOT NULL,
	"team_b" jsonb NOT NULL,
	"winner" integer,
	"turns" integer NOT NULL,
	"shields_used_a" integer DEFAULT 0 NOT NULL,
	"shields_used_b" integer DEFAULT 0 NOT NULL,
	"used_wasm" boolean DEFAULT true NOT NULL,
	"hidden_info" boolean DEFAULT false NOT NULL,
	"coach_mode" boolean DEFAULT false NOT NULL,
	"log" text,
	"app_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "pvp_bot_matches_created_idx" ON "pvp_bot_matches" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "pvp_bot_matches_diff_league_idx" ON "pvp_bot_matches" USING btree ("difficulty","league");
