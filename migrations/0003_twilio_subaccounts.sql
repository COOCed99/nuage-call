-- Migration: one Twilio subaccount per organization.
-- Idempotent. Run before deploying the code that uses these columns.
ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS api_key_sid TEXT;
ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS api_key_secret TEXT;
ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS texting_registration JSONB;
