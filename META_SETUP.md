# Meta / Instagram Developer App Setup Guide

CRSIE AutoDM uses **official Meta Graph APIs only** (`graph.instagram.com` and `graph.facebook.com` `v25.0`). Never use unofficial APIs or scraping.

---

## Prerequisites

- A [Meta for Developers](https://developers.facebook.com/) account.
- An Instagram **Professional** account (**Business** or **Creator**). Personal Instagram accounts cannot connect via official APIs.
- A live HTTPS URL for your Cloudflare Worker (e.g., `https://<worker>.<subdomain>.workers.dev`).

---

## Step 1 — Create Your Meta App

1. Open **Meta for Developers → My Apps → Create App**.
2. Choose **Business** / **Manage messaging and content on Instagram**.
3. Open **App settings → Basic**:
   - Copy **App ID** and **App secret** (`FACEBOOK_APP_ID`, `FACEBOOK_APP_SECRET`).
   - Add your compliance URLs (already built into CRSIE AutoDM):
     - **Privacy Policy URL:** `https://<your-domain>/privacy`
     - **Terms of Service URL:** `https://<your-domain>/terms`
     - **User Data Deletion:** Instructions URL `https://<your-domain>/data-deletion` and Callback URL `https://<your-domain>/api/meta/data-deletion`

---

## Step 2 — Choose an Instagram OAuth Flow

### Option A: Instagram API (Unified Login) *(Recommended if you see a Configuration ID)*
1. Go to **Use cases → Instagram → Customize → Instagram API (unified login)**.
2. Copy the **Configuration ID** (`FACEBOOK_CONFIG_ID`).
3. Under **Valid OAuth Redirect URIs**, add and save:
   ```text
   https://<your-domain>/api/instagram/callback
   ```
4. Ensure your linked Meta Business Portfolio grants:
   - `instagram_basic`
   - `instagram_manage_comments`
   - `instagram_manage_messages`
   - `pages_show_list` (if Page-linked)

### Option B: Instagram API with Instagram Login (`graph.instagram.com`)
1. Go to **Use cases → Instagram → API setup with Instagram login → 3. Set up Instagram business login**.
2. Copy the **Instagram App ID** (`INSTAGRAM_APP_ID` — shown inside Business login settings, distinct from Basic Settings App ID) and **Instagram App Secret** (`INSTAGRAM_APP_SECRET`).
3. Add **OAuth redirect URL**:
   ```text
   https://<your-domain>/api/instagram/callback
   ```
4. Enable scopes: `instagram_business_basic`, `instagram_business_manage_comments`, `instagram_business_manage_messages`.

---

## Step 3 — Development Mode Testers (Before App Review)

While your Meta App is in **Development Mode**:
1. Open **App Roles → Roles → Instagram Testers** (and **Testers** for Unified Login) and add your Professional Instagram username.
2. On Instagram (mobile or web), open **Settings → Apps and Websites → Tester Invites** and click **Accept**.

---

## Step 4 — Configure Meta Webhooks

1. Open **Webhooks** (or **Instagram → API setup → Webhooks**).
2. Set:
   - **Callback URL:** `https://<your-domain>/api/webhook`
   - **Verify Token:** the exact `WEBHOOK_VERIFY_TOKEN` uploaded to Cloudflare Worker Secrets.
3. Click **Verify and Save**, then subscribe to:
   - **`comments`** *(required for Comment-to-DM triggers)*
   - **`messages`** *(required for 24-hour Inbox conversations and quick-reply events)*

---

## Step 5 — App Review & Feature Limitations

- **Follow Verification (`is_user_follow_business`):** Only available where Meta grants follow-check eligibility/permissions for your app & account. CRSIE AutoDM automatically detects unsupported responses (`#230` / capability check) and disables follow-gating rather than failing DM delivery.
- **Private Replies:** Meta allows one Private Reply DM per top-level comment within 7 days of the comment (`(/comments/{id})` or `comment_id` messaging). Keep one Private Reply message node per comment campaign.
- **24-Hour Messaging Window:** Direct messages in the Inbox work for 24 hours after a user's last inbound message or quick-reply interaction.
