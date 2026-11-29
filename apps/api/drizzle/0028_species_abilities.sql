-- Managers: what the game lets a species be (Lucky, Shadow, Dynamax) when the game master lags behind.
ALTER TABLE "variant_overrides" ADD COLUMN IF NOT EXISTS "abilities" jsonb;
