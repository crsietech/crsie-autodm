# User Data Deletion Instructions — CRSIE AutoDM

You can permanently delete your Instagram account connection and associated data from CRSIE AutoDM using any of these methods:

1. **In the CRSIE AutoDM Dashboard:**  
   Sign in → **Instagram Accounts** → click **Disconnect** on your connected account. This immediately deletes the encrypted access token and cascades deletion of all related campaigns, contacts, comments, conversations, messages, and delivery jobs from Cloudflare D1.
2. **In Instagram / Meta Settings:**  
   Open Instagram → **Settings → Apps and Websites** (or Meta Business Integrations) and remove the CRSIE AutoDM app to revoke OAuth permissions.
3. **Automated Meta Data Deletion Callback:**  
   Meta Platform deletion callbacks sent to `POST /api/meta/data-deletion` verify Meta's `signed_request` HMAC-SHA256 signature, delete the matching `instagram_accounts` record (cascading associated workspace data for that account), and return a confirmation URL and code.
4. **Email Request:**  
   Contact `privacy@crsie.com` with your Instagram username or account ID. Requests are processed within 48 hours.
