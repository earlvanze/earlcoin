#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import algosdk from 'algosdk';
import { applyMarketplaceCatalogPlan } from './sync-marketplace-catalog.mjs';
import { validateCurrentAssetTransferability } from './verify-release.mjs';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const REQUIRED_LEGAL_EVIDENCE = ['legalName', 'legalNameSourceUrl', 'legalNameSourceLabel', 'legalNameVerifiedAt'];
const ALLOWED_LIFECYCLES = new Set(['independent_fractional', 'refractionalized']);
const ALLOWED_ORGANIZATION_TYPES = new Set(['dao_llc', 'llc', 'limited_partnership', 'note_issuer', 'project_entity']);
const ALLOWED_ASSET_CLASSES = new Set(['real_estate_equity', 'promissory_note', 'secured_loan_interest', 'renewable_energy', 'limited_partnership_interest']);

const positiveInteger = (value, label) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`${label} must be a positive integer`);
  return number;
};

const optionalPositiveInteger = (value, label) => (
  value === null || value === undefined || value === '' ? null : positiveInteger(value, label)
);

const boundedInteger = (value, label, minimum, maximum) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < minimum || number > maximum) {
    throw new Error(`${label} must be an integer between ${minimum} and ${maximum}`);
  }
  return number;
};

const httpsUrl = (value, label, required = false) => {
  if (!value && !required) return null;
  let parsed;
  try { parsed = new URL(String(value)); } catch { throw new Error(`${label} must be a valid HTTPS URL`); }
  if (parsed.protocol !== 'https:') throw new Error(`${label} must be a valid HTTPS URL`);
  return parsed.href;
};

export const buildOperatorListingPlan = (manifest = {}, { activate = false } = {}) => {
  const organization = manifest.organization || {};
  const listing = manifest.listing || {};
  const slug = String(organization.slug || '').trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) throw new Error('organization.slug must be a lowercase kebab-case slug');
  const daoAppId = optionalPositiveInteger(organization.daoAppId, 'organization.daoAppId');
  const participantAppId = optionalPositiveInteger(organization.participantAppId, 'organization.participantAppId');
  const organizationType = String(organization.organizationType || 'dao_llc');
  if (!ALLOWED_ORGANIZATION_TYPES.has(organizationType)) throw new Error('organization.organizationType is invalid');
  if (organizationType === 'dao_llc' && !daoAppId && !participantAppId) {
    throw new Error('A DAO organization requires a DAO or participant application ID');
  }
  if (activate) {
    const missing = REQUIRED_LEGAL_EVIDENCE.filter((field) => !organization[field]);
    if (missing.length) throw new Error(`Activation requires operator-verified legal evidence: ${missing.join(', ')}`);
  }
  const legalNameSourceUrl = httpsUrl(organization.legalNameSourceUrl, 'organization.legalNameSourceUrl', activate);
  const legalNameVerifiedAt = organization.legalNameVerifiedAt || null;
  if (legalNameVerifiedAt && Number.isNaN(Date.parse(legalNameVerifiedAt))) {
    throw new Error('organization.legalNameVerifiedAt must be an ISO timestamp');
  }

  const currentAssetId = positiveInteger(listing.currentAssetId, 'listing.currentAssetId');
  const assetDecimals = boundedInteger(listing.assetDecimals, 'listing.assetDecimals', 0, 19);
  const sourcePropertyId = String(listing.sourcePropertyId || '').trim();
  if (!sourcePropertyId) throw new Error('listing.sourcePropertyId is required');
  const assetUnit = String(listing.assetUnit || '').trim();
  if (!assetUnit || assetUnit.length > 32) throw new Error('listing.assetUnit must contain 1 to 32 characters');
  const address = String(listing.address || '').trim();
  if (!address) throw new Error('listing.address is required');
  const assetClass = String(listing.assetClass || 'real_estate_equity');
  if (!ALLOWED_ASSET_CLASSES.has(assetClass)) throw new Error('listing.assetClass is invalid');
  const assetTitle = String(listing.assetTitle || address).trim();
  if (!assetTitle || assetTitle.length > 500) throw new Error('listing.assetTitle must contain 1 to 500 characters');
  const ownershipInterestPct = listing.ownershipInterestPct === null || listing.ownershipInterestPct === undefined
    ? null
    : Number(listing.ownershipInterestPct);
  if (ownershipInterestPct !== null && (!Number.isFinite(ownershipInterestPct) || ownershipInterestPct <= 0 || ownershipInterestPct > 100)) {
    throw new Error('listing.ownershipInterestPct must be greater than 0 and at most 100');
  }
  const propertyLifecycle = String(listing.propertyLifecycle || 'independent_fractional');
  if (!ALLOWED_LIFECYCLES.has(propertyLifecycle)) {
    throw new Error('Operator listings must be independent_fractional or refractionalized');
  }
  const governanceSystem = String(listing.governanceSystem || 'fre_market');
  const communicationsSystem = governanceSystem === 'none' ? 'operator' : 'fre_market';
  const governanceReason = listing.governanceReason ? String(listing.governanceReason).trim() : null;
  if (!['fre_market', 'none'].includes(governanceSystem)) throw new Error('Operator governance must be fre_market or none');
  if (governanceSystem === 'none' && !governanceReason) throw new Error('listing.governanceReason is required when governanceSystem is none');
  const legacyAssetIds = [...new Set((listing.legacyAssetIds || []).map((value) => positiveInteger(value, 'listing.legacyAssetIds[]')))];
  if (legacyAssetIds.includes(currentAssetId)) throw new Error('The current ASA cannot also be a legacy ASA');
  const activatedAt = activate ? new Date().toISOString() : null;

  return {
    organizations: [{
      slug,
      legal_name: organization.legalName || null,
      legal_name_source_url: legalNameSourceUrl,
      legal_name_source_label: organization.legalNameSourceLabel || null,
      legal_name_verified_at: legalNameVerifiedAt,
      display_name: organization.displayName || organization.legalName || slug,
      manager_name: organization.managerName || 'ECO Systems LLC',
      jurisdiction_country: organization.jurisdictionCountry || 'US',
      jurisdiction_state: organization.jurisdictionState || null,
      organization_type: organizationType,
      dao_app_id: daoAppId,
      participant_app_id: participantAppId,
      source: 'operator',
      status: activate ? 'active' : 'draft',
    }],
    listings: [{
      organization_slug: slug,
      source: 'operator',
      source_property_id: sourcePropertyId,
      current_asset_id: currentAssetId,
      asset_decimals: assetDecimals,
      asset_unit: assetUnit,
      asset_class: assetClass,
      asset_title: assetTitle,
      ownership_interest_pct: ownershipInterestPct,
      address,
      city: listing.city || null,
      region: listing.region || null,
      country: listing.country || 'US',
      image_url: httpsUrl(listing.imageUrl, 'listing.imageUrl'),
      launch_cohort: listing.launchCohort || null,
      property_lifecycle: propertyLifecycle,
      governance_system: governanceSystem,
      communications_system: communicationsSystem,
      governance_url: httpsUrl(listing.governanceUrl, 'listing.governanceUrl'),
      official_communications_url: httpsUrl(listing.officialCommunicationsUrl, 'listing.officialCommunicationsUrl'),
      governance_reason: governanceReason,
      metadata: listing.metadata && typeof listing.metadata === 'object' && !Array.isArray(listing.metadata) ? listing.metadata : {},
      status: activate ? 'active' : 'draft',
      activated_at: activatedAt,
      legacy_asset_ids: legacyAssetIds,
    }],
  };
};

export const validateOperatorListingOnChain = async (plan, {
  algod = new algosdk.Algodv2('', process.env.ALGOD_URL || 'https://mainnet-api.4160.nodely.dev', ''),
} = {}) => {
  const properties = plan.listings.map((listing) => ({
    assetId: listing.current_asset_id,
    assetDecimals: listing.asset_decimals,
    assetUnit: listing.asset_unit,
  }));
  const assets = await Promise.all(properties.map((property) => algod.getAssetByID(property.assetId).do()));
  validateCurrentAssetTransferability(properties, assets);
  for (let index = 0; index < properties.length; index += 1) {
    const unit = assets[index].params?.['unit-name'] || assets[index].params?.unitName;
    if (unit !== properties[index].assetUnit) {
      throw new Error(`ASA ${properties[index].assetId} unit is ${unit || '(unset)'}, manifest expects ${properties[index].assetUnit}`);
    }
  }
  return { assetCount: assets.length };
};

const run = async () => {
  const args = process.argv.slice(2);
  const manifestIndex = args.indexOf('--manifest');
  const manifestPath = manifestIndex >= 0 ? args[manifestIndex + 1] : null;
  if (!manifestPath) throw new Error('--manifest requires a JSON path');
  const activate = args.includes('--activate');
  const execute = args.includes('--execute');
  const manifest = JSON.parse(fs.readFileSync(path.resolve(root, manifestPath), 'utf8'));
  const plan = buildOperatorListingPlan(manifest, { activate });
  const chain = await validateOperatorListingOnChain(plan);
  console.log(JSON.stringify({
    execute,
    activate,
    organization: plan.organizations[0].slug,
    currentAssetId: plan.listings[0].current_asset_id,
    lifecycle: plan.listings[0].property_lifecycle,
    chainVerifiedAssets: chain.assetCount,
  }, null, 2));
  if (!execute) {
    console.log('Dry run only. No catalog row was written.');
    return;
  }
  await applyMarketplaceCatalogPlan(plan);
  console.log(`Operator listing ${plan.listings[0].current_asset_id} written to fre.market.`);
};

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.message || error);
    process.exitCode = 1;
  });
}
