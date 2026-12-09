-- Day 3/4: business dashboard, live human handover, usage tracking and widget settings.
-- Additive only: existing rows and columns are preserved.

-- Businesses can be active, inactive (self-service) or suspended (platform action).
ALTER TABLE businesses DROP CONSTRAINT businesses_status_check;
ALTER TABLE businesses ADD CONSTRAINT businesses_status_check
  CHECK (status IN ('active', 'inactive', 'suspended'));
ALTER TABLE businesses ADD COLUMN contact_email text;
ALTER TABLE businesses ADD COLUMN website text;
ALTER TABLE businesses ADD COLUMN suspended_reason text;
ALTER TABLE businesses ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- Users can be disabled without deleting their history.
ALTER TABLE users ADD COLUMN name text;
ALTER TABLE users ADD COLUMN status text NOT NULL DEFAULT 'active'
  CHECK (status IN ('active', 'disabled'));
ALTER TABLE users ADD COLUMN last_login_at timestamptz;

-- Widget presentation settings.
ALTER TABLE widget_configs ADD COLUMN display_name text;
ALTER TABLE widget_configs ADD COLUMN launcher_position text NOT NULL DEFAULT 'bottom-right'
  CHECK (launcher_position IN ('bottom-right', 'bottom-left'));
ALTER TABLE widget_configs ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

-- Conversation management: sorting, unread badges and handover timestamps.
ALTER TABLE conversations ADD COLUMN last_message_at timestamptz;
ALTER TABLE conversations ADD COLUMN admin_unread_count integer NOT NULL DEFAULT 0;
ALTER TABLE conversations ADD COLUMN human_requested_at timestamptz;
ALTER TABLE conversations ADD COLUMN resolved_at timestamptz;
UPDATE conversations c
   SET last_message_at = COALESCE(
         (SELECT max(m.created_at) FROM messages m WHERE m.conversation_id = c.id),
         c.updated_at
       );
ALTER TABLE conversations ALTER COLUMN last_message_at SET DEFAULT now();
UPDATE conversations SET last_message_at = now() WHERE last_message_at IS NULL;
ALTER TABLE conversations ALTER COLUMN last_message_at SET NOT NULL;
CREATE INDEX conversations_business_activity_idx
  ON conversations (business_id, last_message_at DESC);
CREATE INDEX conversations_business_status_idx ON conversations (business_id, status);
CREATE INDEX conversations_assigned_idx ON conversations (assigned_user_id)
  WHERE assigned_user_id IS NOT NULL;

-- Human replies need an author; client message ids make retries idempotent.
ALTER TABLE messages ADD COLUMN sender_user_id uuid REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE messages ADD COLUMN client_message_id text;
ALTER TABLE messages ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb;
CREATE UNIQUE INDEX messages_client_id_unique
  ON messages (conversation_id, client_message_id)
  WHERE client_message_id IS NOT NULL;
CREATE INDEX messages_business_created_idx ON messages (business_id, created_at DESC);
CREATE INDEX messages_role_idx ON messages (business_id, role);

-- Usage tracking: token breakdown, model, estimated vs billed and dedupe per AI message.
ALTER TABLE usage_logs ADD COLUMN model text;
ALTER TABLE usage_logs ADD COLUMN prompt_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE usage_logs ADD COLUMN completion_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE usage_logs ADD COLUMN total_tokens integer NOT NULL DEFAULT 0;
ALTER TABLE usage_logs ADD COLUMN estimated boolean NOT NULL DEFAULT true;
ALTER TABLE usage_logs ADD COLUMN source text NOT NULL DEFAULT 'widget';
ALTER TABLE usage_logs ADD COLUMN conversation_id uuid REFERENCES conversations(id) ON DELETE SET NULL;
ALTER TABLE usage_logs ADD COLUMN message_id uuid REFERENCES messages(id) ON DELETE SET NULL;
UPDATE usage_logs SET total_tokens = tokens WHERE total_tokens = 0;
CREATE UNIQUE INDEX usage_logs_message_unique
  ON usage_logs (message_id) WHERE message_id IS NOT NULL;
CREATE INDEX usage_logs_created_idx ON usage_logs (created_at DESC);
CREATE INDEX usage_logs_conversation_idx ON usage_logs (conversation_id)
  WHERE conversation_id IS NOT NULL;

-- Handover history is queried per conversation in the dashboard.
CREATE INDEX handover_events_conversation_idx
  ON handover_events (conversation_id, created_at DESC);
CREATE INDEX platform_audit_logs_created_idx ON platform_audit_logs (created_at DESC);
