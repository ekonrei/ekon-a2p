# EKON Request A2P: setup

About 10 minutes, once. Every new client after that needs nothing here.

## Part 1: The table (Supabase)
1. Open Supabase, then the Send Blast project, then **SQL Editor**, then **New query**.
2. Paste all of `supabase/a2p_requests.sql` and click **Run**. It adds one table and touches nothing else.

## Part 2: The app (Railway)
1. In Railway, open the **charming-wisdom** project, click **Create**, then **GitHub Repo**, and pick **ekonrei/ekon-a2p** (branch **main**).
2. Open the new service's **Variables** tab, click **Raw Editor**, and paste:
   ```
   SUPABASE_URL=${{ekon-sendblaster.SUPABASE_URL}}
   SUPABASE_SERVICE_ROLE_KEY=${{ekon-sendblaster.SUPABASE_SERVICE_ROLE_KEY}}
   EMBED_KEY=${{ekon-sendblaster.EMBED_KEY}}
   ADMIN_SETUP_KEY=${{ekon-sendblaster.ADMIN_SETUP_KEY}}
   SESSION_SECRET=PASTE-A-NEW-RANDOM-VALUE
   A2P_WEBHOOK_URL=https://YOUR-WEBHOOK-ADDRESS
   A2P_WEBHOOK_SECRET=YOUR-SIGNING-SECRET
   A2P_WEBHOOK_BEARER_SECRET=YOUR-RECEIVER-SECRET
   ```
   For `SESSION_SECRET`, open **generate-secret.vercel.app/32** and paste what it shows.
   The `A2P_WEBHOOK_` lines are optional: leave the URL out and no webhook is sent. Leave `A2P_WEBHOOK_BEARER_SECRET` out and the POST is unchanged. The webhook address must start with `https://`. The bearer value is the receiver's secret only, without the word `Bearer`.
3. Click **Deploy**. Then **Settings**, **Networking**, **Generate Domain**. That address is YOUR-APP-URL.
4. Open `YOUR-APP-URL/api/health`. It should say `"ok":true`.

## Part 3: The menu link (agency)
1. In the agency view, go to **Settings**, then **Custom Menu Links**, and edit **Request A2P**.
2. URL: `YOUR-APP-URL/?locationId={{location.id}}&name={{location.name}}&k=YOUR-EMBED_KEY`
   (the easy way: copy your Onboarding menu link and swap the first part).
3. Open in: **iFrame**. Show it in all sub-accounts. Save.

## Working the requests
1. Open `YOUR-APP-URL/admin` and enter your setup key.
2. **To submit** lists new requests, oldest first. Click one, then click any field to copy it into HighLevel's A2P screens. **Download** gets each document the client uploaded (EIN letter / CP 575, Articles of Organization) so you can check the LLC name matches letter for letter.
3. After you submit it in HighLevel, click **Mark submitted**. When the carriers approve it, click **Mark approved**.
4. If something is wrong, write a note and click **Ask client for a fix**. The client sees your note word for word, fixes their answers and sends it again.

## The webhook
Every time a client sends the form (the first time and after a fix), the app POSTs JSON to `A2P_WEBHOOK_URL` with
`event: "a2p_request.submitted"`, the client, the business (LLC name, EIN, address) and the sub-account name. It is signed like
Stripe: header `X-Webhook-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<raw body>" with A2P_WEBHOOK_SECRET>`.
When `A2P_WEBHOOK_BEARER_SECRET` is set, the same POST also sends `Authorization: Bearer <that secret>` so a receiver
that only accepts a bearer token (and not the Stripe-style signature) can take it. `A2P_WEBHOOK_SECRET` is unchanged and
still signs the Stripe header and `/api/agent`. `/api/health` reports `webhookBearer: true` when the bearer secret is
set, and never the value.
A webhook that is down or slow (5-second limit) never stops the client's form. A send that fails is tried again after 1, 5
and 30 minutes, then 2, 6 and 16 hours, also after a restart (`lib/alerts.ts`). While it hasn't arrived, `/admin` marks the
request **Alert failed**, with why and a **Send again** button, and EKON's own CRM shows a count. The same send can arrive
twice, always with the same `submissionId`: skip one you already have. On `/admin`, **Send test webhook** sends one
made-up submission and shows what your webhook answered.

Previews with made-up data: `YOUR-APP-URL/?demo=form`, `?demo=received`, `?demo=needs_info`, `?demo=approved`, and `YOUR-APP-URL/admin?demo`.

## Signed CRM sign-in (2026-12-12)

The CRM menu link's `k` key is the same for every client, so on its own it can't prove which sub-account is open.
Two Railway variables turn on HighLevel's signed sign-in (the same values on every EKON app):

- `GHL_SSO_KEY`: the Shared Secret of EKON's private Marketplace app ("EKON Apps").
- `SSO_REQUIRED`: `true` once the sign-in is confirmed working. Until then the plain key still opens the app.

The CRM page answers through EKON's sign-in helper (loaded with the Send Blast add-ons in the agency Custom JavaScript;
needs `GHL_APP_ID` on Send Blast). See ekon-sendblaster `app/addons/ekon-sso.js/route.ts`.
