-- Demo/development sample accounts applied automatically via Prisma migrations.
-- SECURITY NOTE: Rotate or disable these demo credentials before any production deployment.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

INSERT INTO "users" ("id", "normalized_email", "password_hash", "name", "role", "created_at", "updated_at")
VALUES
  (
    '00000000-0000-4000-8000-000000000001',
    'admin@crcibuzz.demo',
    crypt('AdminDemo123!', gen_salt('bf', 10)),
    'Demo Admin',
    'ADMIN',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    '00000000-0000-4000-8000-000000000002',
    'fan1@crcibuzz.demo',
    crypt('FanDemo123!', gen_salt('bf', 10)),
    'Aarav Fan',
    'FAN',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  ),
  (
    '00000000-0000-4000-8000-000000000003',
    'fan2@crcibuzz.demo',
    crypt('FanDemo123!', gen_salt('bf', 10)),
    'Diya Fan',
    'FAN',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
  )
ON CONFLICT ("normalized_email") DO NOTHING;
