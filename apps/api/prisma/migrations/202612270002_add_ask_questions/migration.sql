-- Persist Ask the Match chatbot Q&A history linked to real match_id, cycle_id, and user_id.
CREATE TABLE IF NOT EXISTS "ask_questions" (
  "id" TEXT NOT NULL,
  "match_id" TEXT NOT NULL,
  "cycle_id" TEXT,
  "user_id" TEXT NOT NULL,
  "question" TEXT NOT NULL,
  "answer" TEXT NOT NULL,
  "grounded" BOOLEAN NOT NULL DEFAULT true,
  "source" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ask_questions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ask_questions_match_id_user_id_created_at_idx"
  ON "ask_questions"("match_id", "user_id", "created_at");

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_questions_match_id_fkey'
  ) THEN
    ALTER TABLE "ask_questions"
      ADD CONSTRAINT "ask_questions_match_id_fkey"
      FOREIGN KEY ("match_id") REFERENCES "matches"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ask_questions_user_id_fkey'
  ) THEN
    ALTER TABLE "ask_questions"
      ADD CONSTRAINT "ask_questions_user_id_fkey"
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
