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
   ```
   For `SESSION_SECRET`, open **generate-secret.vercel.app/32** and paste what it shows.
3. Click **Deploy**. Then **Settings**, **Networking**, **Generate Domain**. That address is YOUR-APP-URL.
4. Open `YOUR-APP-URL/api/health`. It should say `"ok":true`.

## Part 3: The menu link (agency)
1. In the agency view, go to **Settings**, then **Custom Menu Links**, and edit **Request A2P**.
2. URL: `YOUR-APP-URL/?locationId={{location.id}}&name={{location.name}}&k=YOUR-EMBED_KEY`
   (the easy way: copy your Onboarding menu link and swap the first part).
3. Open in: **iFrame**. Show it in all sub-accounts. Save.

## Working the requests
1. Open `YOUR-APP-URL/admin` and enter your setup key.
2. **To submit** lists new requests, oldest first. Click one, then click any field to copy it into HighLevel's A2P screens.
3. After you submit it in HighLevel, click **Mark submitted**. When the carriers approve it, click **Mark approved**.
4. If something is wrong, write a note and click **Ask client for a fix**. The client sees your note word for word, fixes their answers and sends it again.

Previews with made-up data: `YOUR-APP-URL/?demo=form`, `?demo=received`, `?demo=needs_info`, `?demo=approved`, and `YOUR-APP-URL/admin?demo`.
