#!/usr/bin/env node
/** Register current ECO Systems fractional ASAs and their live minimum ask.
 * Defaults to a read-only plan. Transactions require --mainnet --execute.
 */
import algosdk from 'algosdk';
import { fetchActiveMarketplaceCatalog } from './lib/marketplace_catalog.mjs';
import { validateFractionalTradingAssets } from '../scripts/verify-release.mjs';
import {
  assertAlgorandNetwork,
  assertFractionalMarketApp,
  inspectFractionalMarketApp,
} from './lib/fractional_market_admin.mjs';

const appId = Number(process.env.FRE_MARKET_APP_ID || process.env.VITE_FRE_MARKET_APP_ID || 0);
const usdcAsaId = Number(process.env.USDC_ASA_ID || 31566704);
const kycAppId = Number(process.env.KYC_REGISTRY_APP_ID || 3547975401);
const execute = process.argv.includes('--execute');
const mainnet = process.argv.includes('--mainnet');
if (execute && !mainnet) throw new Error('--execute requires --mainnet');
if (!appId) throw new Error('FRE_MARKET_APP_ID is required');

const algod = new algosdk.Algodv2('', process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev', '');
const appAddress = algosdk.getApplicationAddress(appId);

const currentProperties = await fetchActiveMarketplaceCatalog();
const currentAssets = await Promise.all(
  currentProperties.map((property) => algod.getAssetByID(property.assetId).do()),
);
validateFractionalTradingAssets(currentProperties, currentAssets);

const listings = currentProperties
  .map((property) => ({
    assetId: Number(property.assetId),
    assetUnit: property.assetUnit,
    address: property.address,
    // Buybacks remain disabled until the app is deliberately funded with USDC.
    bidMicro: 0,
    askMicro: Math.round(Number(property?.trading?.sell?.min || 0) * 1_000_000),
  }))
  .filter((listing) => Number.isSafeInteger(listing.assetId) && listing.assetId > 0 && listing.askMicro > 0);

console.table(listings);
console.log(`Plan: ${listings.length} active fre.market fractional ASAs for app ${appId}. Execute: ${execute}`);
if (!execute) process.exit(0);

const mnemonic = (process.env.GOV_ADMIN_MNEMONIC || '').trim().replace(/\s+/g, ' ');
if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC is required only for --execute');
const account = algosdk.mnemonicToSecretKey(mnemonic);
const sender = typeof account.addr === 'string' ? account.addr : algosdk.encodeAddress(account.addr.publicKey);
assertAlgorandNetwork(await algod.getTransactionParams().do(), 'mainnet-v1.0');
const inspection = await inspectFractionalMarketApp({
  algod,
  appId,
  adminAddress: sender,
  usdcAsaId,
  kycAppId,
});
assertFractionalMarketApp(inspection);
const appAccount = await algod.accountInformation(appAddress).do();
const opted = new Set((appAccount.assets || []).map((holding) => Number(holding['asset-id'])));

for (const listing of listings) {
  const boxName = algosdk.encodeUint64(listing.assetId);
  let listed = false;
  try { await algod.getApplicationBoxByName(appId, boxName).do(); listed = true; } catch { /* new listing */ }
  const transactions = [];
  if (!listed || !opted.has(listing.assetId)) {
    const funding = await algod.getTransactionParams().do();
    transactions.push(algosdk.makePaymentTxnWithSuggestedParamsFromObject({ from: sender, to: appAddress, amount: (!listed ? 15_000 : 0) + (!opted.has(listing.assetId) ? 101_000 : 0), suggestedParams: funding }));
  }
  const setParams = await algod.getTransactionParams().do();
  transactions.push(algosdk.makeApplicationCallTxnFromObject({ from: sender, appIndex: appId, appArgs: [new TextEncoder().encode('set_asset'), algosdk.encodeUint64(listing.bidMicro), algosdk.encodeUint64(listing.askMicro)], foreignAssets: [listing.assetId], boxes: [{ appIndex: 0, name: boxName }], suggestedParams: setParams }));
  if (!opted.has(listing.assetId)) {
    const optinParams = await algod.getTransactionParams().do();
    optinParams.fee = 2000;
    optinParams.flatFee = true;
    transactions.push(algosdk.makeApplicationCallTxnFromObject({ from: sender, appIndex: appId, appArgs: [new TextEncoder().encode('admin_optin')], foreignAssets: [listing.assetId], suggestedParams: optinParams }));
  }
  algosdk.assignGroupID(transactions);
  const signed = transactions.map((transaction) => transaction.signTxn(account.sk));
  const { txId } = await algod.sendRawTransaction(signed).do();
  await algosdk.waitForConfirmation(algod, txId, 8);
  console.log(`Registered current ASA ${listing.assetId}`);
}
