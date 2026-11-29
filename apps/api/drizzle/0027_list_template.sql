-- A collection made from a template keeps up with new releases: the template, its tags, the Pokémon already brought.
ALTER TABLE "lists" ADD COLUMN IF NOT EXISTS "template" jsonb;
