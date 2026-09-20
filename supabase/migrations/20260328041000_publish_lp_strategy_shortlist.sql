-- The inherited EARLCo migration populated this table with a point-in-time
-- shortlist from March 2026. fre.market starts with an isolated database and
-- derives market eligibility from the live canonical fractional-ASA feed, so
-- no legacy strategy rows are copied into the new project.
--
-- Keep the migration filename in the chain for deterministic history. Current
-- fre.market strategy rows may be added later through a reviewed service-role
-- workflow that validates each row against the current assetId allowlist.
truncate table public.lofty_lp_strategy restart identity;
