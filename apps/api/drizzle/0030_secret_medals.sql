-- Secret medals: what each player has won (never taken back), and the facts noted as they happen
-- (a day of visit, a catch right after a release, a catch at night, a past event opened).
CREATE TABLE IF NOT EXISTS "user_medals" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "medal" text NOT NULL,
  "tier" integer NOT NULL,
  "value" integer NOT NULL,
  "unlocked_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_medals_user_id_medal_pk" PRIMARY KEY("user_id","medal")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_medal_marks" (
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "kind" text NOT NULL,
  "ref" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "user_medal_marks_user_id_kind_ref_pk" PRIMARY KEY("user_id","kind","ref")
);
