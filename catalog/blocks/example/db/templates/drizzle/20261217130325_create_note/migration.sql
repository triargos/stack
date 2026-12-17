CREATE TABLE "note" (
	"id" text PRIMARY KEY,
	"text" text NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL
);
