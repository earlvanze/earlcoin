import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOperatorListingPlan, validateOperatorListingOnChain } from '../scripts/upsert-operator-listing.mjs';

const manifest = {
  organization: {
    slug: 'independent-dao',
    legalName: 'Independent Property DAO LLC',
    legalNameSourceUrl: 'https://example.com/filing',
    legalNameSourceLabel: 'Articles of Organization',
    legalNameVerifiedAt: '2026-09-02T00:00:00Z',
    daoAppId: 7001,
  },
  listing: {
    sourcePropertyId: 'independent-property',
    currentAssetId: 9001,
    assetDecimals: 6,
    assetUnit: 'INDEP',
    address: '1 Independent Way',
    propertyLifecycle: 'independent_fractional',
    governanceUrl: 'https://fre.market/proposals',
    legacyAssetIds: [8001],
  },
};

test('operator onboarding creates a fre.market-governed current-ASA plan', () => {
  const plan = buildOperatorListingPlan(manifest, { activate: true });
  assert.equal(plan.organizations[0].source, 'operator');
  assert.equal(plan.listings[0].governance_system, 'fre_market');
  assert.equal(plan.listings[0].communications_system, 'fre_market');
  assert.equal(plan.listings[0].status, 'active');
  assert.deepEqual(plan.listings[0].legacy_asset_ids, [8001]);
});

test('operator onboarding rejects sole ownership and current/legacy collisions', () => {
  assert.throws(() => buildOperatorListingPlan({
    ...manifest,
    listing: { ...manifest.listing, propertyLifecycle: 'sole_owned' },
  }), /independent_fractional or refractionalized/);
  assert.throws(() => buildOperatorListingPlan({
    ...manifest,
    listing: { ...manifest.listing, legacyAssetIds: [9001] },
  }), /current ASA cannot also be a legacy ASA/);
});

test('operator onboarding verifies the declared current ASA on chain', async () => {
  const plan = buildOperatorListingPlan(manifest, { activate: true });
  const algod = {
    getAssetByID: () => ({
      do: async () => ({ index: 9001, params: { decimals: 6, 'unit-name': 'INDEP', 'default-frozen': false, freeze: null, clawback: null } }),
    }),
  };
  assert.deepEqual(await validateOperatorListingOnChain(plan, { algod }), { assetCount: 1 });
  await assert.rejects(() => validateOperatorListingOnChain(plan, {
    algod: { getAssetByID: () => ({ do: async () => ({ index: 9001, params: { decimals: 6, 'unit-name': 'WRONG', 'default-frozen': false } }) }) },
  }), /manifest expects INDEP/);
});

test('operator onboarding supports non-governable LP interests and secured loans', () => {
  const lp = buildOperatorListingPlan({
    organization: {
      ...manifest.organization,
      slug: 'lunadome-lp',
      organizationType: 'limited_partnership',
      daoAppId: null,
    },
    listing: {
      ...manifest.listing,
      sourcePropertyId: 'lunadome-interest',
      currentAssetId: 9002,
      assetDecimals: 0,
      assetClass: 'limited_partnership_interest',
      ownershipInterestPct: 5.207,
      governanceSystem: 'none',
      governanceReason: 'This economic interest carries no governance rights.',
      governanceUrl: null,
    },
  });
  assert.equal(lp.organizations[0].organization_type, 'limited_partnership');
  assert.equal(lp.listings[0].asset_decimals, 0);
  assert.equal(lp.listings[0].governance_system, 'none');
  assert.equal(lp.listings[0].communications_system, 'operator');

  const loan = buildOperatorListingPlan({
    organization: { ...manifest.organization, slug: 'recovery-loan-dao' },
    listing: { ...manifest.listing, sourcePropertyId: 'umland-loan', currentAssetId: 9003, assetClass: 'secured_loan_interest' },
  });
  assert.equal(loan.listings[0].asset_class, 'secured_loan_interest');
});
