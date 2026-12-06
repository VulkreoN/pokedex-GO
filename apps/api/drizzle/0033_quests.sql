-- Progress of secret multi-step quests (e.g. the Viridian Forest hunt), so it follows the account across devices.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "quests" jsonb DEFAULT '{}'::jsonb NOT NULL;
