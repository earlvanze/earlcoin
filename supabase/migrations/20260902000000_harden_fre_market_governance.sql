-- Final white-label governance permissions after all proposal columns exist.
-- Browser clients may create proposals, second another member's draft, and let
-- the author open a seconded proposal for voting. Finalization remains a
-- service-role/on-chain workflow.

create or replace function public.guard_proposal_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'service_role' then
    return new;
  end if;

  if new.author_id is distinct from old.author_id then
    raise exception 'proposal author cannot be changed';
  end if;

  if old.author_id = auth.uid() then
    if old.status <> 'seconded'
      or new.status <> 'voting'
      or (to_jsonb(new) - array['status', 'updated_at'])
         <> (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'authors may only open a seconded proposal for voting';
    end if;
    return new;
  end if;

  if old.status <> 'draft'
    or new.status <> 'seconded'
    or new.seconded_by is distinct from auth.uid()
    or new.seconded_at is null
    or (to_jsonb(new) - array['status', 'seconded_by', 'seconded_at', 'updated_at'])
       <> (to_jsonb(old) - array['status', 'seconded_by', 'seconded_at', 'updated_at']) then
    raise exception 'members may only second an unchanged draft';
  end if;

  return new;
end;
$$;

drop trigger if exists guard_proposal_update on public.proposals;
create trigger guard_proposal_update
  before update on public.proposals
  for each row execute function public.guard_proposal_update();

revoke update on public.proposals from authenticated;
grant update (status, seconded_by, seconded_at, updated_at)
  on public.proposals to authenticated;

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
  deal_type
) on public.proposals to authenticated;
