#!/usr/bin/env node
/**
 * Fail-closed admin helper for the fre.market KYC registry.
 *
 * Commands:
 *   node scripts/kyc-registry-admin.mjs status <wallet>
 *   node scripts/kyc-registry-admin.mjs verify <wallet> --mainnet --execute
 *   node scripts/kyc-registry-admin.mjs block <wallet> --mainnet --execute
 *   node scripts/kyc-registry-admin.mjs revoke <wallet> --mainnet --execute
 *   node scripts/kyc-registry-admin.mjs recover <oldWallet> <newWallet> --mainnet --execute
 *
 * Wallets must opt into the registry before admin status writes can succeed.
 */
import algosdk from 'algosdk';
import fs from 'fs';

function loadDotEnv(path) {
  if (!fs.existsSync(path)) return;
  for (const raw of fs.readFileSync(path, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const i = line.indexOf('=');
    const key = line.slice(0, i).trim();
    const value = line.slice(i + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = value;
  }
}
loadDotEnv('.env.local');

const cliArgs = process.argv.slice(2);
const flags = new Set(cliArgs.filter((arg) => arg.startsWith('--')));
const [cmd, wallet, newWallet] = cliArgs.filter((arg) => !arg.startsWith('--'));
const EXPECTED_APP_ID = Number(process.env.FRE_MARKET_KYC_REGISTRY_APP_ID || '3547975401');
const APP_ID = Number(process.env.VITE_KYC_REGISTRY_APP_ID || process.env.KYC_REGISTRY_APP_ID || EXPECTED_APP_ID);
const ALGOD_URL = process.env.VITE_ALGOD_URL || process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev';
const mnemonic = (process.env.GOV_ADMIN_MNEMONIC || '').trim().replace(/\s+/g, ' ');
if (!APP_ID) { console.error('KYC_REGISTRY_APP_ID required'); process.exit(1); }
if (!cmd || !wallet) { console.error('Usage: status|verify|block|revoke|recover <wallet> [newWallet]'); process.exit(1); }

const algod = new algosdk.Algodv2('', ALGOD_URL, '');
const enc = new TextEncoder();

function localStateFor(account, appId) {
  const app = (account['apps-local-state'] || []).find((a) => a.id === appId);
  const out = { optedIn: !!app, verified: 0, blocked: 0, expires: 0, updated: 0 };
  for (const kv of app?.['key-value'] || []) {
    const key = Buffer.from(kv.key, 'base64').toString('utf8');
    out[key] = kv.value?.uint || 0;
  }
  return out;
}

function decodeGlobalState(application) {
  return new Map((application.params?.['global-state'] || []).map((item) => [
    Buffer.from(item.key, 'base64').toString(),
    item.value?.type === 2 ? Number(item.value.uint || 0) : item.value?.bytes,
  ]));
}

async function inspectRegistry(expectedAdmin = '') {
  const [application, params] = await Promise.all([
    algod.getApplicationByID(APP_ID).do(),
    algod.getTransactionParams().do(),
  ]);
  const globalState = decodeGlobalState(application);
  const adminBytes = globalState.get('admin');
  const admin = adminBytes ? algosdk.encodeAddress(Buffer.from(adminBytes, 'base64')) : '';
  const checks = {
    appId: APP_ID === EXPECTED_APP_ID,
    mainnet: params.genesisID === 'mainnet-v1.0',
    globalSchema: application.params?.['global-state-schema']?.['num-byte-slice'] === 1
      && application.params?.['global-state-schema']?.['num-uint'] === 1,
    localSchema: application.params?.['local-state-schema']?.['num-byte-slice'] === 0
      && application.params?.['local-state-schema']?.['num-uint'] === 4,
    admin: expectedAdmin ? admin === expectedAdmin : Boolean(admin),
    paused: [0, 1].includes(globalState.get('paused')),
  };
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) throw new Error(`KYC registry verification failed: ${failed.join(', ')}`);
  return { admin, paused: globalState.get('paused') };
}

function requireWriteConfirmation() {
  if (!flags.has('--mainnet') || !flags.has('--execute')) {
    throw new Error('Writes require both --mainnet and --execute');
  }
}

async function requireOptedIn(addr) {
  const account = await algod.accountInformation(addr).do();
  if (!localStateFor(account, APP_ID).optedIn) {
    throw new Error(`${addr} has not opted into KYC registry ${APP_ID}`);
  }
}

async function printStatus(addr) {
  const registry = await inspectRegistry();
  const account = await algod.accountInformation(addr).do();
  console.log(JSON.stringify({ wallet: addr, registryAppId: APP_ID, registryPaused: registry.paused, ...localStateFor(account, APP_ID) }, null, 2));
}

async function adminCall(method, target, args = []) {
  requireWriteConfirmation();
  if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC required for writes');
  const admin = algosdk.mnemonicToSecretKey(mnemonic);
  const adminAddr = typeof admin.addr === 'string' ? admin.addr : algosdk.encodeAddress(admin.addr.publicKey);
  const registry = await inspectRegistry(adminAddr);
  if (registry.paused) throw new Error('KYC registry is paused');
  await requireOptedIn(target);
  const params = await algod.getTransactionParams().do();
  const txn = algosdk.makeApplicationCallTxnFromObject({
    from: adminAddr,
    appIndex: APP_ID,
    appArgs: [enc.encode(method), ...args.map((n) => algosdk.encodeUint64(Number(n)))],
    accounts: [target],
    suggestedParams: params,
  });
  const signed = txn.signTxn(admin.sk);
  const { txId } = await algod.sendRawTransaction(signed).do();
  await algosdk.waitForConfirmation(algod, txId, 6);
  console.log(`${method} ${target}: ${txId}`);
}

async function recoverWallet(oldWallet, replacementWallet) {
  requireWriteConfirmation();
  if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC required for writes');
  const admin = algosdk.mnemonicToSecretKey(mnemonic);
  const adminAddr = typeof admin.addr === 'string' ? admin.addr : algosdk.encodeAddress(admin.addr.publicKey);
  const registry = await inspectRegistry(adminAddr);
  if (registry.paused) throw new Error('KYC registry is paused');
  await Promise.all([requireOptedIn(oldWallet), requireOptedIn(replacementWallet)]);
  const params = await algod.getTransactionParams().do();
  const makeCall = (method, target) => algosdk.makeApplicationCallTxnFromObject({
    from: adminAddr,
    appIndex: APP_ID,
    appArgs: [enc.encode(method)],
    accounts: [target],
    suggestedParams: params,
  });
  const group = algosdk.assignGroupID([
    makeCall('block', oldWallet),
    makeCall('verify', replacementWallet),
  ]);
  const signed = group.map((txn) => txn.signTxn(admin.sk));
  const { txId } = await algod.sendRawTransaction(signed).do();
  await algosdk.waitForConfirmation(algod, txId, 6);
  console.log(`recover ${oldWallet} -> ${replacementWallet}: ${txId}`);
}

async function main() {
  if (cmd === 'status') return printStatus(wallet);
  if (cmd === 'verify') return adminCall('verify', wallet);
  if (cmd === 'block') return adminCall('block', wallet);
  if (cmd === 'revoke') return adminCall('revoke', wallet);
  if (cmd === 'recover') {
    if (!newWallet) throw new Error('recover requires <oldWallet> <newWallet>');
    return recoverWallet(wallet, newWallet);
  }
  throw new Error(`Unknown command: ${cmd}`);
}

main().catch((err) => { console.error(err.message || err); process.exit(1); });
