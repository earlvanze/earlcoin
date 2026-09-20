import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  assetIdFromBoxName,
  buildFractionalTradeGroup,
  calculateSettlementMicro,
  evaluateTradeReadiness,
  parseTokenAmount,
  planListingReconciliation,
  priceToMicroUsdc,
  quoteFromBytes,
  enrichPropertiesWithOnChainMarket,
} from '../src/lib/fractionalMarket.js';
import { assertAlgorandNetwork } from '../contracts/lib/fractional_market_admin.mjs';
import { validateFractionalTradingAssets } from '../scripts/verify-release.mjs';

const TEST_SENDER = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAY5HFKQ';
const TEST_PARAMS = {
  fee: 1000,
  firstRound: 1,
  lastRound: 1001,
  genesisHash: 'wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=',
  genesisID: 'mainnet-v1.0',
  flatFee: false,
};

test('execution guard rejects an Algorand network mismatch', () => {
  assert.doesNotThrow(() => assertAlgorandNetwork(TEST_PARAMS, 'mainnet-v1.0'));
  assert.throws(
    () => assertAlgorandNetwork(TEST_PARAMS, 'testnet-v1.0'),
    /network mismatch/,
  );
});

test('buy group pays USDC and identifies the current property ASA', () => {
  const [appCall, transfer] = buildFractionalTradeGroup({
    sender: TEST_SENDER,
    appId: 4001,
    kycAppId: 5001,
    propertyAssetId: 3686989674,
    currentPropertyAssetIds: [3686989674],
    usdcAssetId: 31566704,
    side: 'buy',
    amountBaseUnits: 1_000_000n,
    settlementMicroUsdc: 52_340_000n,
    suggestedParams: TEST_PARAMS,
  });

  assert.equal(new TextDecoder().decode(appCall.appArgs[0]), 'buy');
  assert.deepEqual(appCall.appForeignApps, [5001]);
  assert.deepEqual(appCall.appForeignAssets, [3686989674, 31566704]);
  assert.equal(assetIdFromBoxName(appCall.boxes[0].name), 3686989674);
  assert.equal(transfer.assetIndex, 31566704);
  assert.equal(transfer.amount, 52_340_000);
  assert.deepEqual(appCall.group, transfer.group);
});

test('sell group transfers the selected current property ASA', () => {
  const [, transfer] = buildFractionalTradeGroup({
    sender: TEST_SENDER,
    appId: 4001,
    kycAppId: 5001,
    propertyAssetId: 3686989674,
    currentPropertyAssetIds: [3686989674],
    usdcAssetId: 31566704,
    side: 'sell',
    amountBaseUnits: 250_000n,
    settlementMicroUsdc: 12_500_000n,
    suggestedParams: TEST_PARAMS,
  });

  assert.equal(transfer.assetIndex, 3686989674);
  assert.equal(transfer.amount, 250_000);
});

test('trade group rejects invalid sides and unsafe base-unit amounts', () => {
  const common = {
    sender: TEST_SENDER,
    appId: 4001,
    kycAppId: 5001,
    propertyAssetId: 3686989674,
    currentPropertyAssetIds: [3686989674],
    usdcAssetId: 31566704,
    amountBaseUnits: 1n,
    settlementMicroUsdc: 1n,
    suggestedParams: TEST_PARAMS,
  };
  assert.throws(() => buildFractionalTradeGroup({ ...common, side: 'legacy' }), /buy or sell/);
  assert.throws(
    () => buildFractionalTradeGroup({ ...common, side: 'buy', currentPropertyAssetIds: [3686988584] }),
    /current-asset allowlist/,
  );
  assert.throws(
    () => buildFractionalTradeGroup({ ...common, side: 'buy', amountBaseUnits: BigInt(Number.MAX_SAFE_INTEGER) + 1n }),
    /safe integer/,
  );
});

test('six-decimal property token input settles at an exact USDC-micro quote', () => {
  const amount = parseTokenAmount('1.25', 6);
  const price = priceToMicroUsdc(31.98);
  assert.equal(amount, 1_250_000n);
  assert.equal(price, 31_980_000n);
  assert.equal(calculateSettlementMicro(amount, 6, price), 39_975_000n);
});

test('whole-share ASAs settle without inventing fractional units', () => {
  assert.equal(parseTokenAmount('2', 0), 2n);
  assert.equal(parseTokenAmount('2.5', 0), null);
  assert.equal(calculateSettlementMicro(2n, 0, 50_000_000n), 100_000_000n);
});

test('contract registration and release checks reject zero-decimal property ASAs', () => {
  const properties = [{ assetId: 9001, assetDecimals: 0 }];
  const assets = [{ index: 9001, params: { decimals: 0, 'default-frozen': false, freeze: null, clawback: null } }];
  assert.throws(
    () => validateFractionalTradingAssets(properties, assets),
    /zero-decimal or invalid ASAs: 9001/,
  );
});

test('on-chain listing and admin registration independently require fractional ASAs', () => {
  const contract = fs.readFileSync(new URL('../contracts/fractional_market.py', import.meta.url), 'utf8');
  const registration = fs.readFileSync(new URL('../contracts/register_fractional_market.mjs', import.meta.url), 'utf8');
  assert.match(contract, /Assert\(asset_decimals\.value\(\) > Int\(0\)\)/);
  assert.match(contract, /Assert\(asset_id != usdc_asa\)/);
  assert.ok(
    registration.indexOf('validateFractionalTradingAssets(currentProperties, currentAssets)')
      < registration.indexOf("process.env.GOV_ADMIN_MNEMONIC"),
  );
});

test('catalog enrichment uses only fre.market boxes and contract inventory', async () => {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(0, 49_000_000n, false);
  view.setBigUint64(8, 50_000_000n, false);
  const client = {
    accountInformation: () => ({ do: async () => ({ assets: [{ 'asset-id': 101, amount: 7 }] }) }),
    getApplicationBoxByName: () => ({ do: async () => ({ value: bytes }) }),
  };
  const [property] = await enrichPropertiesWithOnChainMarket({
    properties: [{ assetId: 101, assetDecimals: 0, trading: { sell: { min: 999 } } }],
    appId: 4001,
    algodClient: client,
  });
  assert.deepEqual(property.marketQuote, {
    bidMicro: 49_000_000n,
    askMicro: 50_000_000n,
    listed: true,
    inventoryBaseUnits: 7n,
  });
});

test('amount parsing rejects zero, excess precision, and non-numeric input', () => {
  assert.equal(parseTokenAmount('0', 6), null);
  assert.equal(parseTokenAmount('1.0000001', 6), null);
  assert.equal(parseTokenAmount('all', 6), null);
});

test('trade readiness fails closed across asset changes and missing receiver opt-ins', () => {
  const readyMarket = {
    assetId: 101,
    listed: true,
    marketProperty: 10_000_000n,
    marketUsdc: 100_000_000n,
    walletProperty: 2_000_000n,
    walletUsdc: 100_000_000n,
    walletPropertyOpted: true,
    walletUsdcOpted: true,
    registry: { active: true },
  };
  const common = {
    market: readyMarket,
    amountBase: 1_000_000n,
    settlementMicro: 20_000_000n,
    marketAppId: 4001,
    isConnected: true,
    kycVerified: true,
    submitting: false,
  };

  assert.equal(evaluateTradeReadiness({ ...common, selectedAssetId: 101, side: 'buy' }).canTrade, true);
  assert.equal(evaluateTradeReadiness({ ...common, selectedAssetId: 102, side: 'buy' }).canTrade, false);
  assert.equal(evaluateTradeReadiness({
    ...common,
    selectedAssetId: 101,
    side: 'sell',
    market: { ...readyMarket, walletUsdcOpted: false },
  }).canTrade, false);
});

test('bid and ask decode independently from an on-chain listing box', () => {
  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setBigUint64(0, 30_000_000n, false);
  view.setBigUint64(8, 32_000_000n, false);
  assert.deepEqual(quoteFromBytes(bytes), { bidMicro: 30_000_000n, askMicro: 32_000_000n });
  assert.equal(quoteFromBytes(bytes.slice(0, 8)), null);
});

test('listing reconciliation identifies missing and stale current-ASA boxes', () => {
  const encode = (value) => {
    const bytes = new Uint8Array(8);
    new DataView(bytes.buffer).setBigUint64(0, BigInt(value), false);
    return bytes;
  };
  const plan = planListingReconciliation(
    [101, 102],
    [encode(101), encode(9001), new Uint8Array(7)],
  );

  assert.equal(assetIdFromBoxName(encode(101)), 101);
  assert.deepEqual(plan.missing, [102]);
  assert.deepEqual(plan.stale, [9001]);
  assert.equal(plan.invalidBoxNames, 1);
});
