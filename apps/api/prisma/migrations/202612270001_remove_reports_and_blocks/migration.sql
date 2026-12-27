-- Remove unused chat_reports and user_blocks tables per updated business requirements.
-- Mark the legacy 'demo' match row COMPLETED so new matches use real UUID match IDs
-- while preserving all historical balls, innings, predictions, and chat records.

DROP TABLE IF EXISTS "chat_reports";
DROP TABLE IF EXISTS "user_blocks";

UPDATE "matches"
SET "status" = 'COMPLETED'
WHERE "id" = 'demo' AND "status" = 'LIVE';
