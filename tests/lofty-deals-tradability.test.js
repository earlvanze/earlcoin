import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMarketplaceIdSet,
  buildLoftyPropertyLookup,
  countMarketplaceEntities,
  attachLoftyPropertyMeta,
  extractMarketplaceProperties,
  getEntityContractLabel,
  isEcoManagedProperty,
  joinCurrentPropertiesWithPools,
  selectUpstreamLaunchProperties,
  shouldIncludeTradableDeal,
} from '../src/lib/loftyDeals.js';

test('tradability accepts only canonical fractional assetId values', () => {
  const marketplaceIds = buildMarketplaceIdSet([
    { assetId: 1001, assetDecimals: 6, oldAssetId: 9001, assetLineage: [8001] },
    { assetId: 1002, assetDecimals: 6, newAssetId: 9002 },
  ]);

  assert.deepEqual([...marketplaceIds], ['1001', '1002']);

  assert.equal(
    shouldIncludeTradableDeal({ listingStatus: 'Active', assetId: 1001 }, marketplaceIds),
    true,
  );

  assert.equal(
    shouldIncludeTradableDeal({ listingStatus: 'Active', assetId: 9001 }, marketplaceIds),
    false,
  );

  assert.equal(
    shouldIncludeTradableDeal({ listingStatus: 'Paused', assetId: 1001 }, marketplaceIds),
    false,
  );

  assert.equal(
    shouldIncludeTradableDeal({ listingStatus: 'Active', assetId: 7777, newAssetId: 1002 }, marketplaceIds),
    false,
  );

  assert.equal(shouldIncludeTradableDeal({ listingStatus: 'Active', assetId: 1001 }, new Set()), false);
});

test('attachLoftyPropertyMeta carries tradability fields from LoftyAssist matches', () => {
  const loftyLookup = buildLoftyPropertyLookup([
    {
      property: {
        address: '3514 W 123rd St, Cleveland, OH 44111',
        id: 'lofty-123',
        slug: '3514-w-123rd-st',
        assetId: 310079703,
        assetDecimals: 6,
        newAssetId: 2834558381,
        listingStatus: 'Active',
      },
    },
  ]);

  const [enriched] = attachLoftyPropertyMeta([
    { address: '3514 W 123rd St, Cleveland, OH 44111' },
  ], loftyLookup);

  assert.equal(enriched.property_id, 'lofty-123');
  assert.equal(enriched.slug, '3514-w-123rd-st');
  assert.equal(enriched.assetId, 310079703);
  assert.equal(enriched.newAssetId, null);
  assert.equal(enriched.listingStatus, 'Active');
});

test('marketplace extraction rejects non-fractional assets and records legacy IDs', () => {
  const [current] = extractMarketplaceProperties({ data: { properties: [
    { assetId: 3687579778, assetDecimals: 6, oldAssetId: 3158208544, assetLineage: [3000000000] },
    { assetId: 99, assetDecimals: 0 },
    { assetId: 100 },
  ] } });

  assert.equal(current.assetId, 3687579778);
  assert.deepEqual(current.legacyAssetIds, [3158208544, 3000000000]);
});

test('marketplace fails closed when one record identifies another assetId as legacy', () => {
  const properties = extractMarketplaceProperties({ data: { properties: [
    { assetId: 7001, assetDecimals: 6 },
    { assetId: 7002, assetDecimals: 6, oldAssetId: 7001 },
  ] } });

  assert.deepEqual(properties.map((property) => property.assetId), [7002]);
});

test('marketplace preserves each DAO and participant application pairing as a distinct entity', () => {
  const properties = extractMarketplaceProperties({ data: { properties: [
    { assetId: 101, assetDecimals: 6, dao_app_id: 501, participant_app_id: 601 },
    { assetId: 102, assetDecimals: 6, dao_app_id: 502, participant_app_id: 602 },
    { assetId: 103, assetDecimals: 6, dao_app_id: '', participant_app_id: 603 },
    { assetId: 104, assetDecimals: 6, dao_app_id: 501, participant_app_id: 604 },
  ] } });

  assert.equal(countMarketplaceEntities(properties), 4);
  assert.equal(getEntityContractLabel(properties[0]), 'DAO app 501 · Participant app 601');
  assert.equal(getEntityContractLabel(properties[2]), 'Participant app 603');
  assert.deepEqual(properties[0].entityContractIds, [501, 601]);
  assert.equal(properties[0].entityKey, 'app:501|app:601');
  assert.equal(properties[0].currentAssetId, 101);
});

test('ECO Systems scope prefers structured current-manager data', () => {
  assert.equal(isEcoManagedProperty({ manager: 'ECO Systems LLC', updates: 'Old S&P record.' }), true);
  assert.equal(isEcoManagedProperty({ manager: 'S&P Property Management LLC', updates: 'Old ECO Systems record.' }), false);
});

test('development upstream fallback is ECO-scoped without filtering the owned catalog', () => {
  const eco = { assetId: 101, assetDecimals: 6, manager: 'ECO Systems LLC' };
  const independent = { assetId: 102, assetDecimals: 6, manager: 'Independent Manager LLC' };
  assert.deepEqual(selectUpstreamLaunchProperties([eco, independent]), [eco]);
});

test('property launch excludes DAO-only lending instruments', () => {
  assert.equal(isEcoManagedProperty({
    isDaoOnly: true,
    manager: 'ECO Systems LLC',
    address: 'Earl DAO',
  }), false);
});

test('ECO Systems scope uses the newest decisive management evidence', () => {
  assert.equal(isEcoManagedProperty({ updates: [
    '- **Property Update (07/31/2026):** management fee due to ECO Systems LLC: $115.40',
    '- **Property Update (01/01/2025):** Managed by another operator.',
  ].join('\n') }), true);

  assert.equal(isEcoManagedProperty({ updates: [
    '- **Property Update (07/21/2026):** The winning vote is: For – Approve transition to S&P Property Management LLC.',
    '- **Property Update (07/16/2026):** Earl Co - ECO Systems LLC',
  ].join('\n') }), false);

  assert.equal(isEcoManagedProperty({ updates: [
    '- **Property Update (06/30/2026):** The winning vote is: A) switch PM to ECO Systems.',
    '- **Property Update (06/16/2026):** Our current PM, Whalec Property Management, would like to stop managing.',
  ].join('\n') }), true);

  assert.equal(isEcoManagedProperty({
    updates: '- **Property Update (07/14/2026):** ## S&P Property Management LLC\nOld ECO Systems record.',
  }), false);
  assert.equal(isEcoManagedProperty({ updates: 'A historical proposal merely mentions ECO Systems.' }), false);
});

test('LP metadata enriches only the matching current assetId', () => {
  const current = [{ assetId: 2001 }, { assetId: 2002 }];
  const pools = [
    { property: { assetId: 2001 }, apps: { contracts: { admin: 10, lpInterface: 11 } } },
    { property: { assetId: 9001 }, apps: { contracts: { admin: 90, lpInterface: 91 } } },
  ];
  const joined = joinCurrentPropertiesWithPools(current, pools);
  assert.equal(joined[0].liquidityPool.apps.contracts.admin, 10);
  assert.deepEqual(joined[1].liquidityPool, {});
  assert.equal(joined.some((item) => item.property.assetId === 9001), false);
});
