-- The managers' own corrections of what the sources say: texts (or sentence models) -> French, Pokémon pictures -> variants.
CREATE TABLE IF NOT EXISTS "house_fixes" (
  "kind" text NOT NULL,
  "source" text NOT NULL,
  "event_id" text DEFAULT '' NOT NULL,
  "value" text NOT NULL,
  "updated_by" text REFERENCES "users"("id") ON DELETE SET NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "house_fixes_kind_source_event_id_pk" PRIMARY KEY("kind","source","event_id")
);
