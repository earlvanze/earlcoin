import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCurrentWalletPortfolio, buildMarketplaceOverview } from '../src/lib/marketplacePortfolio.js';

const properties = [
  { assetId: 1001, assetDecimals: 6, entityKey: 'app:501', state: 'AR', marketQuote: { askMicro: 1_250_000n, inventoryBaseUnits: 20_000_000n } },
  { assetId: 1002, assetDecimals: 6, entityKey: 'app:502', state: 'MI', marketQuote: { askMicro: 2_000_000n, inventoryBaseUnits: 10_000_000n } },
];

test('market overview is derived from the current launch universe', () => {
  assert.deepEqual(buildMarketplaceOverview(properties), {
    assetCount: 2,
    entityCount: 2,
    stateCount: 2,
    quotedAssets: 2,
    availableTokens: 30,
    availableValue: 45,
  });
});

test('wallet portfolio admits only exact current asset IDs', () => {
  const holdings = buildCurrentWalletPortfolio(properties, [
    { 'asset-id': 1001, amount: 2500000 },
    { 'asset-id': 9001, amount: 999000000 },
  ]);
  assert.equal(holdings.length, 1);
  assert.equal(holdings[0].assetId, 1001);
  assert.equal(holdings[0].tokens, 2.5);
  assert.equal(holdings[0].estimatedValue, 3.125);
  assert.equal(holdings.some((holding) => holding.assetId === 9001), false);
});
