-- Players can leave the trainer directory (shown while an admin keeps it on): visible by default.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "directory_visible" boolean DEFAULT true NOT NULL;
