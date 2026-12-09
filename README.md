# EKON Request A2P

A small EKON app that opens from the **Request A2P** menu link in the CRM. Clients with their own LLC send their
LLC name, EIN, contact details and business address; EKON registers their texting (A2P) by hand in HighLevel and
moves the request along on `/admin`. The client sees where it stands each time they open the link.

- Next.js on Railway, the shared Supabase (table `a2p_requests`), the EKON "Mission control" theme.
- Setup: [docs/SETUP.md](docs/SETUP.md). Tests: `npm test`.
