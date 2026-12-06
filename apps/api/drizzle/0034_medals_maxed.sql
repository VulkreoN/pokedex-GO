-- Set by an admin: the account shows every medal (Pokédex and secret) at its top. Replaces the hard-coded list.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "medals_maxed" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "medals_reset_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "users" SET "medals_maxed" = true WHERE lower("username") = 'vulk';
