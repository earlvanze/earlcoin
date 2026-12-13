import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const workflow = fs.readFileSync('.github/workflows/deploy-fre-market.yml', 'utf8');
const deployScript = fs.readFileSync('deploy.sh', 'utf8');
const seedScript = fs.readFileSync('contracts/seed_fractional_market.mjs', 'utf8');
const registerScript = fs.readFileSync('contracts/register_fractional_market.mjs', 'utf8');
const reconcileScript = fs.readFileSync('contracts/reconcile_fractional_market.mjs', 'utf8');

test('Hostinger deployment is manual, fre.market-scoped, and release-gated', () => {
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s*push:/m);
  assert.match(workflow, /environment: fre-market-production/);
  assert.match(workflow, /DEPLOY FRE\.MARKET/);
  assert.match(workflow, /VITE_SITE_URL: https:\/\/fre\.market/);
  assert.match(workflow, /VITE_SUPABASE_URL: https:\/\/euvxqnabgvbmbnofefqt\.supabase\.co/);
  assert.match(workflow, /\.\/deploy\.sh --execute/);
  assert.doesNotMatch(workflow, /earlco\.in|frontend\//i);
  assert.doesNotMatch(workflow, /FTP_HOST:\s*\d+\.\d+\.\d+\.\d+/);
});

test('contract administration consumes only the active fre.market catalog', () => {
  for (const script of [registerScript, seedScript, reconcileScript]) {
    assert.match(script, /fetchActiveMarketplaceCatalog/);
    assert.doesNotMatch(script, /DIRECT_MARKETPLACE_API|api\.lofty\.ai/);
  }
});

test('deploy script preserves approved CI environment and runs gates before upload', () => {
  assert.doesNotMatch(deployScript, /unset \"\$key\"/);
  const preflight = deployScript.indexOf('npm run verify:release');
  const tests = deployScript.indexOf('npm test');
  const contract = deployScript.indexOf('verify_fractional_market.py');
  const build = deployScript.indexOf('npm run build');
  const artifacts = deployScript.indexOf('npm run verify:release-artifacts');
  const upload = deployScript.indexOf('deploy-ftp.sh\" --execute');
  assert.ok(preflight >= 0 && preflight < tests);
  assert.ok(tests < contract && contract < build);
  assert.ok(build < artifacts && artifacts < upload);
});

test('market deployment and liquidity use GOV/ADMIN without a treasury signer', () => {
  assert.match(seedScript, /GOV_ADMIN_MNEMONIC/);
  assert.match(seedScript, /DEFAULT_SOURCE = 'EQVAIIFMQCDUWXPGXMDPMBZE4EDK667OTOPYMVJOKFUYSQ6BT2NGSIQOZU'/);
  assert.match(seedScript, /validateFractionalTradingAssets\(catalog, currentAssets\)/);
  assert.match(seedScript, /sourceAccount\['auth-addr'\] \|\| sourceAddress/);
  assert.match(seedScript, /transfer\.signTxn\(admin\.sk\)/);
  assert.doesNotMatch(seedScript, /FRE_MARKET_INVENTORY_MNEMONIC|TREASURY_MNEMONIC/);
});
