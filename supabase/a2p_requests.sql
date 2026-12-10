-- EKON Request A2P: run this once in Supabase (SQL Editor > New query > paste > Run).
-- It is safe to run again. It adds ONE new table and touches nothing else.
-- a2p_requests holds each client sub-account's A2P details (LLC name, EIN, contact, address) and where the request stands.

create table if not exists public.a2p_requests (
  location_id   text primary key,
  crm_name      text not null default '',
  status        text not null default 'received',
  note          text not null default '',
  history       jsonb not null default '[]'::jsonb,
  llc_name      text not null default '',
  ein           text not null default '',
  first_name    text not null default '',
  last_name     text not null default '',
  phone         text not null default '',
  email         text not null default '',
  street        text not null default '',
  city          text not null default '',
  state         text not null default '',
  zip           text not null default '',
  submitted_at  timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

-- Locked down: only the app's server key can read or write it. EINs never reach a browser except EKON's admin page.
alter table public.a2p_requests enable row level security;
revoke all on public.a2p_requests from anon, authenticated;

-- Newer Supabase projects don't give the server key access to a table made in the SQL editor.
grant all on public.a2p_requests to service_role;

-- Added later: the id of each send (for the webhook) and the uploaded documents' places in file storage. Safe to run again.
alter table public.a2p_requests add column if not exists submission_id text not null default '';
alter table public.a2p_requests add column if not exists docs jsonb not null default '[]'::jsonb;

-- Added 2026-12-10: the messaging volume the client picked ('low' = 6,000/day, 'high' = 600,000/day). Safe to run again.
alter table public.a2p_requests add column if not exists volume text not null default '';

-- A PRIVATE file folder for business documents (EIN letter / CP 575, Articles of Organization). Only the app's server key can read it; no public links.
insert into storage.buckets (id, name, public, file_size_limit)
values ('a2p-letters', 'a2p-letters', false, 10485760)
on conflict (id) do update set public = false;
