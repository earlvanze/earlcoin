-- Browser clients may inspect only their own order and custody rows through
-- RLS. All ledger movement, order state transitions, and withdrawal creation
-- are performed by reviewed service-role edge functions.

revoke all on public.treasury_orders from anon, authenticated;
grant select on public.treasury_orders to authenticated;

revoke all on public.custody_accounts from anon, authenticated;
revoke all on public.custody_balances from anon, authenticated;
revoke all on public.custody_ledger_entries from anon, authenticated;
revoke all on public.withdrawal_requests from anon, authenticated;

grant select on public.custody_accounts to authenticated;
grant select on public.custody_balances to authenticated;
grant select on public.custody_ledger_entries to authenticated;
grant select on public.withdrawal_requests to authenticated;

-- Policies alone are insufficient for a SECURITY DEFINER function: PUBLIC
-- receives EXECUTE by default in PostgreSQL. Repeat the revocation at the end
-- of the chain so future default-grant changes cannot reopen these RPCs.
revoke all on function public.debit_custody_balance(uuid, bigint, bigint)
  from public, anon, authenticated;
revoke all on function public.credit_custody_balance(uuid, bigint)
  from public, anon, authenticated;
grant execute on function public.debit_custody_balance(uuid, bigint, bigint)
  to service_role;
grant execute on function public.credit_custody_balance(uuid, bigint)
  to service_role;
