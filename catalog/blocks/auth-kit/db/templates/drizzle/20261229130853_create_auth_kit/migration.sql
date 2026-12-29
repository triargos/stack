CREATE TABLE "effect_persistence" (
	"store_id" text,
	"id" text,
	"value" text NOT NULL,
	"expires" bigint,
	CONSTRAINT "effect_persistence_pkey" PRIMARY KEY("store_id","id")
);
--> statement-breakpoint
CREATE TABLE "rate_limit" (
	"key" text PRIMARY KEY,
	"tokens" double precision NOT NULL,
	"admitted" boolean NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "session" (
	"id" text PRIMARY KEY,
	"token" text NOT NULL CONSTRAINT "session_token_key" UNIQUE,
	"userId" text NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"login" json NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user" (
	"id" text PRIMARY KEY,
	"email" text NOT NULL CONSTRAINT "user_email_key" UNIQUE,
	"emailVerified" boolean NOT NULL,
	"name" text NOT NULL,
	"image" text,
	"createdAt" timestamp with time zone NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "effect_persistence_expires_idx" ON "effect_persistence" ("expires") WHERE expires is not null;--> statement-breakpoint
CREATE INDEX "rate_limit_expires_at_index" ON "rate_limit" ("expires_at");--> statement-breakpoint
CREATE INDEX "session_user_id_index" ON "session" ("userId");--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_user_id_fkey" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE;