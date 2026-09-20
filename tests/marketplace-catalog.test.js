import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  canUseUpstreamMarketplaceFallback,
  fetchMarketplaceRegistry,
  getMarketplaceAuthority,
  getMarketplaceDocuments,
  normalizeMarketplaceRegistryRows,
} from '../src/lib/loftyDeals.js';
import {
  buildLegalEntityTemplate,
  buildMarketplaceCatalogPlan,
  mergeListingForSync,
  mergeOrganizationForSync,
} from '../scripts/sync-marketplace-catalog.mjs';
import { validateCatalogParity, validateCurrentAssetTransferability } from '../scripts/verify-release.mjs';
import { fetchActiveMarketplaceCatalog } from '../contracts/lib/marketplace_catalog.mjs';

const upstream = {
  data: {
    properties: [
      {
        id: 'property-a',
        address: '1 Main St, Cleveland, OH',
        city: 'Cleveland',
        state: 'OH',
        assetId: 101,
        oldAssetId: 91,
        assetDecimals: 6,
        assetUnit: 'PROP101',
        dao_app_id: 1001,
        participant_app_id: 2001,
        manager: 'ECO Systems LLC',
        documents: [
          { title: 'Operating Agreement', targetUrl: 'https://example.com/operating-agreement' },
          { title: 'Unsafe', targetUrl: 'http://example.com/unsafe' },
        ],
        trading: { sell: { min: 32 }, sellOrderTokens: 10 },
      },
      {
        id: 'property-b',
        address: '2 Main St, Detroit, MI',
        city: 'Detroit',
        state: 'MI',
        assetId: 102,
        assetLineage: [92],
        assetDecimals: 6,
        assetUnit: 'PROP102',
        dao_app_id: 1002,
        participant_app_id: 2002,
        manager: 'ECO Systems LLC',
      },
      {
        id: 'former-eco',
        address: '3 Main St',
        assetId: 103,
        assetDecimals: 6,
        assetUnit: 'PROP103',
        dao_app_id: 1003,
        participant_app_id: 2003,
        manager: 'Another Manager LLC',
      },
    ],
  },
};

const legalEntities = {
  'dao-1001-participant-2001': {
    legalName: 'Property One DAO LLC',
    legalNameSourceUrl: 'https://example.com/property-one',
    legalNameSourceLabel: 'Articles of Organization',
    legalNameVerifiedAt: '2026-09-02T00:00:00Z',
  },
  'dao-1002-participant-2002': {
    legalName: 'Property Two DAO LLC',
    legalNameSourceUrl: 'https://example.com/property-two',
    legalNameSourceLabel: 'Articles of Organization',
    legalNameVerifiedAt: '2026-09-02T00:00:00Z',
  },
};

const activeRows = [
  {
    id: 'listing-a',
    source: 'lofty',
    source_property_id: 'property-a',
    current_asset_id: 101,
    asset_decimals: 6,
    asset_unit: 'PROP101',
    address: '1 Main St, Cleveland, OH',
    region: 'OH',
    organization_id: 'organization-a',
    organization_slug: 'dao-1001-participant-2001',
    organization_legal_name: 'Property One DAO LLC',
    organization_legal_name_source_url: 'https://example.com/property-one',
    organization_legal_name_source_label: 'Articles of Organization',
    organization_legal_name_verified_at: '2026-09-02T00:00:00Z',
    organization_display_name: 'Property One',
    organization_manager_name: 'ECO Systems LLC',
    dao_app_id: 1001,
    participant_app_id: 2001,
    legacy_asset_ids: [91],
    metadata: { trading: { sell: { min: 32 } } },
    property_lifecycle: 'lofty_listed',
    governance_system: 'lofty',
    communications_system: 'lofty',
  },
  {
    id: 'listing-b',
    source: 'lofty',
    source_property_id: 'property-b',
    current_asset_id: 102,
    asset_decimals: 6,
    asset_unit: 'PROP102',
    address: '2 Main St, Detroit, MI',
    region: 'MI',
    organization_id: 'organization-b',
    organization_slug: 'dao-1002-participant-2002',
    organization_legal_name: 'Property Two DAO LLC',
    organization_legal_name_source_url: 'https://example.com/property-two',
    organization_legal_name_source_label: 'Articles of Organization',
    organization_legal_name_verified_at: '2026-09-02T00:00:00Z',
    organization_display_name: 'Property Two',
    organization_manager_name: 'ECO Systems LLC',
    dao_app_id: 1002,
    participant_app_id: 2002,
    legacy_asset_ids: [92],
    metadata: {},
    property_lifecycle: 'independent_fractional',
    governance_system: 'fre_market',
    communications_system: 'fre_market',
  },
];

test('catalog plan creates distinct draft DAO entities and only current ECO ASAs', () => {
  const plan = buildMarketplaceCatalogPlan(upstream);
  assert.equal(plan.organizations.length, 2);
  assert.equal(plan.listings.length, 2);
  assert.deepEqual(plan.listings.map((listing) => listing.current_asset_id), [101, 102]);
  assert.deepEqual(plan.listings.map((listing) => listing.legacy_asset_ids), [[91], [92]]);
  assert.deepEqual(plan.listings[0].metadata.documents, [
    { title: 'Operating Agreement', targetUrl: 'https://example.com/operating-agreement' },
  ]);
  assert.ok(plan.organizations.every((organization) => organization.status === 'draft' && organization.legal_name === null));
});

test('public listing documents require valid HTTPS URLs and are deduplicated', () => {
  assert.deepEqual(getMarketplaceDocuments({ documents: [
    { title: ' Articles ', targetUrl: 'https://example.com/articles' },
    { title: 'Duplicate', targetUrl: 'https://example.com/articles' },
    { title: 'Insecure', targetUrl: 'http://example.com/insecure' },
    { title: 'Malformed', targetUrl: 'not-a-url' },
    { targetUrl: 'https://example.com/certificate' },
  ] }), [
    { title: 'Articles', targetUrl: 'https://example.com/articles' },
    { title: 'Property documents', targetUrl: 'https://example.com/certificate' },
  ]);
});

test('activation requires operator-verified legal identities for every DAO LLC', () => {
  assert.throws(
    () => buildMarketplaceCatalogPlan(upstream, { activate: true, legalEntities: {} }),
    /operator-verified legal evidence/,
  );
  const plan = buildMarketplaceCatalogPlan(upstream, { activate: true, legalEntities });
  assert.ok(plan.organizations.every((organization) => organization.status === 'active' && organization.legal_name));
  assert.ok(plan.listings.every((listing) => listing.status === 'active' && listing.activated_at));
  assert.ok(plan.listings.every((listing) => listing.property_lifecycle === 'lofty_listed' && listing.governance_system === 'lofty'));
  const template = buildLegalEntityTemplate(buildMarketplaceCatalogPlan(upstream));
  assert.deepEqual(Object.keys(template), ['dao-1001-participant-2001', 'dao-1002-participant-2002']);
  assert.equal(template['dao-1001-participant-2001'].legalName, null);
});

test('governance follows property status without changing the fre.market settlement venue', () => {
  assert.deepEqual(getMarketplaceAuthority(normalizeMarketplaceRegistryRows([activeRows[0]])[0]), {
    lifecycle: 'lofty_listed',
    governanceSystem: 'lofty',
    communicationsSystem: 'lofty',
    governanceLabel: 'Lofty governance',
    communicationsLabel: 'Lofty official communications',
    governanceUrl: null,
    officialCommunicationsUrl: null,
  });
  assert.equal(
    getMarketplaceAuthority(normalizeMarketplaceRegistryRows([activeRows[1]])[0]).governanceLabel,
    'fre.market governance',
  );
});

test('a routine sync cannot demote active entities or silently replace an active current ASA', () => {
  assert.deepEqual(
    mergeOrganizationForSync(
      { slug: 'dao-1', legal_name: null, legal_name_source_url: null, legal_name_source_label: null, legal_name_verified_at: null, status: 'draft' },
      { legal_name: 'Verified DAO LLC', legal_name_source_url: 'https://example.com', legal_name_source_label: 'Filing', legal_name_verified_at: '2026-09-02T00:00:00Z', status: 'active' },
    ),
    { slug: 'dao-1', legal_name: 'Verified DAO LLC', legal_name_source_url: 'https://example.com', legal_name_source_label: 'Filing', legal_name_verified_at: '2026-09-02T00:00:00Z', status: 'active' },
  );
  assert.throws(
    () => mergeListingForSync(
      { source_property_id: 'property-a', current_asset_id: 102, status: 'draft', activated_at: null },
      { current_asset_id: 101, status: 'active', activated_at: '2026-09-02T00:00:00Z' },
    ),
    /rerun only after review with --activate/,
  );
  assert.equal(
    mergeListingForSync(
      { source_property_id: 'property-a', current_asset_id: 101, status: 'draft', activated_at: null },
      { current_asset_id: 101, status: 'active', activated_at: '2026-09-02T00:00:00Z' },
    ).status,
    'active',
  );
});

test('registry normalization is authoritative and rejects cross-listing legacy collisions', () => {
  const rows = [
    ...activeRows,
    {
      ...activeRows[1],
      id: 'legacy-reintroduced',
      current_asset_id: 91,
      asset_unit: 'LEGACY91',
      organization_id: 'organization-c',
      organization_slug: 'dao-1003-participant-2003',
      dao_app_id: 1003,
      participant_app_id: 2003,
      legacy_asset_ids: [],
    },
  ];
  const properties = normalizeMarketplaceRegistryRows(rows);
  assert.deepEqual(properties.map((property) => property.assetId), [101, 102]);
  assert.equal(properties[0].organizationLegalName, 'Property One DAO LLC');
  assert.equal(properties[0].organizationManagerName, 'ECO Systems LLC');
  assert.deepEqual(properties[0].legacyAssetIds, [91]);
});

test('browser catalog fetch uses only the fre.market Supabase registry', async () => {
  let request = null;
  const properties = await fetchMarketplaceRegistry({
    supabaseUrl: 'https://example.supabase.co/',
    publishableKey: 'sb_publishable_test',
    fetchImpl: async (url, options) => {
      request = { url, options };
      return { ok: true, json: async () => activeRows };
    },
  });
  assert.match(request.url, /^https:\/\/example\.supabase\.co\/rest\/v1\/marketplace_catalog/);
  assert.equal(request.options.headers.apikey, 'sb_publishable_test');
  assert.deepEqual(properties.map((property) => property.assetId), [101, 102]);
  assert.equal(canUseUpstreamMarketplaceFallback(true, false), false);
  assert.equal(canUseUpstreamMarketplaceFallback(true, true), true);
});

test('contract catalog loader rejects foreign registries and returns active current ASAs', async () => {
  await assert.rejects(() => fetchActiveMarketplaceCatalog({
    supabaseUrl: 'https://foreign.supabase.co',
    publishableKey: 'sb_publishable_test',
  }), /Refusing catalog/);
  const properties = await fetchActiveMarketplaceCatalog({
    publishableKey: 'sb_publishable_test',
    fetchImpl: async () => ({ ok: true, json: async () => activeRows }),
  });
  assert.deepEqual(properties.map((property) => property.assetId), [101, 102]);
});

test('release parity requires an exact, legally identified ECO launch catalog', () => {
  const registered = normalizeMarketplaceRegistryRows(activeRows);
  assert.deepEqual(validateCatalogParity(upstream, registered), { assetCount: 2, entityCount: 2 });
  assert.throws(() => validateCatalogParity(upstream, registered.slice(0, 1)), /missing current ECO ASAs: 102/);
  assert.throws(
    () => validateCatalogParity(upstream, [...registered, { ...registered[0], assetId: 999, currentAssetId: 999 }]),
    /stale Lofty ASAs: 999/,
  );
  assert.deepEqual(validateCatalogParity(upstream, [...registered, {
    ...registered[0],
    assetId: 999,
    currentAssetId: 999,
    catalogSource: 'operator',
    governanceSystem: 'fre_market',
  }]), { assetCount: 3, entityCount: 2 });
  assert.throws(
    () => validateCatalogParity(upstream, normalizeMarketplaceRegistryRows([{ ...activeRows[0], organization_legal_name: null }, activeRows[1]])),
    /auditable DAO LLC identity evidence: 101/,
  );
});

test('release accepts directly transferable current ASAs and rejects restricted ones', () => {
  const properties = [{ assetId: 101, assetDecimals: 6 }];
  assert.deepEqual(validateCurrentAssetTransferability(properties, [{
    index: 101,
    params: { decimals: 6, 'default-frozen': false, freeze: null, clawback: null },
  }]), { assetCount: 1 });
  assert.throws(() => validateCurrentAssetTransferability(properties, [{
    index: 101,
    params: { decimals: 6, 'default-frozen': false, freeze: 'FREEZE', clawback: null },
  }]), /has a freeze authority/);
  assert.throws(() => validateCurrentAssetTransferability(properties, [{
    index: 101,
    params: { decimals: 0, 'default-frozen': false, freeze: null, clawback: null },
  }]), /catalog expects 6/);
});

test('catalog migration exposes active reads but no browser write grants', () => {
  const migration = fs.readFileSync(new URL('../supabase/migrations/20260902002000_create_marketplace_catalog.sql', import.meta.url), 'utf8');
  assert.match(migration, /marketplace_asset_lineage/);
  assert.match(migration, /current asset % is already recorded as legacy/);
  assert.match(migration, /status = 'active'/);
  assert.match(migration, /with \(security_invoker = true\)/);
  assert.match(migration, /legal_name_source_url/);
  assert.match(migration, /legal_name_verified_at/);
  assert.match(migration, /property_lifecycle in \('lofty_listed', 'sale_pending', 'independent_fractional', 'refractionalized'\)/);
  assert.match(migration, /underlying_sold/);
  assert.doesNotMatch(migration, /grant (?:insert|update|delete).*marketplace_/i);
});

test('public entity evidence is explicit about verified and pending candidates', () => {
  const evidence = JSON.parse(fs.readFileSync(
    new URL('../config/marketplace-legal-entities.public.json', import.meta.url),
    'utf8',
  ));
  const rows = Object.values(evidence);
  assert.equal(rows.length, 17);
  assert.equal(rows.filter((row) => row.legalName && row.legalNameSourceUrl && row.legalNameVerifiedAt).length, 16);
  assert.deepEqual(
    Object.entries(evidence).filter(([, row]) => !row.legalName).map(([slug]) => slug).sort(),
    ['participant-936709225'],
  );
});

test('marketplace exposes a current-ASA detail route that fails closed for unsupported assets', () => {
  const app = fs.readFileSync(new URL('../src/App.jsx', import.meta.url), 'utf8');
  const listing = fs.readFileSync(new URL('../src/pages/MarketplaceListing.jsx', import.meta.url), 'utf8');
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(app, /path="\/marketplace\/:assetId" element=\{<MarketplaceListing \/>\}/);
  assert.match(listing, /Legacy and unsupported assets do not receive listing pages/);
  assert.match(listing, /getMarketplaceDocuments\(property\)/);
  assert.doesNotMatch(index, /[—–]/);
  assert.match(listing, /replace\(\/\[\\u2014\\u2013\]\/g, '-'\)/);
});

test('catalog CLI supports a no-write activation preflight', () => {
  const script = fs.readFileSync(new URL('../scripts/sync-marketplace-catalog.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(script, /activate && !execute/);
  assert.match(script, /Activation preflight only\. All legal evidence was validated; no catalog rows were written\./);
  assert.match(script, /if \(!execute\) \{/);
  assert.match(script, /await applyMarketplaceCatalogPlan\(plan\)/);
  assert.ok(
    script.indexOf('if (!execute) {') <
      script.indexOf('await applyMarketplaceCatalogPlan(plan)'),
  );
});

test('governance proposal context uses the current catalog, not legacy hardcoded ASAs', () => {
  const source = fs.readFileSync(new URL('../src/pages/CreateProposal.jsx', import.meta.url), 'utf8');
  const proposals = fs.readFileSync(new URL('../src/pages/Proposals.jsx', import.meta.url), 'utf8');
  const releaseVerifier = fs.readFileSync(new URL('../scripts/verify-release.mjs', import.meta.url), 'utf8');
  const migration = fs.readFileSync(
    new URL('../supabase/migrations/20260902003000_scope_governance_to_marketplace.sql', import.meta.url),
    'utf8',
  );
  assert.match(source, /fetchMarketplaceProperties/);
  assert.match(source, /listing_id: selectedListing\.listingId/);
  assert.match(source, /getMarketplaceAuthority\(property\)\.governanceSystem === 'fre_market'/);
  assert.doesNotMatch(source, /usePortfolioData|COOLWOOD_ASA|SOLAR_ASA/);
  assert.match(proposals, /listingsById\[proposal\.listing_id\]/);
  assert.match(proposals, /organizationFilter/);
  assert.match(migration, /alter column listing_id set not null/i);
  assert.match(migration, /listing\.governance_system = 'fre_market'/);
  assert.match(migration, /listing\.property_lifecycle in \('independent_fractional', 'refractionalized'\)/);
  assert.match(migration, /foreign key \(listing_id\) references public\.marketplace_listings\(id\) on delete restrict/i);
  assert.match(migration, /before insert or update on public\.proposals/i);
  assert.match(releaseVerifier, /\['proposals', 'id,listing_id'\]/);
});

test('property-vault document links are served from the internal diligence route', () => {
  assert.deepEqual(getMarketplaceDocuments({
    assetId: 101,
    documents: [{ title: 'Property vault', targetUrl: 'https://properties.earlco.in/property/one' }],
  }), [{ title: 'Property vault', targetUrl: '/diligence/101', isInternalVault: true }]);
});
