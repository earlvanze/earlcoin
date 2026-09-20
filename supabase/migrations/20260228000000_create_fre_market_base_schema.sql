-- Fresh-project baseline for fre.market. This migration intentionally creates
-- only application structure; no EARLCo user, governance, or portfolio rows
-- are copied into the white-label database.

create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  avatar_url text,
  wallet_address text,
  kyc_verified boolean not null default false,
  has_membership boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username)) where username is not null;
create index if not exists profiles_wallet_address_idx
  on public.profiles (wallet_address) where wallet_address is not null;

create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 1 and 200),
  description text not null check (length(description) between 1 and 20000),
  author_id uuid not null references public.profiles(id) on delete restrict,
  options jsonb not null default '[]'::jsonb check (jsonb_typeof(options) = 'array'),
  status text not null default 'draft'
    check (status in ('draft', 'seconded', 'active', 'voting', 'passed', 'failed', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists proposals_created_at_idx
  on public.proposals (created_at desc);
create index if not exists proposals_author_id_idx
  on public.proposals (author_id);

create table if not exists public.votes (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  ranked_choices jsonb not null check (jsonb_typeof(ranked_choices) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (proposal_id, user_id)
);

create index if not exists votes_proposal_id_idx on public.votes (proposal_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, username, avatar_url)
  values (
    new.id,
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists create_profile_after_signup on auth.users;
create trigger create_profile_after_signup
  after insert on auth.users
  for each row execute function public.create_profile_for_new_user();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
drop trigger if exists proposals_set_updated_at on public.proposals;
create trigger proposals_set_updated_at before update on public.proposals
  for each row execute function public.set_updated_at();
drop trigger if exists votes_set_updated_at on public.votes;
create trigger votes_set_updated_at before update on public.votes
  for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.proposals enable row level security;
alter table public.votes enable row level security;

create policy "Profiles are readable" on public.profiles
  for select using (true);
create policy "Users update their own profile" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

create policy "Proposals are readable" on public.proposals
  for select using (true);
create policy "Users create their own proposals" on public.proposals
  for insert to authenticated with check (auth.uid() = author_id);
create policy "Authenticated users update proposals" on public.proposals
  for update to authenticated using (true) with check (true);

create policy "Votes are readable" on public.votes
  for select using (true);
create policy "Users create their own vote" on public.votes
  for insert to authenticated with check (auth.uid() = user_id);
create policy "Users update their own vote" on public.votes
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant update (username, avatar_url, wallet_address, updated_at)
  on public.profiles to authenticated;

revoke all on public.proposals from anon, authenticated;
grant select on public.proposals to anon, authenticated;
grant insert (title, description, author_id, options, status)
  on public.proposals to authenticated;
grant update on public.proposals to authenticated;

revoke all on public.votes from anon, authenticated;
grant select on public.votes to anon, authenticated;
grant insert (proposal_id, user_id, ranked_choices) on public.votes to authenticated;
grant update (ranked_choices, updated_at) on public.votes to authenticated;

-- Portfolio enrichment used by Dashboard and Lofty Deals. Writes remain
-- service-role only; the browser receives read access through RLS.
create table if not exists public.lofty_portfolio_avm (
  property_id text primary key,
  address text,
  state text,
  property_type text,
  total_investment double precision,
  market_cap double precision,
  avm double precision,
  avm_range_low double precision,
  avm_range_high double precision,
  avm_corrected boolean not null default false,
  avm_source text,
  token_price double precision,
  tokens_outstanding double precision,
  monthly_rent double precision,
  cap_rate double precision,
  avm_vs_investment_pct double precision,
  is_owned boolean not null default false,
  data_fetch_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.lofty_portfolio_avm enable row level security;
create policy "Portfolio AVM is readable" on public.lofty_portfolio_avm
  for select using (true);
revoke all on public.lofty_portfolio_avm from anon, authenticated;
grant select on public.lofty_portfolio_avm to anon, authenticated;

-- These source tables are retained as empty read-only shells because later
-- inherited migrations harden or extend them. New marketplace eligibility is
-- sourced from the current fractional-ASA API, never from these tables.
create table if not exists public.lofty_equity_picks (
  id bigserial primary key,
  address text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.lofty_cashflow_picks (
  id bigserial primary key,
  address text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.lofty_analysis_log (
  id bigserial primary key,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.lofty_deal_reports (
  id bigserial primary key,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create table if not exists public.avm (
  id bigserial primary key,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.lofty_equity_picks enable row level security;
alter table public.lofty_cashflow_picks enable row level security;
alter table public.lofty_analysis_log enable row level security;
alter table public.lofty_deal_reports enable row level security;
alter table public.avm enable row level security;
