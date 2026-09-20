import test from 'node:test';
import assert from 'node:assert/strict';
import { auditNativeIssuanceManifest, buildNativeIssuancePlan, decimalToBaseUnits } from '../scripts/issue-native-assets.mjs';

const approvedManifest = {
  network: 'mainnet',
  adminAddress: 'EQVAIIFMQCDUWXPGXMDPMBZE4EDK667OTOPYMVJOKFUYSQ6BT2NGSIQOZU',
  assets: [{
    slug: 'one-coolwood-dr',
    issuance: 'new',
    reviewStatus: 'approved',
    legacyAssetIds: [2021905123],
    organization: { legalName: 'Berry LFTY0410 DAO LLC', evidence: 'Reviewed operating agreement' },
    ownership: { evidence: 'Reviewed member resolution', allocations: [{ holder: 'member-1', pct: 100 }] },
    asa: {
      assetName: 'fre.market 1 Coolwood Dr',
      unitName: 'COOLWOOD',
      decimals: 6,
      economicTotal: '200',
      assetUrl: 'https://fre.market/assets/one-coolwood-dr',
    },
  }],
};

test('fractional economic totals convert exactly to ASA base units', () => {
  assert.equal(decimalToBaseUnits('200', 6), 200_000_000n);
  assert.equal(decimalToBaseUnits('5.207', 6), 5_207_000n);
  assert.throws(() => decimalToBaseUnits('1.0000001', 6), /more than 6 decimal places/);
});

test('issuance plans preserve legacy lineage and create six-decimal current assets', () => {
  const [asset] = buildNativeIssuancePlan(approvedManifest);
  assert.equal(asset.total, 200_000_000n);
  assert.equal(asset.decimals, 6);
  assert.match(asset.note, /2021905123/);
});

test('unreviewed supply or ownership cannot reach transaction construction', () => {
  assert.throws(() => buildNativeIssuancePlan({
    ...approvedManifest,
    assets: [{ ...approvedManifest.assets[0], reviewStatus: 'pending' }],
  }), /reviewStatus must be approved/);
  assert.throws(() => buildNativeIssuancePlan({
    ...approvedManifest,
    assets: [{ ...approvedManifest.assets[0], ownership: { evidence: 'OA', allocations: [] } }],
  }), /ownership allocations are required/);
});

test('ownership allocation percentages must be complete and total 100', () => {
  assert.throws(() => buildNativeIssuancePlan({
    ...approvedManifest,
    assets: [{
      ...approvedManifest.assets[0],
      ownership: { evidence: 'OA', allocations: [{ holder: 'member-1', pct: 60 }, { holder: 'member-2', pct: 30 }] },
    }],
  }), /must total 100/);
  assert.throws(() => buildNativeIssuancePlan({
    ...approvedManifest,
    assets: [{
      ...approvedManifest.assets[0],
      ownership: { evidence: 'OA', allocations: [{ holder: '', pct: 100 }] },
    }],
  }), /holder is required/);
});

test('manifest audit reports Coolwood as a native reissue without constructing a transaction', () => {
  const manifest = {
    ...approvedManifest,
    assets: [{
      ...approvedManifest.assets[0],
      reviewStatus: 'pending',
      reviewBlockers: ['Approve a new economic token count'],
      ownership: { evidence: 'Reviewed member resolution', allocations: [] },
      asa: { ...approvedManifest.assets[0].asa, economicTotal: null },
    }],
  };
  const [asset] = auditNativeIssuanceManifest(manifest);
  assert.equal(asset.reissue, true);
  assert.deepEqual(asset.legacyAssetIds, [2021905123]);
  assert.equal(asset.decimals, 6);
  assert.equal(asset.ready, false);
  assert.match(asset.blockers.join(' '), /economic token count/i);
  assert.match(asset.blockers.join(' '), /ownership allocations/i);
});
