-- Governance records must be attached to the authoritative current-ASA
-- catalog. This prevents proposals for different DAO LLCs from sharing an
-- ambiguous global/property-id namespace and prevents legacy or externally
-- governed assets from entering fre.market governance.

alter table public.proposals
  add column listing_id uuid;

alter table public.proposals
  add constraint proposals_listing_id_fkey
  foreign key (listing_id) references public.marketplace_listings(id) on delete restrict;

-- The fre.market target starts with an empty proposal table. The backfill is
-- retained for deterministic rebuilds that may have catalog-linked seed data.
update public.proposals proposal
set listing_id = listing.id
from public.marketplace_listings listing
where proposal.listing_id is null
  and proposal.property_id is not null
  and listing.source_property_id = proposal.property_id;

alter table public.proposals
  alter column listing_id set not null;

create index proposals_listing_id_created_at_idx
  on public.proposals (listing_id, created_at desc);

create or replace function public.guard_proposal_marketplace_scope()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1
    from public.marketplace_listings listing
    join public.marketplace_organizations organization
      on organization.id = listing.organization_id
    where listing.id = new.listing_id
      and listing.status = 'active'
      and organization.status = 'active'
      and listing.governance_system = 'fre_market'
      and listing.communications_system = 'fre_market'
      and listing.property_lifecycle in ('independent_fractional', 'refractionalized')
  ) then
    raise exception 'proposal listing must be active and governed by fre.market';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_proposal_marketplace_scope on public.proposals;
create trigger guard_proposal_marketplace_scope
  before insert or update on public.proposals
  for each row execute function public.guard_proposal_marketplace_scope();

revoke insert on public.proposals from authenticated;
grant insert (
  title,
  description,
  author_id,
  options,
  status,
  file_path,
  file_hash,
  vote_start_ts,
  vote_end_ts,
  property_id,
  deal_type,
  listing_id
) on public.proposals to authenticated;

comment on column public.proposals.listing_id is
  'Required authoritative current-ASA marketplace listing that owns this governance record.';
comment on column public.proposals.property_id is
  'Deprecated source-system context only; governance scope is proposals.listing_id.';
