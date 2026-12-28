CREATE TEMP TABLE "author" (
	"id" serial PRIMARY KEY,
	"email" text NOT NULL,
	CONSTRAINT "author_email_key" UNIQUE("email"),
	CONSTRAINT "author_email_at" CHECK ("email" like '%@%')
);
--> statement-breakpoint
CREATE TEMP TABLE "post" (
	"id" serial PRIMARY KEY,
	"slug" text NOT NULL,
	"author_id" integer NOT NULL,
	CONSTRAINT "post_author_fkey" FOREIGN KEY ("author_id") REFERENCES "author"("id")
);
--> statement-breakpoint
CREATE UNIQUE INDEX "post_slug_key" ON "post" ("slug");
