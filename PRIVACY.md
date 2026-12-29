# Privacy Policy — CRSIE AutoDM

**Effective Date:** December 29, 2026  
**Developer / Operator:** Ramesh — CRSIE Tech ([https://crsie.com/](https://crsie.com/))  
**Contact:** `privacy@crsie.com`

## 1. Overview

**CRSIE AutoDM** is a self-hosted, open-source Instagram comment-to-DM automation platform running on Cloudflare Workers, D1, KV, and Queues using the official Meta / Instagram Graph APIs.

## 2. Data Collected & Processed

- **Workspace User Data:** Email address, display name, and salted PBKDF2-SHA256 password hash.
- **Connected Instagram Professional Accounts:** Instagram Account ID, username, name, profile picture URL, media metadata, and AES-256-GCM encrypted OAuth access tokens.
- **Webhook & Messaging Events:** Comment IDs, media IDs, comment text, commenter Instagram-Scoped IDs (IGSIDs) and usernames, inbound DMs, and quick-reply/postback payloads for explicitly connected accounts.
- **Link Click Analytics:** Click timestamps, SHA-256 hashed IP addresses (raw IPs are never stored), user-agent, and referrer headers on tracked redirect links.

## 3. Purpose & Platform Compliance

Data is processed solely to deliver user-configured comment-to-DM private replies, optional public comment replies, 24-hour window Inbox messaging, and aggregate campaign analytics. CRSIE AutoDM never sells Meta Platform Data, never scrapes Instagram, and never bypasses Meta App Review or messaging window rules.

## 4. Data Retention & Deletion

- Expired user sessions are automatically purged by the scheduled Cron Trigger.
- Webhook event payloads are automatically purged after 30 days and audit logs after 90 days.
- Disconnecting an Instagram account immediately removes its encrypted token and cascades deletion of associated campaigns, contacts, comments, conversations, messages, and jobs. See [DATA_DELETION.md](./DATA_DELETION.md).
