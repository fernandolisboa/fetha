CREATE TABLE "relative_strength_rankings" (
	"session" date PRIMARY KEY NOT NULL,
	"reading" jsonb NOT NULL,
	"engine_version" text NOT NULL,
	"computed_at" timestamp with time zone DEFAULT now() NOT NULL
);
