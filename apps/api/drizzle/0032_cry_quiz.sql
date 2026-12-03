-- Best score per player and mode ('qcm' | 'expert') for the secret Pokémon Cry Quiz.
CREATE TABLE IF NOT EXISTS "cry_quiz_scores" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "mode" text NOT NULL,
  "best_score" integer NOT NULL DEFAULT 0,
  "games_played" integer NOT NULL DEFAULT 1,
  "achieved_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "cry_quiz_scores_user_id_mode_pk" PRIMARY KEY("user_id","mode")
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "cry_quiz_scores_mode_best_idx" ON "cry_quiz_scores" ("mode", "best_score" DESC, "achieved_at" ASC);
