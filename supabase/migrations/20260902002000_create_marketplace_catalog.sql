-- fre.market-owned listing registry. The upstream marketplace may be used by
-- an operator to discover candidates, but production clients only read active
-- rows approved in this catalog.

create table public.marketplace_organizations (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'),
  legal_name text check (legal_name is null or length(legal_name) between 1 and 200),
  legal_name_source_url text check (legal_name_source_url is null or legal_name_source_url ~ '^https://'),
  legal_name_source_label text check (legal_name_source_label is null or length(legal_name_source_label) between 1 and 300),
  legal_name_verified_at timestamptz,
  display_name text not null check (length(display_name) between 1 and 200),
  manager_name text not null check (length(manager_name) between 1 and 200),
  jurisdiction_country text not null default 'US' check (length(jurisdiction_country) = 2),
  jurisdiction_state text check (jurisdiction_state is null or length(jurisdiction_state) between 2 and 50),
  dao_app_id bigint check (dao_app_id is null or dao_app_id > 0),
  participant_app_id bigint check (participant_app_id is null or participant_app_id > 0),
  source text not null default 'operator' check (source in ('operator', 'lofty')),
  status text not null default 'draft' check (status in ('draft', 'active', 'suspended', 'retired')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  organization_type text not null default 'dao_llc'
    check (organization_type in ('dao_llc', 'llc', 'limited_partnership', 'note_issuer', 'project_entity')),
  check (dao_app_id is not null or participant_app_id is not null or organization_type <> 'dao_llc'),
  check (
    status <> 'active'
    or (
      legal_name is not null
      and legal_name_source_url is not null
      and legal_name_source_label is not null
      and legal_name_verified_at is not null
    )
  )
);

create table public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.marketplace_organizations(id) on delete restrict,
  source text not null default 'operator' check (source in ('operator', 'lofty')),
  source_property_id text,
  current_asset_id bigint not null unique check (current_asset_id > 0),
  asset_decimals smallint not null check (asset_decimals between 0 and 19),
  asset_unit text not null check (length(asset_unit) between 1 and 32),
  asset_class text not null default 'real_estate_equity'
    check (asset_class in ('real_estate_equity', 'promissory_note', 'secured_loan_interest', 'renewable_energy', 'limited_partnership_interest')),
  asset_title text not null check (length(asset_title) between 1 and 500),
  ownership_interest_pct numeric check (ownership_interest_pct is null or (ownership_interest_pct > 0 and ownership_interest_pct <= 100)),
  address text not null check (length(address) between 1 and 500),
  city text,
  region text,
  country text not null default 'US' check (length(country) = 2),
  image_url text,
  launch_cohort text,
  property_lifecycle text not null default 'independent_fractional'
    check (property_lifecycle in ('lofty_listed', 'sale_pending', 'independent_fractional', 'refractionalized', 'underlying_sold', 'sole_owned')),
  governance_system text not null default 'fre_market'
    check (governance_system in ('lofty', 'fre_market', 'operator', 'none')),
  communications_system text not null default 'fre_market'
    check (communications_system in ('lofty', 'fre_market', 'operator')),
  governance_url text check (governance_url is null or governance_url ~ '^https://'),
  official_communications_url text check (official_communications_url is null or official_communications_url ~ '^https://'),
  governance_reason text,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  status text not null default 'draft' check (status in ('draft', 'active', 'suspended', 'retired')),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'active' and activated_at is not null) or status <> 'active'),
  check (
    (property_lifecycle in ('lofty_listed', 'sale_pending') and governance_system = 'lofty' and communications_system = 'lofty')
    or (property_lifecycle in ('independent_fractional', 'refractionalized') and governance_system = 'fre_market' and communications_system = 'fre_market')
    or (property_lifecycle in ('underlying_sold', 'sole_owned') and governance_system = 'operator' and communications_system = 'operator')
    or (governance_system = 'none' and communications_system = 'operator' and governance_reason is not null)
  ),
  check (
    status <> 'active'
    or property_lifecycle in ('lofty_listed', 'sale_pending', 'independent_fractional', 'refractionalized')
  ),
  unique (source, source_property_id)
);

create table public.marketplace_asset_lineage (
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  legacy_asset_id bigint not null unique check (legacy_asset_id > 0),
  source text not null default 'operator' check (source in ('operator', 'lofty')),
  recorded_at timestamptz not null default now(),
  primary key (listing_id, legacy_asset_id)
);

create index marketplace_listings_organization_id_idx on public.marketplace_listings (organization_id);
create index marketplace_listings_active_idx on public.marketplace_listings (current_asset_id) where status = 'active';
create unique index marketplace_organizations_contract_pair_key
  on public.marketplace_organizations (dao_app_id, participant_app_id) nulls not distinct
  where dao_app_id is not null or participant_app_id is not null;

create or replace function public.guard_marketplace_asset_lineage()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_table_name = 'marketplace_listings' then
    if exists (
      select 1 from public.marketplace_asset_lineage
      where legacy_asset_id = new.current_asset_id
    ) then
      raise exception 'current asset % is already recorded as legacy', new.current_asset_id;
    end if;
  else
    if exists (
      select 1 from public.marketplace_listings
      where current_asset_id = new.legacy_asset_id
    ) then
      raise exception 'legacy asset % is already recorded as current', new.legacy_asset_id;
    end if;
    if exists (
      select 1 from public.marketplace_listings
      where id = new.listing_id and current_asset_id = new.legacy_asset_id
    ) then
      raise exception 'listing cannot identify its current asset as legacy';
    end if;
  end if;
  return new;
end;
$$;

create trigger guard_marketplace_listing_asset
  before insert or update of current_asset_id on public.marketplace_listings
  for each row execute function public.guard_marketplace_asset_lineage();
create trigger guard_marketplace_legacy_asset
  before insert or update of legacy_asset_id, listing_id on public.marketplace_asset_lineage
  for each row execute function public.guard_marketplace_asset_lineage();

create trigger marketplace_organizations_set_updated_at
  before update on public.marketplace_organizations
  for each row execute function public.set_updated_at();
create trigger marketplace_listings_set_updated_at
  before update on public.marketplace_listings
  for each row execute function public.set_updated_at();

alter table public.marketplace_organizations enable row level security;
alter table public.marketplace_listings enable row level security;
alter table public.marketplace_asset_lineage enable row level security;

create policy "Active marketplace organizations are readable"
  on public.marketplace_organizations for select
  using (status = 'active');
create policy "Active marketplace listings are readable"
  on public.marketplace_listings for select
  using (
    status = 'active'
    and exists (
      select 1 from public.marketplace_organizations organization
      where organization.id = organization_id and organization.status = 'active'
    )
  );
create policy "Active marketplace lineage is readable"
  on public.marketplace_asset_lineage for select
  using (
    exists (
      select 1 from public.marketplace_listings listing
      join public.marketplace_organizations organization on organization.id = listing.organization_id
      where listing.id = listing_id
        and listing.status = 'active'
        and organization.status = 'active'
    )
  );

revoke all on public.marketplace_organizations from anon, authenticated;
revoke all on public.marketplace_listings from anon, authenticated;
revoke all on public.marketplace_asset_lineage from anon, authenticated;
grant select on public.marketplace_organizations to anon, authenticated;
grant select on public.marketplace_listings to anon, authenticated;
grant select on public.marketplace_asset_lineage to anon, authenticated;

create view public.marketplace_catalog
with (security_invoker = true)
as
select
  listing.id,
  listing.current_asset_id,
  listing.asset_decimals,
  listing.asset_unit,
  listing.asset_class,
  listing.asset_title,
  listing.ownership_interest_pct,
  listing.address,
  listing.city,
  listing.region,
  listing.country,
  listing.image_url,
  listing.launch_cohort,
  listing.property_lifecycle,
  listing.governance_system,
  listing.communications_system,
  listing.governance_url,
  listing.official_communications_url,
  listing.governance_reason,
  listing.metadata,
  listing.source,
  listing.source_property_id,
  organization.id as organization_id,
  organization.slug as organization_slug,
  organization.legal_name as organization_legal_name,
  organization.legal_name_source_url as organization_legal_name_source_url,
  organization.legal_name_source_label as organization_legal_name_source_label,
  organization.legal_name_verified_at as organization_legal_name_verified_at,
  organization.display_name as organization_display_name,
  organization.manager_name as organization_manager_name,
  organization.organization_type,
  organization.dao_app_id,
  organization.participant_app_id,
  coalesce(
    jsonb_agg(lineage.legacy_asset_id order by lineage.legacy_asset_id)
      filter (where lineage.legacy_asset_id is not null),
    '[]'::jsonb
  ) as legacy_asset_ids
from public.marketplace_listings listing
join public.marketplace_organizations organization on organization.id = listing.organization_id
left join public.marketplace_asset_lineage lineage on lineage.listing_id = listing.id
where listing.status = 'active' and organization.status = 'active'
group by listing.id, organization.id;

revoke all on public.marketplace_catalog from anon, authenticated;
grant select on public.marketplace_catalog to anon, authenticated;

comment on table public.marketplace_organizations is
  'Operator-approved DAO LLC and participant-application entities available on fre.market.';
comment on table public.marketplace_listings is
  'Operator-approved current fractional ASAs with explicit governance and communications routing; sold underlying assets cannot remain active.';
comment on table public.marketplace_asset_lineage is
  'Legacy ASA denylist. Database triggers prevent a legacy ID from becoming a current listing.';
