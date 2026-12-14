-- Migration: Add unique indexes to the conversations table to prevent thread splitting.
-- Run this migration BEFORE deploying the application code that relies on these indexes.
-- The data-cleanup steps (dedup) are included here so the indexes can be created
-- on a database that may still contain legacy duplicate rows.
--
-- This migration is idempotent — safe to run multiple times.

-- -----------------------------------------------------------------------
-- Step 1: Deduplicate non-null ourNumber rows
-- Keep the most-recent conversation for each (org, phone, ourNumber) group.
-- Messages from duplicates are reassigned to the winner; duplicates deleted.
-- -----------------------------------------------------------------------
DO $$
DECLARE
  winner_id  UUID;
  loser_id   UUID;
  dup RECORD;
BEGIN
  FOR dup IN
    SELECT
      organization_id,
      phone_number,
      our_number,
      array_agg(id ORDER BY last_message_at DESC) AS ids
    FROM conversations
    WHERE our_number IS NOT NULL
    GROUP BY organization_id, phone_number, our_number
    HAVING COUNT(*) > 1
  LOOP
    winner_id := dup.ids[1];
    FOR i IN 2 .. array_length(dup.ids, 1) LOOP
      loser_id := dup.ids[i];
      UPDATE messages
         SET conversation_id = winner_id,
             organization_id = (SELECT organization_id FROM conversations WHERE id = winner_id)
       WHERE conversation_id = loser_id;
      DELETE FROM conversations WHERE id = loser_id;
    END LOOP;
    -- Refresh winner metadata
    UPDATE conversations c
       SET last_message_at = COALESCE(
             (SELECT MAX(timestamp) FROM messages m WHERE m.conversation_id = c.id),
             c.last_message_at),
           last_message_preview = COALESCE(
             (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.timestamp DESC LIMIT 1),
             c.last_message_preview),
           unread_count = (
             SELECT COUNT(*) FROM messages m
              WHERE m.conversation_id = c.id
                AND m.direction = 'inbound'
                AND m.status != 'read'),
           updated_at = NOW()
     WHERE c.id = winner_id;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------
-- Step 2: Merge null-ourNumber rows into the best-matching non-null
-- conversation (most-recent last_message_at) whenever any non-null
-- conversation exists for the same (organization_id, phone_number).
-- -----------------------------------------------------------------------
DO $$
DECLARE
  null_id    UUID;
  winner_id  UUID;
  dup RECORD;
BEGIN
  FOR dup IN
    SELECT
      n.id                AS null_id,
      (
        SELECT id FROM conversations nn
         WHERE nn.organization_id = n.organization_id
           AND nn.phone_number    = n.phone_number
           AND nn.our_number IS NOT NULL
         ORDER BY last_message_at DESC
         LIMIT 1
      )                   AS best_non_null_id
    FROM conversations n
    WHERE n.our_number IS NULL
  LOOP
    CONTINUE WHEN dup.best_non_null_id IS NULL;
    null_id   := dup.null_id;
    winner_id := dup.best_non_null_id;
    UPDATE messages
       SET conversation_id = winner_id,
           organization_id = (SELECT organization_id FROM conversations WHERE id = winner_id)
     WHERE conversation_id = null_id;
    DELETE FROM conversations WHERE id = null_id;
    UPDATE conversations c
       SET last_message_at = COALESCE(
             (SELECT MAX(timestamp) FROM messages m WHERE m.conversation_id = c.id),
             c.last_message_at),
           last_message_preview = COALESCE(
             (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.timestamp DESC LIMIT 1),
             c.last_message_preview),
           unread_count = (
             SELECT COUNT(*) FROM messages m
              WHERE m.conversation_id = c.id
                AND m.direction = 'inbound'
                AND m.status != 'read'),
           updated_at = NOW()
     WHERE c.id = winner_id;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------
-- Step 3: Deduplicate remaining null-ourNumber rows
-- -----------------------------------------------------------------------
DO $$
DECLARE
  winner_id UUID;
  loser_id  UUID;
  dup RECORD;
BEGIN
  FOR dup IN
    SELECT
      organization_id,
      phone_number,
      array_agg(id ORDER BY last_message_at DESC) AS ids
    FROM conversations
    WHERE our_number IS NULL
    GROUP BY organization_id, phone_number
    HAVING COUNT(*) > 1
  LOOP
    winner_id := dup.ids[1];
    FOR i IN 2 .. array_length(dup.ids, 1) LOOP
      loser_id := dup.ids[i];
      UPDATE messages
         SET conversation_id = winner_id,
             organization_id = (SELECT organization_id FROM conversations WHERE id = winner_id)
       WHERE conversation_id = loser_id;
      DELETE FROM conversations WHERE id = loser_id;
    END LOOP;
    UPDATE conversations c
       SET last_message_at = COALESCE(
             (SELECT MAX(timestamp) FROM messages m WHERE m.conversation_id = c.id),
             c.last_message_at),
           last_message_preview = COALESCE(
             (SELECT body FROM messages m WHERE m.conversation_id = c.id ORDER BY m.timestamp DESC LIMIT 1),
             c.last_message_preview),
           unread_count = (
             SELECT COUNT(*) FROM messages m
              WHERE m.conversation_id = c.id
                AND m.direction = 'inbound'
                AND m.status != 'read'),
           updated_at = NOW()
     WHERE c.id = winner_id;
  END LOOP;
END $$;

-- -----------------------------------------------------------------------
-- Step 4: Create partial unique indexes
-- -----------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_org_phone_our_number_idx
  ON conversations (organization_id, phone_number, our_number)
  WHERE our_number IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_org_phone_null_our_number_idx
  ON conversations (organization_id, phone_number)
  WHERE our_number IS NULL;
