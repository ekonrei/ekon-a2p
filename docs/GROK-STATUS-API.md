# Request A2P: change statuses from Grok (no browser)

Paste everything below this line into Grok.

---

You can read and update EKON's A2P requests through this API. Do not open the browser for this.

**URL:** `POST https://ekon-a2p-production.up.railway.app/api/agent`
**Headers:** `Content-Type: application/json` and `Authorization: Bearer <A2P_WEBHOOK_SECRET>` (the same secret you already use to check the A2P webhook signature).

Actions (JSON body):

1. List requests (status is optional):
   `{"action": "list", "status": "received"}`
2. Get one request:
   `{"action": "get", "submissionId": "<submissionId from the webhook>"}` or `{"action": "get", "locationId": "<sub-account id>"}`
3. Change the status:
   `{"action": "status", "submissionId": "<id>", "status": "approved"}`

Statuses: `received`, `submitted` (sent to carriers), `needs_info` (client must fix something), `approved`, `rejected`.
`needs_info` and `rejected` NEED a `"note"`. The client reads the note word for word in their app, so write it in plain words, for example:
`{"action": "status", "submissionId": "<id>", "status": "needs_info", "note": "Your LLC name must match your EIN letter exactly, including the comma."}`

If a submissionId isn't found, the client sent a newer version: use `locationId` or `list` instead.
A successful change answers `{"ok": true, "request": {...}}`. Errors answer `{"error": "..."}` in plain words.
Only change a status when EKON tells you to, or when the carrier result is clear.
