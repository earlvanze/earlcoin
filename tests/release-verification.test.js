import test from 'node:test';
import assert from 'node:assert/strict';
import { validateMarketplacePayload, validateOnChainMarket, validateReleaseEnvironment } from '../scripts/verify-release.mjs';

const validEnvironment = {
  VITE_SITE_URL: 'https://fre.market',
  VITE_SUPABASE_URL: 'https://euvxqnabgvbmbnofefqt.supabase.co',
  VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test-only',
  VITE_FRE_MARKET_APP_ID: '4000000001',
  VITE_NETWORK: 'mainnet',
  VITE_USDC_ASA_ID: '31566704',
  VITE_KYC_REGISTRY_APP_ID: '3547975401',
};

test('release environment requires isolated fre.market production infrastructure', () => {
  const result = validateReleaseEnvironment(validEnvironment);
  assert.equal(result.appId, 4000000001);
  assert.throws(
    () => validateReleaseEnvironment({ ...validEnvironment, VITE_SUPABASE_URL: 'https://inherited.supabase.co' }),
    /VITE_SUPABASE_URL/,
  );
  assert.throws(
    () => validateReleaseEnvironment({ ...validEnvironment, VITE_FRE_MARKET_APP_ID: '0' }),
    /deployed positive application ID/,
  );
  assert.throws(
    () => validateReleaseEnvironment({ ...validEnvironment, VITE_NETWORK: 'testnet' }),
    /mainnet/,
  );
});

test('release marketplace proof requires current fractional ECO assets across multiple entities', () => {
  const property = (assetId, daoAppId) => ({
    assetId,
    assetDecimals: 6,
    dao_app_id: daoAppId,
    manager: 'ECO Systems LLC',
  });
  const result = validateMarketplacePayload([property(1001, 501), property(1002, 502)]);
  assert.deepEqual(result, { currentAssetCount: 2, ecoAssetCount: 2, ecoEntityCount: 2 });
  assert.throws(() => validateMarketplacePayload([property(1001, 501)]), /multiple DAO\/participant entities/);
  assert.throws(() => validateMarketplacePayload([{ assetId: 9001, assetDecimals: 0, manager: 'ECO Systems LLC' }]), /no compatible current fractional ASAs/);
});

test('release chain proof rejects legacy boxes, one-sided quotes, and missing liquidity', () => {
  const valid = {
    desiredAssetIds: [1001, 1002],
    listingCount: 2,
    paused: 0,
    boxQuotes: [
      { assetId: 1001, bidMicro: 900000n, askMicro: 1000000n },
      { assetId: 1002, bidMicro: 1800000n, askMicro: 2000000n },
    ],
    holdings: [
      { assetId: 1001, amount: 5000000n },
      { assetId: 1002, amount: 5000000n },
      { assetId: 31566704, amount: 100000000n },
    ],
  };
  assert.deepEqual(validateOnChainMarket(valid), { assetCount: 2, usdcMicro: 100000000n });
  assert.throws(
    () => validateOnChainMarket({ ...valid, listingCount: 3, boxQuotes: [...valid.boxQuotes, { assetId: 9001, bidMicro: 1n, askMicro: 1n }] }),
    /stale or legacy ASA boxes: 9001/,
  );
  assert.throws(
    () => validateOnChainMarket({ ...valid, boxQuotes: [{ ...valid.boxQuotes[0], bidMicro: 0n }, valid.boxQuotes[1]] }),
    /without two-sided quotes: 1001/,
  );
  assert.throws(
    () => validateOnChainMarket({ ...valid, holdings: valid.holdings.filter((holding) => holding.assetId !== 31566704) }),
    /no USDC buyback liquidity/,
  );
});
