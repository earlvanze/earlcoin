#!/usr/bin/env node
/** Audit the deployed allowlist against the current ECO portfolio.
 *
 * Read-only by default. Removing stale quote boxes requires all of:
 *   --mainnet --execute --remove-stale and the runtime admin mnemonic.
 * Removing a quote disables direct contract trading but leaves any inventory
 * in the application account for a separately reviewed withdrawal.
 */
import algosdk from 'algosdk';
import { fetchActiveMarketplaceCatalog } from './lib/marketplace_catalog.mjs';
import { planListingReconciliation } from '../src/lib/fractionalMarket.js';
import {
  assertAlgorandNetwork,
  assertFractionalMarketApp,
  inspectFractionalMarketApp,
} from './lib/fractional_market_admin.mjs';

const ALGOD_URL = process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev';
const USDC_ASA_ID = Number(process.env.USDC_ASA_ID || 31566704);
const KYC_APP_ID = Number(process.env.KYC_REGISTRY_APP_ID || 3547975401);
const appId = Number(process.env.FRE_MARKET_APP_ID || process.env.VITE_FRE_MARKET_APP_ID || 0);
const execute = process.argv.includes('--execute');
const mainnet = process.argv.includes('--mainnet');
const removeStale = process.argv.includes('--remove-stale');

if (!Number.isSafeInteger(appId) || appId <= 0) throw new Error('FRE_MARKET_APP_ID is required');
if (execute && (!mainnet || !removeStale)) {
  throw new Error('--execute requires --mainnet --remove-stale');
}

const algod = new algosdk.Algodv2('', ALGOD_URL, '');
const [currentProperties, boxesResponse, inspection] = await Promise.all([
  fetchActiveMarketplaceCatalog(),
  algod.getApplicationBoxes(appId).max(1000).do(),
  inspectFractionalMarketApp({
    algod,
    appId,
    usdcAsaId: USDC_ASA_ID,
    kycAppId: KYC_APP_ID,
  }),
]);
const propertyByAssetId = new Map(currentProperties.map((property) => [property.assetId, property]));
const plan = planListingReconciliation(
  currentProperties.map((property) => property.assetId),
  (boxesResponse.boxes || []).map((box) => box.name),
);

console.log(JSON.stringify({
  execute,
  appId,
  targetActiveFreMarketAssets: plan.target.length,
  listedAssets: plan.listed.length,
  missingAssets: plan.missing.map((assetId) => ({
    assetId,
    unit: propertyByAssetId.get(assetId)?.assetUnit || null,
  })),
  staleAssets: plan.stale,
  invalidBoxNames: plan.invalidBoxNames,
  contractChecks: inspection.checks,
}, null, 2));

if (plan.invalidBoxNames) throw new Error('Unknown box schema detected; refusing reconciliation');
if (!execute) {
  console.log('Dry run only. No quote box was removed.');
  process.exit(0);
}
if (!plan.stale.length) {
  console.log('No stale listings to remove.');
  process.exit(0);
}

const mnemonic = (process.env.GOV_ADMIN_MNEMONIC || '').trim().replace(/\s+/g, ' ');
if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC is required only for --execute');
const admin = algosdk.mnemonicToSecretKey(mnemonic);
const adminAddress = typeof admin.addr === 'string' ? admin.addr : algosdk.encodeAddress(admin.addr.publicKey);
assertAlgorandNetwork(await algod.getTransactionParams().do(), 'mainnet-v1.0');
const signedInspection = await inspectFractionalMarketApp({
  algod,
  appId,
  adminAddress,
  usdcAsaId: USDC_ASA_ID,
  kycAppId: KYC_APP_ID,
});
assertFractionalMarketApp(signedInspection);

for (const assetId of plan.stale) {
  const boxName = algosdk.encodeUint64(assetId);
  const params = await algod.getTransactionParams().do();
  const transaction = algosdk.makeApplicationCallTxnFromObject({
    from: adminAddress,
    appIndex: appId,
    appArgs: [new TextEncoder().encode('remove_asset')],
    foreignAssets: [assetId],
    boxes: [{ appIndex: 0, name: boxName }],
    suggestedParams: params,
  });
  const { txId } = await algod.sendRawTransaction(transaction.signTxn(admin.sk)).do();
  await algosdk.waitForConfirmation(algod, txId, 8);
  console.log(`Disabled stale ASA ${assetId}`);
}
