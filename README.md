# fre.market

fre.market is a fractional real-estate marketplace on Algorand. This white-label of the EARLCo application starts with the live ECO Systems managed portfolio and adapts its governance, KYC, and wallet features under the fre.market product identity while giving current fractional property ASAs a separate settlement contract. Lofty-linked properties retain their official Lofty governance and communications route; independent and newly refractionalized properties use fre.market governance.

## Current-token invariant

The fre.market Supabase catalog is authoritative in production. The upstream marketplace response is an operator discovery and reconciliation input, never a browser-side authorization source. Only an active catalog listing's current, fractional `assetId` (`assetDecimals > 0`) can enter the marketplace or exchange. `oldAssetId`, `assetLineage`, migration aliases, and token-name/creator guesses are excluded. If the owned catalog cannot be loaded, trading fails closed. Local development may fall back to the upstream feed so the interface can be developed before the isolated database is activated.

The legacy EARLCo in-kind exchange is not used for these assets: its DODO pool references and deployed boxes are tied to legacy ASAs. `contracts/fractional_market.py` provides the replacement atomic USDC buy/sell path. Deployment and current-ASA registration scripts are dry-run by default. Mainnet signing requires both `--mainnet` and `--execute`.

Contract registration, liquidity seeding, and reconciliation read only active rows from the reviewed fre.market Supabase catalog. They do not authorize assets from Lofty's feed. Lofty remains a discovery/synchronization input for Lofty-linked candidates, while independently issued listings can coexist in the same catalog. If a DAO sells the underlying property, its former fractional ASA must be suspended or retired; outright ownership does not silently inherit the old token's ownership claim.

The reviewed TEAL is reproducible with the pinned compiler. Before deployment, create the isolated environment expected by the release gate and verify the checked-in artifacts. Do not regenerate them as part of release verification:

```bash
python3 -m venv contracts/.venv
contracts/.venv/bin/pip install -r contracts/requirements.txt
contracts/.venv/bin/python contracts/verify_fractional_market.py
```

The verifier fails if either generated artifact differs from the PyTeal source. `FRE_MARKET_CONTRACT_PYTHON` may point the release script at another explicitly managed isolated interpreter.

ECO portfolio membership also fails closed. Structured manager fields take precedence; otherwise the newest decisive governance or operating record is used. A historical mention of ECO Systems cannot keep a property listed after a newer transition to another manager.

## Local development

```bash
npm ci --legacy-peer-deps
npm test
npm run dev
```

## Isolated fre.market services

The browser is configured locally for Supabase project `euvxqnabgvbmbnofefqt`;
the publishable key stays in ignored `.env.local`, while `.env.example` contains
only placeholders. The fresh-project migration chain now creates the missing
profiles, governance, votes, portfolio enrichment, RLS, grants, and supporting
tables without importing EARLCo rows.

The catalog has separate records for DAO/participant organizations, current-ASA
listings, and an append-only legacy-ASA lineage denylist. Browser roles can read
active rows but cannot create or activate them. Cross-table triggers reject any
ASA that appears as both current and legacy, including collisions belonging to
different properties.

Catalog discovery is dry-run by default:

```bash
npm run sync:catalog
npm run sync:catalog -- --print-legal-template
npm run sync:catalog -- --activate --legal-entities config/marketplace-legal-entities.public.json
```

An approved operator may write draft rows with `npm run sync:catalog --
--execute`. Publishing additionally requires `--activate` and a reviewed JSON
mapping supplied with `--legal-entities <path>`; every DAO/participant entity
must have an exact legal name, HTTPS evidence URL, evidence label, and
verification timestamp. Without `--execute`, the same activation command is a
strict no-write preflight that validates the live launch scope and every legal
identity. The public evidence map is
`config/marketplace-legal-entities.public.json`; all 16 property-launch entities
have public filing evidence. The pending EARLDAO candidate intentionally keeps
these fields null and is outside the property launch. Execution accepts only the exact
fre.market Supabase URL and a runtime-only `SUPABASE_SERVICE_ROLE_KEY`. It never
removes historical lineage IDs. Do not add non-public information to the
committed evidence map.

DAO-only lending instruments (currently EARLDAO) are deliberately outside the
property launch catalog. They require a separate product and disclosure path;
an upstream `dataType` label does not make them a property listing.

Independent and newly refractionalized properties use the same catalog without
passing through Lofty. Start from `config/operator-listing.example.json`, then
run a chain-backed no-write review:

```bash
npm run catalog:operator -- --manifest path/to/reviewed-listing.json --activate
```

The command verifies the current ASA exists on Algorand, has the declared
precision and unit, is not frozen by default, and has no freeze or clawback
authority. DAO LLCs require a DAO or participant application; ordinary LLCs,
limited partnerships, project entities, and note issuers do not. Active entries
still require public legal-identity evidence and explicit current-versus-legacy
lineage. Adding `--execute` writes only to the isolated fre.market
catalog using the runtime service-role credential; registration on the trading
contract remains a separate reviewed step. A property acquired outright is not
eligible merely because its former DAO ASA exists: it needs a continuing legal
fractional interest or a reviewed new issuance before onboarding.

The native launch cohort is maintained in `config/native-launch-cohort.json`.
This includes new issues and the 6-decimal Coolwood and ECSolar reissues. Their
old ASA IDs are provenance and denylist entries only; trades, quotes, balances,
and governance must reference the newly issued current ASAs. Review blockers
can be audited without a signer or transaction construction:

```bash
npm run issue:native-assets -- --manifest config/native-launch-cohort.json
npm run issue:native-assets -- --manifest config/native-launch-cohort.json --asset one-coolwood-dr
```

Issuance remains fail-closed until the legal evidence, exact economic supply,
and holder allocations total 100% and the entry is marked approved. Mainnet
creation additionally requires `--execute --mainnet
--confirm-reviewed-manifest` and a runtime-only GOV/ADMIN signer. New ASAs are
unfrozen, omit freeze and clawback addresses, and use GOV/ADMIN as manager and
reserve; no treasury signer is introduced.

fre.market governance is catalog-scoped rather than branded or stored as
EARLCo governance. Every proposal is required to reference one active current
ASA listing whose lifecycle and communications route are both governed by
fre.market. Postgres rejects proposals against legacy ASAs, Lofty-governed
listings, inactive entities, and non-governable interests. The proposal screen
shows the governing legal entity and current ASA and can filter records by DAO
LLC, so distinct entities do not share an ambiguous global proposal stream.
Lofty-linked properties continue to use Lofty's official governance route.

Before any remote Supabase command, run `npm run verify:supabase-target`. It
fails if the CLI is unlinked or still points to the inherited EARLCo project.
After explicit database-change approval, link the new project with its runtime
database password and review the migration plan before applying it:

```bash
npm run verify:supabase-target
supabase migration list --linked
supabase db push --dry-run --linked
```

The target GitHub organization is `FREmarket-Ltd`. This worktree intentionally
keeps its existing origin until creation of, and push to, a new organization
repository is explicitly approved.

Wallets complete two distinct KYC gates before trading: the Supabase profile
must be verified and the connected Algorand wallet must be active in the
on-chain registry. The trade screen guides a new wallet through registry,
current-property-ASA, and USDC opt-ins. After identity review, an operator can
inspect the wallet without a signer and then activate it explicitly:

```bash
node scripts/kyc-registry-admin.mjs status <wallet>
node scripts/kyc-registry-admin.mjs verify <wallet> --mainnet --execute
```

Registry writes require the runtime-only `GOV_ADMIN_MNEMONIC`, an exact admin
match, the expected app ID and schema, a mainnet genesis check, and both write
confirmation flags. Wallet recovery blocks the old wallet and verifies the new
wallet atomically in one transaction group.

Production builds are created with `npm run build`. The included `public/CNAME` and canonical metadata target `fre.market`. The owned `fremarket.com`, `fremarket.uk`, and `fremarket.eu` domains are configured as protective aliases that 301-redirect to the canonical origin after they are attached to the same Hostinger site. Deploying the build and changing Hostinger/DNS remain separate, approval-gated operations.

The Hostinger GitHub workflow is manual-only and uses the protected
`fre-market-production` environment. It builds the root application and calls
the same fail-closed release script used locally; there is no automatic deploy
on push. Configure these repository environment values before the first
approved run:

- Secrets: `FRE_MARKET_SUPABASE_PUBLISHABLE_KEY`, `FRE_MARKET_FTP_HOST`,
  `FRE_MARKET_FTP_IP`, `FRE_MARKET_FTP_USER`, and `FRE_MARKET_FTP_PW`.
- Variables: `FRE_MARKET_APP_ID` and, if Hostinger does not use the default,
  `FRE_MARKET_FTP_PATH` (`public_html` is the fallback).

The operator must type `DEPLOY FRE.MARKET` into the manual workflow input. The
workflow still refuses the upload unless the Supabase schema and active catalog,
verified DAO LLC identities, exact current-ASA box set, two-sided liquidity,
reviewed bytecode, tests, build, and production artifacts all pass. The catalog
must exactly match the fail-closed upstream ECO launch scope at release time.

`./deploy.sh --execute` now fails before upload unless the release environment points to the isolated fre.market Supabase project and its required Auth/database schema is reachable; the configured mainnet application exactly matches the reviewed bytecode, KYC app, and USDC ASA; and its unpaused box set exactly matches the current ECO launch scope with two-sided quotes, property inventory, and USDC buyback liquidity. It then runs the complete tests and TEAL verifier, builds once, and verifies the output contains the canonical domain, proxy, redirects, exact Supabase target, and approved app ID. A plain `npm run build` remains available for local preview while the settlement app ID is intentionally zero.

Hostinger receives the SPA fallback and security headers from `public/.htaccess`. The release sequence is intentionally staged:

```bash
node contracts/deploy_fractional_market.mjs --mainnet       # dry run
FRE_MARKET_APP_ID=1 node contracts/register_fractional_market.mjs --mainnet  # placeholder dry-run plan
FRE_MARKET_APP_ID=1 node contracts/seed_fractional_market.mjs --mainnet --tokens-per-asset=1 --usdc=0 --bid-percent-of-ask=0
FRE_MARKET_APP_ID=1 node contracts/reconcile_fractional_market.mjs --mainnet  # post-launch dry-run audit
```

The seed planner reads public chain state and defaults to no buyback bid and no USDC transfer. Signing and submission require `--execute` plus only the runtime-only `GOV_ADMIN_MNEMONIC`. The configured source wallet must either be the GOV/ADMIN wallet or be rekeyed to it, so the application account can receive approved property-token and USDC liquidity without creating or operating a separate treasury wallet or treasury key. Never place the GOV/ADMIN mnemonic in repository files.

Run the reconciliation audit whenever management scope changes. It compares deployed quote boxes with the current fail-closed ECO scope. Stale listings can only be disabled with the explicit `--mainnet --execute --remove-stale` combination; inventory withdrawal remains a separate reviewed action.
