-- Migration: HubSpot public (marketplace) app support.
-- Idempotent. Run before deploying the code that uses these columns.

-- 1. "Sign in with HubSpot" identities
ALTER TYPE auth_provider ADD VALUE IF NOT EXISTS 'hubspot';

-- 2. Portals no longer need their own private-app credentials.
--    NULL client_id/client_secret => use app-level HUBSPOT_CLIENT_ID/SECRET.
ALTER TABLE portals ALTER COLUMN client_id DROP NOT NULL;
ALTER TABLE portals ALTER COLUMN client_secret DROP NOT NULL;
ALTER TABLE portals ADD COLUMN IF NOT EXISTS hub_domain TEXT;
ALTER TABLE portals ADD COLUMN IF NOT EXISTS installed_by_auth_user_id VARCHAR;

-- 3. Link Twilio calls to the engagement HubSpot's calling widget created,
--    so the status callback updates it instead of logging a duplicate call.
ALTER TABLE call_events ADD COLUMN IF NOT EXISTS hubspot_engagement_id TEXT;
