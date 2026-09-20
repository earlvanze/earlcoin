#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import algosdk from 'algosdk';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const MAINNET_ALGOD = 'https://mainnet-api.4160.nodely.dev';
const EXPECTED_ADMIN = 'EQVAIIFMQCDUWXPGXMDPMBZE4EDK667OTOPYMVJOKFUYSQ6BT2NGSIQOZU';
const UINT64_MAX = 18_446_744_073_709_551_615n;

const utf8Length = (value) => Buffer.byteLength(String(value || ''), 'utf8');

const requiredText = (value, label) => {
  const normalized = String(value || '').trim();
  if (!normalized) throw new Error(`${label} is required`);
  return normalized;
};

const httpsUrl = (value, label) => {
  let parsed;
  try { parsed = new URL(requiredText(value, label)); } catch { throw new Error(`${label} must be a valid HTTPS URL`); }
  if (parsed.protocol !== 'https:') throw new Error(`${label} must be a valid HTTPS URL`);
  return parsed.href;
};

const selectedAssets = (manifest, slugs) => {
  if (!Array.isArray(manifest.assets) || !manifest.assets.length) throw new Error('Manifest must contain assets');
  const selected = slugs.length
    ? manifest.assets.filter((asset) => slugs.includes(asset.slug))
    : manifest.assets;
  if (slugs.length && selected.length !== new Set(slugs).size) throw new Error('One or more requested asset slugs are absent from the manifest');
  return selected;
};

export const auditNativeIssuanceManifest = (manifest = {}, { slugs = [] } = {}) => {
  if (manifest.network !== 'mainnet') throw new Error('Manifest network must be mainnet');
  if (manifest.adminAddress !== EXPECTED_ADMIN) throw new Error('Manifest adminAddress does not match the fre.market GOV/ADMIN wallet');
  return selectedAssets(manifest, slugs).map((asset) => {
    const slug = requiredText(asset.slug, 'asset.slug');
    const blockers = Array.isArray(asset.reviewBlockers)
      ? asset.reviewBlockers.map((blocker) => String(blocker).trim()).filter(Boolean)
      : [];
    if (asset.reviewStatus !== 'approved' && !blockers.length) blockers.push('Manifest review is not approved');
    if (!asset.asa?.economicTotal) blockers.push('Economic token count is not defined');
    if (!asset.organization?.legalName) blockers.push('Legal issuer/entity is not defined');
    if (!asset.organization?.evidence) blockers.push('Entity evidence is not recorded');
    if (!asset.ownership?.evidence) blockers.push('Ownership evidence is not recorded');
    if (!Array.isArray(asset.ownership?.allocations) || !asset.ownership.allocations.length) {
      blockers.push('Reviewed ownership allocations are not recorded');
    }
    return {
      slug,
      reissue: Array.isArray(asset.legacyAssetIds) && asset.legacyAssetIds.length > 0,
      legacyAssetIds: asset.legacyAssetIds || [],
      decimals: asset.asa?.decimals ?? null,
      economicTotal: asset.asa?.economicTotal ?? null,
      reviewStatus: asset.reviewStatus || 'pending',
      ready: asset.reviewStatus === 'approved' && blockers.length === 0,
      blockers: [...new Set(blockers)],
    };
  });
};

export const decimalToBaseUnits = (value, decimals) => {
  const normalized = String(value ?? '').trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(normalized)) throw new Error('economicTotal must be a positive decimal string');
  const [whole, fraction = ''] = normalized.split('.');
  if (fraction.length > decimals) throw new Error(`economicTotal has more than ${decimals} decimal places`);
  const total = BigInt(`${whole}${fraction.padEnd(decimals, '0')}`);
  if (total <= 0n || total > UINT64_MAX) throw new Error('ASA total base units must fit in an unsigned 64-bit integer');
  return total;
};

export const buildNativeIssuancePlan = (manifest = {}, { slugs = [] } = {}) => {
  if (manifest.network !== 'mainnet') throw new Error('Manifest network must be mainnet');
  if (manifest.adminAddress !== EXPECTED_ADMIN) throw new Error('Manifest adminAddress does not match the fre.market GOV/ADMIN wallet');
  const selected = selectedAssets(manifest, slugs);

  return selected.map((asset) => {
    const slug = requiredText(asset.slug, 'asset.slug');
    if (asset.issuance !== 'new') throw new Error(`${slug}: issuance must be new`);
    if (asset.reviewStatus !== 'approved') throw new Error(`${slug}: reviewStatus must be approved before issuance`);
    const legalName = requiredText(asset.organization?.legalName, `${slug}.organization.legalName`);
    const evidence = requiredText(asset.organization?.evidence, `${slug}.organization.evidence`);
    const ownershipEvidence = requiredText(asset.ownership?.evidence, `${slug}.ownership.evidence`);
    if (!Array.isArray(asset.ownership?.allocations) || !asset.ownership.allocations.length) {
      throw new Error(`${slug}: reviewed ownership allocations are required`);
    }
    let allocationTotal = 0;
    for (const [index, allocation] of asset.ownership.allocations.entries()) {
      requiredText(allocation?.holder, `${slug}.ownership.allocations[${index}].holder`);
      const pct = Number(allocation?.pct);
      if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
        throw new Error(`${slug}: ownership allocation percentages must be greater than 0 and no more than 100`);
      }
      allocationTotal += pct;
    }
    if (Math.abs(allocationTotal - 100) > 0.000001) {
      throw new Error(`${slug}: ownership allocation percentages must total 100`);
    }
    const decimals = Number(asset.asa?.decimals);
    if (!Number.isSafeInteger(decimals) || decimals < 0 || decimals > 19) throw new Error(`${slug}: decimals must be an integer between 0 and 19`);
    const assetName = requiredText(asset.asa?.assetName, `${slug}.asa.assetName`);
    const unitName = requiredText(asset.asa?.unitName, `${slug}.asa.unitName`);
    if (utf8Length(assetName) > 32) throw new Error(`${slug}: assetName exceeds Algorand's 32-byte limit`);
    if (utf8Length(unitName) > 8) throw new Error(`${slug}: unitName exceeds Algorand's 8-byte limit`);
    const assetURL = httpsUrl(asset.asa?.assetUrl, `${slug}.asa.assetUrl`);
    if (utf8Length(assetURL) > 96) throw new Error(`${slug}: assetUrl exceeds Algorand's 96-byte limit`);
    const total = decimalToBaseUnits(asset.asa?.economicTotal, decimals);
    const note = JSON.stringify({
      market: 'fre.market',
      slug,
      legalName,
      evidence,
      ownershipEvidence,
      legacyAssetIds: asset.legacyAssetIds || [],
    });
    if (utf8Length(note) > 1024) throw new Error(`${slug}: issuance note exceeds 1024 bytes`);
    return { slug, assetName, unitName, assetURL, decimals, total, note };
  });
};

const accountAddress = (account) => (
  typeof account.addr === 'string' ? account.addr : algosdk.encodeAddress(account.addr.publicKey)
);

const run = async () => {
  const args = process.argv.slice(2);
  const manifestFlag = args.indexOf('--manifest');
  const manifestPath = manifestFlag >= 0 ? args[manifestFlag + 1] : null;
  if (!manifestPath) throw new Error('--manifest requires a JSON path');
  const slugs = args.flatMap((arg, index) => arg === '--asset' && args[index + 1] ? [args[index + 1]] : []);
  const manifest = JSON.parse(fs.readFileSync(path.resolve(root, manifestPath), 'utf8'));
  const audit = auditNativeIssuanceManifest(manifest, { slugs });
  const blocked = audit.filter((asset) => !asset.ready);
  if (blocked.length) {
    console.log(JSON.stringify({ ready: false, assets: audit }, null, 2));
    if (args.includes('--execute')) throw new Error('Refusing execution: the selected manifest contains unresolved review blockers');
    console.log('Preflight only. Resolve every blocker and approve the manifest before constructing ASA transactions.');
    return;
  }
  const plan = buildNativeIssuancePlan(manifest, { slugs });
  console.log(JSON.stringify(plan.map((asset) => ({
    slug: asset.slug,
    assetName: asset.assetName,
    unitName: asset.unitName,
    decimals: asset.decimals,
    totalBaseUnits: asset.total.toString(),
  })), null, 2));

  const execute = args.includes('--execute');
  const mainnet = args.includes('--mainnet');
  if (!execute) {
    console.log('Dry run only. No ASA creation transaction was signed or submitted.');
    return;
  }
  if (!mainnet) throw new Error('Refusing execution without the explicit --mainnet flag');
  if (!args.includes('--confirm-reviewed-manifest')) {
    throw new Error('Refusing execution without --confirm-reviewed-manifest');
  }
  const mnemonic = process.env.GOV_ADMIN_MNEMONIC;
  if (!mnemonic) throw new Error('GOV_ADMIN_MNEMONIC is required only for execution');
  const account = algosdk.mnemonicToSecretKey(mnemonic.trim());
  const address = accountAddress(account);
  if (address !== EXPECTED_ADMIN) throw new Error('GOV_ADMIN_MNEMONIC does not match the expected fre.market GOV/ADMIN address');
  const algod = new algosdk.Algodv2('', process.env.ALGOD_URL || MAINNET_ALGOD, '');
  const results = [];
  for (const asset of plan) {
    const suggestedParams = await algod.getTransactionParams().do();
    const transaction = algosdk.makeAssetCreateTxnWithSuggestedParamsFromObject({
      from: address,
      total: asset.total,
      decimals: asset.decimals,
      defaultFrozen: false,
      unitName: asset.unitName,
      assetName: asset.assetName,
      assetURL: asset.assetURL,
      manager: address,
      reserve: address,
      freeze: undefined,
      clawback: undefined,
      note: new TextEncoder().encode(asset.note),
      suggestedParams,
    });
    const { txId } = await algod.sendRawTransaction(transaction.signTxn(account.sk)).do();
    const confirmation = await algosdk.waitForConfirmation(algod, txId, 12);
    results.push({ slug: asset.slug, assetId: Number(confirmation['asset-index']), txId });
    console.log(`${asset.slug}: confirmed ASA ${confirmation['asset-index']}`);
  }
  console.log(JSON.stringify({ network: 'mainnet', results }, null, 2));
};

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
