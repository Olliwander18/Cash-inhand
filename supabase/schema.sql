-- Cash in hand: database setup for Supabase.
-- Run this whole file once in your Supabase project: SQL Editor -> New query -> paste -> Run.
-- It is safe to run again; it only creates what is missing.
--
-- Who can see the data: ONLY the email addresses you add to public.members
-- (see the bottom of this file). Anyone else who signs in sees nothing.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

-- People allowed to use the app. Emails are stored lower-case.
create table if not exists public.members (
  email        text primary key check (email = lower(email)),
  display_name text not null check (char_length(display_name) between 1 and 40)
);

-- One row per month, e.g. month = '2026-12'.
create table if not exists public.budgets (
  month            text primary key check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  amount_cents     bigint not null check (amount_cents >= 0 and amount_cents <= 10000000000),
  updated_by_email text,
  updated_at       timestamptz not null default now()
);

-- One row per expense. Amounts are whole cents, never floats.
create table if not exists public.expenses (
  id               uuid primary key default gen_random_uuid(),
  spent_on         date not null,
  month            text generated always as (
                     lpad(extract(year from spent_on)::int::text, 4, '0') || '-' ||
                     lpad(extract(month from spent_on)::int::text, 2, '0')) stored,
  amount_cents     bigint not null check (amount_cents > 0 and amount_cents <= 10000000000),
  category         text not null check (category in
                     ('groceries','dining','bills','transport','health','fun','shopping','other')),
  note             text not null default '' check (char_length(note) <= 120),
  created_by_email text not null default lower(coalesce(auth.jwt() ->> 'email', '')),
  created_at       timestamptz not null default now(),
  -- Set only by the CSV import, so importing the same file twice adds nothing.
  import_key       text unique
);

create index if not exists expenses_month_idx on public.expenses (month);

-- ---------------------------------------------------------------------------
-- Access rules (Row Level Security)
-- ---------------------------------------------------------------------------

-- True when the signed-in person's email is in public.members.
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
    where email = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;

revoke all on function public.is_member() from public;
grant execute on function public.is_member() to authenticated;

alter table public.members  enable row level security;
alter table public.budgets  enable row level security;
alter table public.expenses enable row level security;

-- Signed-out visitors get nothing at all.
revoke all on public.members, public.budgets, public.expenses from anon;

-- Members can read the member list (to show names). Nobody edits it from the app:
-- add or remove people in the SQL Editor (bottom of this file).
drop policy if exists members_read on public.members;
create policy members_read on public.members
  for select to authenticated
  using (public.is_member());

drop policy if exists budgets_all on public.budgets;
create policy budgets_all on public.budgets
  for all to authenticated
  using (public.is_member())
  with check (public.is_member());

drop policy if exists expenses_read on public.expenses;
create policy expenses_read on public.expenses
  for select to authenticated
  using (public.is_member());

drop policy if exists expenses_insert on public.expenses;
create policy expenses_insert on public.expenses
  for insert to authenticated
  with check (
    public.is_member()
    and created_by_email in (select email from public.members)
  );

drop policy if exists expenses_update on public.expenses;
create policy expenses_update on public.expenses
  for update to authenticated
  using (public.is_member())
  with check (
    public.is_member()
    and created_by_email in (select email from public.members)
  );

drop policy if exists expenses_delete on public.expenses;
create policy expenses_delete on public.expenses
  for delete to authenticated
  using (public.is_member());

grant select on public.members to authenticated;
grant select, insert, update, delete on public.budgets, public.expenses to authenticated;

-- ---------------------------------------------------------------------------
-- Live updates: tell the app when either of you changes something.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'expenses') then
      alter publication supabase_realtime add table public.expenses;
    end if;
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'budgets') then
      alter publication supabase_realtime add table public.budgets;
    end if;
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- WHO CAN USE THE APP: replace the two example rows with your real emails
-- and names, then run this part (it is part of the file, so Run does it).
-- The name is shown to everyone next to each expense, so use a real first name, not "You".
-- To remove someone later:  delete from public.members where email = 'their@email.com';
-- ---------------------------------------------------------------------------
insert into public.members (email, display_name) values
  ('you@example.com',     'Alex'),
  ('partner@example.com', 'Sam')
on conflict (email) do update set display_name = excluded.display_name;
