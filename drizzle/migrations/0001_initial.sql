-- CRSIE AutoDM Initial D1 Migration
-- Preserves atomic unique constraints to prevent duplicate comment processing and duplicate DMs.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  password_hash TEXT NOT NULL,
  is_super_admin INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users (email);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sessions_token_hash_unique ON sessions (token_hash);
CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON sessions (user_id);

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  poll_interval_minutes INTEGER NOT NULL DEFAULT 30,
  polling_enabled INTEGER NOT NULL DEFAULT 0,
  daily_dm_limit INTEGER NOT NULL DEFAULT 500,
  hourly_dm_limit INTEGER NOT NULL DEFAULT 150,
  daily_api_call_limit INTEGER NOT NULL DEFAULT 2000,
  usage_date TEXT NOT NULL,
  dms_sent_today INTEGER NOT NULL DEFAULT 0,
  api_calls_today INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workspaces_slug_unique ON workspaces (slug);
CREATE INDEX IF NOT EXISTS workspaces_owner_id_idx ON workspaces (owner_id);

CREATE TABLE IF NOT EXISTS workspace_members (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'OWNER',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workspace_members_ws_user_unique ON workspace_members (workspace_id, user_id);
CREATE INDEX IF NOT EXISTS workspace_members_user_id_idx ON workspace_members (user_id);

CREATE TABLE IF NOT EXISTS instagram_accounts (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_id TEXT NOT NULL,
  username TEXT NOT NULL,
  name TEXT,
  profile_picture_url TEXT,
  account_type TEXT,
  encrypted_access_token TEXT NOT NULL,
  token_expires_at INTEGER,
  token_status TEXT NOT NULL DEFAULT 'VALID',
  webhook_subscribed INTEGER NOT NULL DEFAULT 0,
  follow_verification_supported INTEGER NOT NULL DEFAULT 1,
  last_polled_at INTEGER,
  last_error TEXT,
  connected_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS instagram_accounts_ig_id_unique ON instagram_accounts (instagram_id);
CREATE INDEX IF NOT EXISTS instagram_accounts_ws_idx ON instagram_accounts (workspace_id);
CREATE INDEX IF NOT EXISTS instagram_accounts_expiry_idx ON instagram_accounts (token_expires_at);

CREATE TABLE IF NOT EXISTS campaigns (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  goal TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  trigger_type TEXT NOT NULL DEFAULT 'SPECIFIC_POST',
  post_id TEXT NOT NULL,
  post_url TEXT,
  post_thumbnail_url TEXT,
  post_caption TEXT,
  match_mode TEXT NOT NULL DEFAULT 'EXACT',
  case_sensitive INTEGER NOT NULL DEFAULT 0,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  public_reply_enabled INTEGER NOT NULL DEFAULT 0,
  public_reply_templates_json TEXT NOT NULL DEFAULT '[]',
  dm_message TEXT NOT NULL,
  follow_verification_enabled INTEGER NOT NULL DEFAULT 0,
  follow_prompt_message TEXT,
  report_share_slug TEXT,
  report_share_enabled INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS campaigns_report_slug_unique ON campaigns (report_share_slug);
CREATE INDEX IF NOT EXISTS campaigns_ws_idx ON campaigns (workspace_id);
CREATE INDEX IF NOT EXISTS campaigns_ig_acc_idx ON campaigns (instagram_account_id);
CREATE INDEX IF NOT EXISTS campaigns_post_idx ON campaigns (post_id);
CREATE INDEX IF NOT EXISTS campaigns_status_idx ON campaigns (status);

CREATE TABLE IF NOT EXISTS triggers (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  trigger_kind TEXT NOT NULL DEFAULT 'COMMENT',
  post_id TEXT NOT NULL,
  match_mode TEXT NOT NULL DEFAULT 'EXACT',
  case_sensitive INTEGER NOT NULL DEFAULT 0,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  exclude_keywords_json TEXT NOT NULL DEFAULT '[]',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS triggers_campaign_idx ON triggers (campaign_id);
CREATE INDEX IF NOT EXISTS triggers_ig_post_idx ON triggers (instagram_account_id, post_id);

CREATE TABLE IF NOT EXISTS workflow_nodes (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  node_key TEXT NOT NULL,
  node_type TEXT NOT NULL,
  label TEXT NOT NULL,
  position_x REAL NOT NULL DEFAULT 0,
  position_y REAL NOT NULL DEFAULT 0,
  config_json TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_nodes_campaign_key_unique ON workflow_nodes (campaign_id, node_key);
CREATE INDEX IF NOT EXISTS workflow_nodes_ws_idx ON workflow_nodes (workspace_id);

CREATE TABLE IF NOT EXISTS workflow_edges (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  source_node_key TEXT NOT NULL,
  target_node_key TEXT NOT NULL,
  source_handle TEXT NOT NULL DEFAULT 'default',
  label TEXT,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS workflow_edges_unique ON workflow_edges (campaign_id, source_node_key, target_node_key, source_handle);
CREATE INDEX IF NOT EXISTS workflow_edges_campaign_idx ON workflow_edges (campaign_id);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  igsid TEXT NOT NULL,
  username TEXT,
  name TEXT,
  is_follower INTEGER,
  follow_checked_at INTEGER,
  last_interaction_at INTEGER NOT NULL,
  last_inbound_dm_at INTEGER,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS contacts_account_igsid_unique ON contacts (instagram_account_id, igsid);
CREATE INDEX IF NOT EXISTS contacts_ws_idx ON contacts (workspace_id);
CREATE INDEX IF NOT EXISTS contacts_username_idx ON contacts (username);

CREATE TABLE IF NOT EXISTS comments (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  comment_id TEXT NOT NULL,
  media_id TEXT NOT NULL,
  commenter_igsid TEXT NOT NULL,
  commenter_username TEXT,
  comment_text TEXT NOT NULL,
  matched_keyword TEXT,
  public_reply_status TEXT NOT NULL DEFAULT 'NONE',
  public_reply_id TEXT,
  source TEXT NOT NULL DEFAULT 'WEBHOOK',
  commented_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS comments_account_comment_unique ON comments (instagram_account_id, comment_id);
CREATE INDEX IF NOT EXISTS comments_ws_idx ON comments (workspace_id);
CREATE INDEX IF NOT EXISTS comments_campaign_idx ON comments (campaign_id);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  contact_id TEXT NOT NULL REFERENCES contacts(id) ON DELETE CASCADE,
  ig_conversation_id TEXT,
  last_message_preview TEXT,
  last_message_at INTEGER NOT NULL,
  window_expires_at INTEGER,
  unread_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS conversations_account_contact_unique ON conversations (instagram_account_id, contact_id);
CREATE INDEX IF NOT EXISTS conversations_ws_last_msg_idx ON conversations (workspace_id, last_message_at);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  comment_id TEXT,
  ig_message_id TEXT,
  direction TEXT NOT NULL,
  message_type TEXT NOT NULL,
  body TEXT NOT NULL,
  payload_json TEXT,
  status TEXT NOT NULL DEFAULT 'QUEUED',
  error_code TEXT,
  error_message TEXT,
  sent_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS messages_campaign_comment_type_unique
  ON messages (campaign_id, comment_id, message_type)
  WHERE comment_id IS NOT NULL AND campaign_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS messages_account_ig_msg_unique
  ON messages (instagram_account_id, ig_message_id)
  WHERE ig_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS messages_ws_status_idx ON messages (workspace_id, status);

CREATE TABLE IF NOT EXISTS delivery_jobs (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  instagram_account_id TEXT NOT NULL REFERENCES instagram_accounts(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  contact_id TEXT REFERENCES contacts(id) ON DELETE SET NULL,
  comment_id TEXT,
  idempotency_key TEXT NOT NULL,
  job_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  next_run_at INTEGER,
  last_error TEXT,
  ambiguous_response INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS delivery_jobs_idempotency_unique ON delivery_jobs (idempotency_key);
CREATE INDEX IF NOT EXISTS delivery_jobs_ws_status_idx ON delivery_jobs (workspace_id, status);
CREATE INDEX IF NOT EXISTS delivery_jobs_next_run_idx ON delivery_jobs (status, next_run_at);

CREATE TABLE IF NOT EXISTS tracked_links (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  slug TEXT NOT NULL,
  label TEXT,
  link_type TEXT NOT NULL DEFAULT 'WEBSITE',
  destination_url TEXT NOT NULL,
  click_count INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS tracked_links_slug_unique ON tracked_links (slug);
CREATE INDEX IF NOT EXISTS tracked_links_ws_idx ON tracked_links (workspace_id);
CREATE INDEX IF NOT EXISTS tracked_links_campaign_idx ON tracked_links (campaign_id);

CREATE TABLE IF NOT EXISTS link_clicks (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  tracked_link_id TEXT NOT NULL REFERENCES tracked_links(id) ON DELETE CASCADE,
  campaign_id TEXT REFERENCES campaigns(id) ON DELETE SET NULL,
  instagram_account_id TEXT REFERENCES instagram_accounts(id) ON DELETE SET NULL,
  ip_hash TEXT,
  user_agent TEXT,
  referrer TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS link_clicks_ws_created_idx ON link_clicks (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS link_clicks_link_idx ON link_clicks (tracked_link_id);

CREATE TABLE IF NOT EXISTS message_templates (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  keywords_json TEXT NOT NULL DEFAULT '[]',
  match_mode TEXT NOT NULL DEFAULT 'EXACT',
  dm_message TEXT NOT NULL,
  public_reply_text TEXT,
  buttons_json TEXT NOT NULL DEFAULT '[]',
  quick_replies_json TEXT NOT NULL DEFAULT '[]',
  workflow_graph_json TEXT,
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS message_templates_slug_unique ON message_templates (slug);
CREATE INDEX IF NOT EXISTS message_templates_ws_idx ON message_templates (workspace_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  object_type TEXT,
  event_hash TEXT,
  payload_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'PENDING',
  error_message TEXT,
  created_at INTEGER NOT NULL,
  processed_at INTEGER
);
CREATE INDEX IF NOT EXISTS webhook_events_ws_status_idx ON webhook_events (workspace_id, status);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY NOT NULL,
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  category TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'INFO',
  action TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata_json TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS audit_logs_ws_created_idx ON audit_logs (workspace_id, created_at);
CREATE INDEX IF NOT EXISTS audit_logs_category_idx ON audit_logs (category, level);
