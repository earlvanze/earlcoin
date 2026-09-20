#!/usr/bin/env node
/** Deploy the fre.market current-fractional-ASA contract.
 *
 * No transaction is sent unless --execute and exactly one network flag are
 * supplied. This script never deletes or updates an existing application.
 */
import algosdk from 'algosdk';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  assertAlgorandNetwork,
  assertFractionalMarketApp,
  inspectFractionalMarketApp,
} from './lib/fractional_market_admin.mjs';

const execute = process.argv.includes('--execute');
const isMainnet = process.argv.includes('--mainnet');
const isTestnet = process.argv.includes('--testnet');
if (isMainnet === isTestnet) throw new Error('Choose exactly one of --mainnet or --testnet');

const algodUrl = isTestnet ? 'https://testnet-api.algonode.cloud' : (process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev');
const usdcAsaId = Number(process.env.USDC_ASA_ID || (isTestnet ? 10458941 : 31566704));
const kycAppId = Number(process.env.KYC_REGISTRY_APP_ID || (isMainnet ? 3547975401 : 0));
const directory = path.dirname(fileURLToPath(import.meta.url));
const approvalTeal = fs.readFileSync(path.join(directory, 'build/fractional_market_approval.teal'), 'utf8');
const clearTeal = fs.readFileSync(path.join(directory, 'build/fractional_market_clear.teal'), 'utf8');

console.log(JSON.stringify({ network: isMainnet ? 'mainnet' : 'testnet', algodUrl, usdcAsaId, kycAppId, execute }, null, 2));
if (!execute) {
  console.log('Dry run only. Re-run with --execute after reviewing the network, KYC app, and USDC ASA.');
  process.exit(0);
}
if (!kycAppId) throw new Error('KYC_REGISTRY_APP_ID is required');

const mnemonic = (process.env.GOV_ADMIN_MNEMONIC || '').trim().replace(/\s+/g, ' ');
if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC is required only for --execute');
const account = algosdk.mnemonicToSecretKey(mnemonic);
const sender = typeof account.addr === 'string' ? account.addr : algosdk.encodeAddress(account.addr.publicKey);
const algod = new algosdk.Algodv2('', algodUrl, '');

async function submit(transaction, rounds = 8) {
  const signed = transaction.signTxn(account.sk);
  const { txId } = await algod.sendRawTransaction(signed).do();
  return algosdk.waitForConfirmation(algod, txId, rounds);
}

async function main() {
  const [approvalResult, clearResult] = await Promise.all([
    algod.compile(Buffer.from(approvalTeal)).do(),
    algod.compile(Buffer.from(clearTeal)).do(),
  ]);
  const params = await algod.getTransactionParams().do();
  assertAlgorandNetwork(params, isMainnet ? 'mainnet-v1.0' : 'testnet-v1.0');
  const create = algosdk.makeApplicationCreateTxnFromObject({
    from: sender,
    approvalProgram: new Uint8Array(Buffer.from(approvalResult.result, 'base64')),
    clearProgram: new Uint8Array(Buffer.from(clearResult.result, 'base64')),
    numGlobalByteSlices: 1,
    numGlobalInts: 4,
    numLocalByteSlices: 0,
    numLocalInts: 0,
    extraPages: 1,
    onComplete: algosdk.OnApplicationComplete.NoOpOC,
    suggestedParams: params,
  });
  const created = await submit(create, 10);
  const appId = created['application-index'];
  const appAddress = algosdk.getApplicationAddress(appId);

  const fundParams = await algod.getTransactionParams().do();
  await submit(algosdk.makePaymentTxnWithSuggestedParamsFromObject({ from: sender, to: appAddress, amount: 300_000, suggestedParams: fundParams }));

  const setupParams = await algod.getTransactionParams().do();
  await submit(algosdk.makeApplicationCallTxnFromObject({
    from: sender,
    appIndex: appId,
    appArgs: [new TextEncoder().encode('setup'), algosdk.encodeUint64(usdcAsaId), algosdk.encodeUint64(kycAppId)],
    suggestedParams: setupParams,
  }));

  const optinParams = await algod.getTransactionParams().do();
  optinParams.fee = 2000;
  optinParams.flatFee = true;
  await submit(algosdk.makeApplicationCallTxnFromObject({
    from: sender,
    appIndex: appId,
    appArgs: [new TextEncoder().encode('admin_optin')],
    foreignAssets: [usdcAsaId],
    suggestedParams: optinParams,
  }));

  const inspection = await inspectFractionalMarketApp({
    algod,
    appId,
    adminAddress: sender,
    usdcAsaId,
    kycAppId,
  });
  assertFractionalMarketApp(inspection);

  console.log(JSON.stringify({
    FRE_MARKET_APP_ID: appId,
    FRE_MARKET_ADDRESS: appAddress,
    contractChecks: inspection.checks,
  }, null, 2));
}

main().catch((error) => { console.error(error.message || error); process.exit(1); });
