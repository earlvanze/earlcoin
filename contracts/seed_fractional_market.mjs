#!/usr/bin/env node
/** Plan or seed the fre.market contract with current ECO fractional ASAs.
 *
 * Dry-run is the default. Mainnet transactions require all of:
 *   --mainnet --execute, a deployed FRE_MARKET_APP_ID, explicit liquidity
 *   flags, and the runtime-only GOV/ADMIN mnemonic. The source wallet must be
 *   the GOV/ADMIN account or be rekeyed to it; no separate treasury key is
 *   accepted or required.
 */
import algosdk from 'algosdk';
import { fetchActiveMarketplaceCatalog } from './lib/marketplace_catalog.mjs';
import { validateFractionalTradingAssets } from '../scripts/verify-release.mjs';
import {
  assertAlgorandNetwork,
  assertFractionalMarketApp,
  inspectFractionalMarketApp,
} from './lib/fractional_market_admin.mjs';

const INDEXER_URL = process.env.INDEXER_URL || 'https://mainnet-idx.4160.nodely.dev';
const ALGOD_URL = process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev';
const USDC_ASA_ID = Number(process.env.USDC_ASA_ID || 31566704);
const KYC_APP_ID = Number(process.env.KYC_REGISTRY_APP_ID || 3547975401);
const DEFAULT_SOURCE = 'EQVAIIFMQCDUWXPGXMDPMBZE4EDK667OTOPYMVJOKFUYSQ6BT2NGSIQOZU';

const flagValue = (name, fallback) => {
  const prefix = `--${name}=`;
  const match = process.argv.find((argument) => argument.startsWith(prefix));
  return match ? match.slice(prefix.length) : fallback;
};

const parseUnits = (value, decimals) => {
  const text = String(value).trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) throw new Error(`Invalid decimal amount: ${value}`);
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > decimals) throw new Error(`${value} exceeds ${decimals} decimals`);
  const amount = BigInt(whole) * (10n ** BigInt(decimals))
    + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  if (amount < 0n || amount > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`Unsafe amount: ${value}`);
  return amount;
};

const execute = process.argv.includes('--execute');
const mainnet = process.argv.includes('--mainnet');
if (execute && !mainnet) throw new Error('--execute requires --mainnet');

const appId = Number(process.env.FRE_MARKET_APP_ID || process.env.VITE_FRE_MARKET_APP_ID || 0);
if (!Number.isSafeInteger(appId) || appId <= 0) throw new Error('FRE_MARKET_APP_ID is required');

const tokensPerAssetText = flagValue('tokens-per-asset', '1');
const usdcText = flagValue('usdc', '0');
const bidPercent = Number(flagValue('bid-percent-of-ask', '0'));
if (!Number.isFinite(bidPercent) || bidPercent < 0 || bidPercent > 100) {
  throw new Error('--bid-percent-of-ask must be between 0 and 100');
}

const sourceAddress = process.env.FRE_MARKET_SOURCE_ADDRESS || DEFAULT_SOURCE;
if (!algosdk.isValidAddress(sourceAddress)) throw new Error('FRE_MARKET_SOURCE_ADDRESS is invalid');
const appAddress = algosdk.getApplicationAddress(appId);
const algod = new algosdk.Algodv2('', ALGOD_URL, '');

const [catalog, accountResponse] = await Promise.all([
  fetchActiveMarketplaceCatalog(),
  fetch(`${INDEXER_URL}/v2/accounts/${sourceAddress}`),
]);
if (!accountResponse.ok) throw new Error(`Indexer returned ${accountResponse.status}`);

const accountPayload = await accountResponse.json();
const holdings = new Map((accountPayload.account?.assets || []).map((holding) => [Number(holding['asset-id']), BigInt(holding.amount || 0)]));
const currentAssets = await Promise.all(
  catalog.map((property) => algod.getAssetByID(property.assetId).do()),
);
validateFractionalTradingAssets(catalog, currentAssets);

const listings = catalog
  .map((property) => {
    const decimals = Number(property.assetDecimals);
    const inventoryBase = parseUnits(tokensPerAssetText, decimals);
    const askMicro = Math.round(Number(property?.trading?.sell?.min || 0) * 1_000_000);
    const bidMicro = bidPercent > 0 ? Math.floor(askMicro * bidPercent / 100) : 0;
    const availableBase = holdings.get(Number(property.assetId)) || 0n;
    return {
      assetId: Number(property.assetId),
      unit: property.assetUnit,
      address: property.address,
      decimals,
      inventoryBase,
      availableBase,
      askMicro,
      bidMicro,
      eligible: askMicro > 0 && inventoryBase > 0n && availableBase >= inventoryBase,
    };
  });

const eligible = listings.filter((listing) => listing.eligible);
const missing = listings.filter((listing) => !listing.eligible);
const inventoryAskValueMicro = eligible.reduce(
  (total, listing) => total + (listing.inventoryBase * BigInt(listing.askMicro)) / (10n ** BigInt(listing.decimals)),
  0n,
);
const usdcBase = parseUnits(usdcText, 6);

console.table(eligible.map((listing) => ({
  assetId: listing.assetId,
  unit: listing.unit,
  tokens: tokensPerAssetText,
  bid: listing.bidMicro / 1_000_000,
  ask: listing.askMicro / 1_000_000,
})));
console.log(JSON.stringify({
  execute,
  appId,
  appAddress,
  sourceAddress,
  eligibleCurrentAssets: eligible.length,
  unavailableCurrentAssets: missing.map(({ assetId, unit }) => ({ assetId, unit })),
  tokensPerAsset: tokensPerAssetText,
  inventoryAskValueUsdc: Number(inventoryAskValueMicro) / 1_000_000,
  usdcToSeed: Number(usdcBase) / 1_000_000,
  bidPercentOfAsk: bidPercent,
}, null, 2));

if (!execute) {
  console.log('Dry run only. No transaction was signed or submitted.');
  process.exit(0);
}
if (!eligible.length) throw new Error('No eligible current-ASA inventory');

const adminMnemonic = (process.env.GOV_ADMIN_MNEMONIC || '').trim().replace(/\s+/g, ' ');
if (!adminMnemonic) throw new Error('Runtime GOV_ADMIN_MNEMONIC is required');
const admin = algosdk.mnemonicToSecretKey(adminMnemonic);
const adminAddress = typeof admin.addr === 'string' ? admin.addr : algosdk.encodeAddress(admin.addr.publicKey);

assertAlgorandNetwork(await algod.getTransactionParams().do(), 'mainnet-v1.0');
const sourceAccount = await algod.accountInformation(sourceAddress).do();
const sourceAuthority = sourceAccount['auth-addr'] || sourceAddress;
if (sourceAuthority !== adminAddress) {
  throw new Error('Source wallet must be GOV/ADMIN or rekeyed to GOV/ADMIN; separate treasury signers are not supported');
}
const inspection = await inspectFractionalMarketApp({
  algod,
  appId,
  adminAddress,
  usdcAsaId: USDC_ASA_ID,
  kycAppId: KYC_APP_ID,
});
assertFractionalMarketApp(inspection);
const appAccount = await algod.accountInformation(appAddress).do();
const appOptedAssetIds = new Set((appAccount.assets || []).map((holding) => Number(holding['asset-id'])));
const missingOptIns = eligible
  .map((listing) => listing.assetId)
  .filter((assetId) => !appOptedAssetIds.has(assetId));
if (!appOptedAssetIds.has(USDC_ASA_ID)) missingOptIns.push(USDC_ASA_ID);
if (missingOptIns.length) {
  throw new Error(`Market app is not opted into required ASAs: ${missingOptIns.join(', ')}. Run registration before seeding.`);
}
const missingQuoteBoxes = [];
for (const listing of eligible) {
  try {
    await algod.getApplicationBoxByName(appId, algosdk.encodeUint64(listing.assetId)).do();
  } catch {
    missingQuoteBoxes.push(listing.assetId);
  }
}
if (missingQuoteBoxes.length) {
  throw new Error(`Market app is missing quote boxes for current ASAs: ${missingQuoteBoxes.join(', ')}. Run registration before seeding.`);
}

for (const listing of eligible) {
  const params = await algod.getTransactionParams().do();
  const boxName = algosdk.encodeUint64(listing.assetId);
  const setQuote = algosdk.makeApplicationCallTxnFromObject({
    from: adminAddress,
    appIndex: appId,
    appArgs: [new TextEncoder().encode('set_asset'), algosdk.encodeUint64(listing.bidMicro), algosdk.encodeUint64(listing.askMicro)],
    foreignAssets: [listing.assetId],
    boxes: [{ appIndex: 0, name: boxName }],
    suggestedParams: params,
  });
  const transfer = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    from: sourceAddress,
    to: appAddress,
    assetIndex: listing.assetId,
    amount: Number(listing.inventoryBase),
    suggestedParams: params,
  });
  algosdk.assignGroupID([setQuote, transfer]);
  const signed = [setQuote.signTxn(admin.sk), transfer.signTxn(admin.sk)];
  const { txId } = await algod.sendRawTransaction(signed).do();
  await algosdk.waitForConfirmation(algod, txId, 8);
  console.log(`Seeded current ASA ${listing.assetId}`);
}

if (usdcBase > 0n) {
  if ((holdings.get(USDC_ASA_ID) || 0n) < usdcBase) throw new Error('Inventory wallet has insufficient USDC');
  const params = await algod.getTransactionParams().do();
  const transfer = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    from: sourceAddress,
    to: appAddress,
    assetIndex: USDC_ASA_ID,
    amount: Number(usdcBase),
    suggestedParams: params,
  });
  const { txId } = await algod.sendRawTransaction(transfer.signTxn(admin.sk)).do();
  await algosdk.waitForConfirmation(algod, txId, 8);
  console.log(`Seeded ${usdcText} USDC`);
}
