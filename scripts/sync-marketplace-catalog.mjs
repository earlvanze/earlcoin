#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import {
  extractMarketplaceProperties,
  getMarketplaceDocuments,
  isEcoManagedProperty,
} from '../src/lib/loftyDeals.js';

const EXPECTED_SUPABASE_URL = 'https://euvxqnabgvbmbnofefqt.supabase.co';
const MARKETPLACE_URL = 'https://api.lofty.ai/prod/properties/v2/marketplace';
const REQUIRED_LEGAL_EVIDENCE = ['legalName', 'legalNameSourceUrl', 'legalNameSourceLabel', 'legalNameVerifiedAt'];
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const slugForProperty = (property) => [
  property.daoAppId ? `dao-${property.daoAppId}` : null,
  property.participantAppId ? `participant-${property.participantAppId}` : null,
  !property.daoAppId && !property.participantAppId ? `asa-${property.assetId}` : null,
].filter(Boolean).join('-');

const catalogMetadata = (property) => ({
  assetName: property.assetName || null,
  cap_rate: property.cap_rate ?? null,
  coc: property.coc ?? null,
  description: property.description || null,
  documents: getMarketplaceDocuments(property),
  monthly_rent: property.monthly_rent ?? null,
  property_type: property.property_type || null,
  trading: property.trading || null,
  zipcode: property.zipcode || null,
});

export const buildMarketplaceCatalogPlan = (payload, {
  legalEntities = {},
  activate = false,
} = {}) => {
  const properties = extractMarketplaceProperties(payload).filter(isEcoManagedProperty);
  if (!properties.length) throw new Error('No current ECO Systems fractional ASAs found');

  const organizations = new Map();
  const listings = [];
  for (const property of properties) {
    const slug = slugForProperty(property);
    const legal = legalEntities[slug] || {};
    const missingEvidence = REQUIRED_LEGAL_EVIDENCE.filter((field) => !legal[field]);
    if (activate && missingEvidence.length) {
      throw new Error(`Cannot activate ${slug} without operator-verified legal evidence: ${missingEvidence.join(', ')}`);
    }
    if (legal.legalNameSourceUrl && !String(legal.legalNameSourceUrl).startsWith('https://')) {
      throw new Error(`Legal evidence URL for ${slug} must use HTTPS`);
    }
    if (legal.legalNameVerifiedAt && Number.isNaN(Date.parse(legal.legalNameVerifiedAt))) {
      throw new Error(`Legal verification timestamp for ${slug} is invalid`);
    }
    if (!organizations.has(slug)) {
      organizations.set(slug, {
        slug,
        legal_name: legal.legalName || null,
        legal_name_source_url: legal.legalNameSourceUrl || null,
        legal_name_source_label: legal.legalNameSourceLabel || null,
        legal_name_verified_at: legal.legalNameVerifiedAt || null,
        display_name: legal.displayName || property.address || property.assetName || slug,
        manager_name: 'ECO Systems LLC',
        jurisdiction_country: legal.jurisdictionCountry || 'US',
        jurisdiction_state: legal.jurisdictionState || property.state || null,
        organization_type: 'dao_llc',
        dao_app_id: property.daoAppId,
        participant_app_id: property.participantAppId,
        source: 'lofty',
        status: activate ? 'active' : 'draft',
      });
    }
    listings.push({
      organization_slug: slug,
      source: 'lofty',
      source_property_id: String(property.id || property.slug || property.assetId),
      current_asset_id: property.assetId,
      asset_decimals: property.assetDecimals,
      asset_unit: property.assetUnit || `ASA${property.assetId}`,
      asset_class: 'real_estate_equity',
      asset_title: property.address || property.assetName || `ASA ${property.assetId}`,
      ownership_interest_pct: null,
      address: property.address || property.assetName || `ASA ${property.assetId}`,
      city: property.city || null,
      region: property.state || null,
      country: legal.jurisdictionCountry || 'US',
      image_url: property.thumbnail || null,
      launch_cohort: 'eco-systems',
      property_lifecycle: 'lofty_listed',
      governance_system: 'lofty',
      communications_system: 'lofty',
      governance_url: null,
      official_communications_url: null,
      metadata: catalogMetadata(property),
      status: activate ? 'active' : 'draft',
      activated_at: activate ? new Date().toISOString() : null,
      legacy_asset_ids: property.legacyAssetIds,
    });
  }
  return { organizations: [...organizations.values()], listings };
};

export const mergeOrganizationForSync = (incoming, existing = null) => ({
  ...incoming,
  legal_name: incoming.legal_name || existing?.legal_name || null,
  legal_name_source_url: incoming.legal_name_source_url || existing?.legal_name_source_url || null,
  legal_name_source_label: incoming.legal_name_source_label || existing?.legal_name_source_label || null,
  legal_name_verified_at: incoming.legal_name_verified_at || existing?.legal_name_verified_at || null,
  status: incoming.status === 'active' ? 'active' : (existing?.status || 'draft'),
});

export const mergeListingForSync = (incoming, existing = null) => {
  if (
    existing?.status === 'active'
    && Number(existing.current_asset_id) !== Number(incoming.current_asset_id)
    && incoming.status !== 'active'
  ) {
    throw new Error(`Current ASA changed for active listing ${incoming.source_property_id}; rerun only after review with --activate`);
  }
  return {
    ...incoming,
    ...(existing && incoming.status !== 'active' ? {
      property_lifecycle: existing.property_lifecycle,
      governance_system: existing.governance_system,
      communications_system: existing.communications_system,
      governance_url: existing.governance_url,
      official_communications_url: existing.official_communications_url,
    } : {}),
    status: incoming.status === 'active' ? 'active' : (existing?.status || 'draft'),
    activated_at: incoming.activated_at || existing?.activated_at || null,
  };
};

export const buildLegalEntityTemplate = (plan) => Object.fromEntries(
  plan.organizations.map((organization) => [organization.slug, {
    legalName: organization.legal_name,
    legalNameSourceUrl: organization.legal_name_source_url,
    legalNameSourceLabel: organization.legal_name_source_label,
    legalNameVerifiedAt: organization.legal_name_verified_at,
    displayName: organization.display_name,
    jurisdictionCountry: organization.jurisdiction_country,
    jurisdictionState: organization.jurisdiction_state,
    daoAppId: organization.dao_app_id,
    participantAppId: organization.participant_app_id,
  }]),
);

const readLegalEntities = (args) => {
  const flag = args.indexOf('--legal-entities');
  if (flag < 0) return {};
  const relativePath = args[flag + 1];
  if (!relativePath) throw new Error('--legal-entities requires a JSON path');
  return JSON.parse(fs.readFileSync(path.resolve(root, relativePath), 'utf8'));
};

export const applyMarketplaceCatalogPlan = async (plan) => {
  const supabaseUrl = String(process.env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (supabaseUrl !== EXPECTED_SUPABASE_URL) throw new Error(`VITE_SUPABASE_URL must be ${EXPECTED_SUPABASE_URL}`);
  if (!serviceRoleKey) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for --execute');
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const organizationIds = new Map();
  for (const organization of plan.organizations) {
    const { data: existing, error: existingError } = await supabase
      .from('marketplace_organizations')
      .select('id,slug,legal_name,legal_name_source_url,legal_name_source_label,legal_name_verified_at,status')
      .eq('slug', organization.slug)
      .maybeSingle();
    if (existingError) throw existingError;
    const safeOrganization = mergeOrganizationForSync(organization, existing);
    const { data, error } = await supabase
      .from('marketplace_organizations')
      .upsert(safeOrganization, { onConflict: 'slug' })
      .select('id,slug')
      .single();
    if (error) throw error;
    organizationIds.set(data.slug, data.id);
  }

  for (const item of plan.listings) {
    const { organization_slug: organizationSlug, legacy_asset_ids: legacyAssetIds, ...listing } = item;
    const organizationId = organizationIds.get(organizationSlug);
    const { data: previous, error: previousError } = await supabase
      .from('marketplace_listings')
      .select('id,current_asset_id,status,activated_at,property_lifecycle,governance_system,communications_system,governance_url,official_communications_url')
      .eq('source', listing.source)
      .eq('source_property_id', listing.source_property_id)
      .maybeSingle();
    if (previousError) throw previousError;
    const safeListing = mergeListingForSync(listing, previous);

    const { data, error } = await supabase
      .from('marketplace_listings')
      .upsert({ ...safeListing, organization_id: organizationId }, { onConflict: 'source,source_property_id' })
      .select('id,current_asset_id')
      .single();
    if (error) throw error;

    const lineage = new Set(legacyAssetIds);
    if (previous && Number(previous.current_asset_id) !== Number(data.current_asset_id)) {
      lineage.add(Number(previous.current_asset_id));
    }
    if (lineage.size) {
      const lineageIds = [...lineage];
      const { data: existingLineage, error: existingLineageError } = await supabase
        .from('marketplace_asset_lineage')
        .select('listing_id,legacy_asset_id')
        .in('legacy_asset_id', lineageIds);
      if (existingLineageError) throw existingLineageError;
      const foreignLineage = (existingLineage || []).find((row) => row.listing_id !== data.id);
      if (foreignLineage) throw new Error(`Legacy ASA ${foreignLineage.legacy_asset_id} already belongs to another listing`);
      const existingIds = new Set((existingLineage || []).map((row) => Number(row.legacy_asset_id)));
      const additions = lineageIds.filter((legacyAssetId) => !existingIds.has(legacyAssetId));
      const { error: lineageError } = additions.length ? await supabase
        .from('marketplace_asset_lineage')
        .insert(additions.map((legacyAssetId) => ({
          listing_id: data.id,
          legacy_asset_id: legacyAssetId,
          source: listing.source,
        }))) : { error: null };
      if (lineageError) throw lineageError;
    }
  }
};

const run = async () => {
  const args = process.argv.slice(2);
  const execute = args.includes('--execute');
  const activate = args.includes('--activate');
  const response = await fetch(MARKETPLACE_URL, { headers: { Accept: 'application/json' } });
  if (!response.ok) throw new Error(`Marketplace API returned HTTP ${response.status}`);
  const plan = buildMarketplaceCatalogPlan(await response.json(), {
    legalEntities: readLegalEntities(args),
    activate,
  });
  console.log(`Catalog plan: ${plan.listings.length} current ECO ASAs across ${plan.organizations.length} DAO/participant entities (${activate ? 'active' : 'draft'}).`);
  if (args.includes('--print-legal-template')) {
    console.log(JSON.stringify(buildLegalEntityTemplate(plan), null, 2));
  }
  if (!execute) {
    console.log(activate
      ? 'Activation preflight only. All legal evidence was validated; no catalog rows were written.'
      : 'Dry run only. Use --execute to write draft rows; add --activate and verified legal-entity mappings to preflight or publish active rows.');
    return;
  }
  await applyMarketplaceCatalogPlan(plan);
  console.log(`Catalog sync complete: ${plan.listings.length} listings written to fre.market.`);
};

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
