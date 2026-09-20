import algosdk from 'algosdk';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const contractsDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const approvalTeal = fs.readFileSync(
  path.join(contractsDirectory, 'build/fractional_market_approval.teal'),
  'utf8',
);
const clearTeal = fs.readFileSync(
  path.join(contractsDirectory, 'build/fractional_market_clear.teal'),
  'utf8',
);

const sameProgram = (left, right) => Buffer.from(left || '', 'base64')
  .equals(Buffer.from(right || '', 'base64'));

export async function inspectFractionalMarketApp({
  algod,
  appId,
  adminAddress = '',
  usdcAsaId,
  kycAppId,
}) {
  const [application, approval, clear] = await Promise.all([
    algod.getApplicationByID(appId).do(),
    algod.compile(Buffer.from(approvalTeal)).do(),
    algod.compile(Buffer.from(clearTeal)).do(),
  ]);
  const globalState = new Map((application.params?.['global-state'] || []).map((item) => [
    Buffer.from(item.key, 'base64').toString(),
    item.value?.type === 2 ? Number(item.value.uint || 0) : item.value?.bytes,
  ]));
  const onChainAdmin = globalState.get('admin')
    ? algosdk.encodeAddress(Buffer.from(globalState.get('admin'), 'base64'))
    : '';
  const checks = {
    approvalProgram: sameProgram(application.params?.['approval-program'], approval.result),
    clearProgram: sameProgram(application.params?.['clear-state-program'], clear.result),
    admin: adminAddress ? onChainAdmin === adminAddress : Boolean(onChainAdmin),
    usdcAsa: globalState.get('usdc_asa') === usdcAsaId,
    kycApp: globalState.get('kyc_app') === kycAppId,
    listingCount: Number.isSafeInteger(globalState.get('listing_count')),
    paused: [0, 1].includes(globalState.get('paused')),
  };

  return { application, checks, onChainAdmin };
}

export function assertFractionalMarketApp(inspection) {
  const failed = Object.entries(inspection.checks)
    .filter(([, passed]) => !passed)
    .map(([name]) => name);
  if (failed.length) {
    throw new Error(`Application does not match the expected fre.market contract: ${failed.join(', ')}`);
  }
}

export function assertAlgorandNetwork(params, expectedGenesisId) {
  if (params?.genesisID !== expectedGenesisId) {
    throw new Error(`Algorand network mismatch: expected ${expectedGenesisId}, received ${params?.genesisID || 'unknown'}`);
  }
}
