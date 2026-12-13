import { internalDiligenceUrl } from './dueDiligence.js';
import { withLaunchAssetMedia } from './launchAssetMedia.js';

const IS_VITE_DEV = Boolean(import.meta.env?.DEV);

export const MARKETPLACE_API = IS_VITE_DEV
  ? '/api/fre-market-marketplace'
  : '/api/lofty.php?source=marketplace';
export const LP_MARKETPLACE_API = IS_VITE_DEV
  ? '/api/fre-market-lp'
  : '/api/lofty.php?source=lp';
export const DIRECT_MARKETPLACE_API = 'https://api.lofty.ai/prod/properties/v2/marketplace';
export const FALLBACK_LP_MARKETPLACE_API = 'https://lp.lofty.ai/prod/liquidity/v1/marketplace';
export const MARKETPLACE_CATALOG_PATH = '/rest/v1/marketplace_catalog?select=*&order=organization_display_name.asc,address.asc';

const asPositiveInteger = (value) => {
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
};

export const getLegacyAssetIds = (property = {}) => {
  const currentAssetId = asPositiveInteger(property.assetId);
  const candidates = [
    property.oldAssetId,
    property.legacyAssetId,
    property.migratedAssetId,
    ...(Array.isArray(property.assetLineage) ? property.assetLineage : []),
    ...(Array.isArray(property.assetIds) ? property.assetIds : []),
  ];

  return new Set(
    candidates
      .map(asPositiveInteger)
      .filter((assetId) => assetId && assetId !== currentAssetId),
  );
};

/**
 * Lofty's current marketplace response identifies the live fractional token as
 * `assetId`. Historical IDs are explicitly carried in `oldAssetId` and
 * `assetLineage`. Trading is fail-closed: aliases and metadata guesses never
 * become tradable assets.
 */
export const isCanonicalFractionalProperty = (property = {}) => {
  const assetId = asPositiveInteger(property.assetId);
  const decimals = Number(property.assetDecimals);
  return Boolean(assetId && Number.isInteger(decimals) && decimals > 0 && !getLegacyAssetIds(property).has(assetId));
};

export const normalizeCanonicalProperty = (property = {}) => {
  if (!isCanonicalFractionalProperty(property)) return null;
  const legacyAssetIds = [...getLegacyAssetIds(property)];
  const daoAppId = asPositiveInteger(property.dao_app_id);
  const participantAppId = asPositiveInteger(property.participant_app_id);
  const entityContractId = daoAppId || participantAppId;
  const entityContractIds = [daoAppId, participantAppId].filter(Boolean);
  return withLaunchAssetMedia({
    ...property,
    assetId: Number(property.assetId),
    currentAssetId: Number(property.assetId),
    assetDecimals: Number(property.assetDecimals),
    legacyAssetIds,
    daoAppId,
    participantAppId,
    entityContractId,
    entityContractIds,
    entityContractType: daoAppId ? 'DAO application' : (participantAppId ? 'Participant application' : 'Asset contract'),
    entityKey: entityContractIds.length
      ? entityContractIds.map((appId) => `app:${appId}`).join('|')
      : `asset:${property.assetId}`,
    tokenStandard: 'Algorand Standard Asset',
  });
};

export const getEntityContractLabel = (property = {}) => {
  if (property.daoAppId && property.participantAppId) {
    return `DAO app ${property.daoAppId} · Participant app ${property.participantAppId}`;
  }
  if (property.daoAppId) return `DAO app ${property.daoAppId}`;
  if (property.participantAppId) return `Participant app ${property.participantAppId}`;
  return `ASA ${property.assetId}`;
};

export const getMarketplaceOrganizationLabel = (property = {}) => (
  property.organizationDisplayName
  || property.organizationLegalName
  || getEntityContractLabel(property)
);

export const getMarketplaceAuthority = (property = {}) => {
  const lifecycle = property.propertyLifecycle || (property.catalogSource === 'lofty' ? 'lofty_listed' : 'independent_fractional');
  const governanceSystem = property.governanceSystem || (lifecycle === 'lofty_listed' || lifecycle === 'sale_pending' ? 'lofty' : 'fre_market');
  const communicationsSystem = property.communicationsSystem || governanceSystem;
  const labels = {
    lofty: 'Lofty governance',
    fre_market: 'fre.market governance',
    operator: 'Operator controlled',
  };
  return {
    lifecycle,
    governanceSystem,
    communicationsSystem,
    governanceLabel: labels[governanceSystem] || labels.fre_market,
    communicationsLabel: communicationsSystem === 'lofty' ? 'Lofty official communications' : (communicationsSystem === 'fre_market' ? 'fre.market governance record' : 'Operator notices'),
    governanceUrl: property.governanceUrl || null,
    officialCommunicationsUrl: property.officialCommunicationsUrl || null,
  };
};

export const getMarketplaceDocuments = (property = {}) => {
  const seen = new Set();
  return (Array.isArray(property.documents) ? property.documents : []).flatMap((document) => {
    let targetUrl;
    try {
      const parsed = new URL(String(document?.targetUrl || ''));
      if (parsed.protocol !== 'https:') return [];
      targetUrl = parsed.href;
    } catch {
      return [];
    }
    if (seen.has(targetUrl)) return [];
    seen.add(targetUrl);
    const title = String(document?.title || '').trim() || 'Property documents';
    return [{ title, targetUrl: internalDiligenceUrl(targetUrl, property.assetId) || targetUrl, isInternalVault: internalDiligenceUrl(targetUrl, property.assetId)?.startsWith('/diligence/') || false }];
  });
};

export const countMarketplaceEntities = (properties = []) => new Set(
  properties.map((property) => property.entityKey).filter(Boolean),
).size;

const splitPropertyUpdatesNewestFirst = (updates = '') => String(updates)
  .split(/(?=(?:^|\n)\s*-?\s*\*{0,2}Property Update\s*\()/im)
  .filter((segment) => segment.trim());

const managementVotePattern = /winning vote is:[\s\S]{0,900}?(?:switch\s+(?:the\s+)?(?:property\s+)?(?:manager|PM)|transition(?:\s+of)?\s+property management|transition\s+to|appoint\s+[^\n]{0,180}(?:Property Management|Management LLC))[\s\S]{0,300}/i;
const nonEcoManagerPattern = /(?:##\s*|(?:has been|was|is now) transitioned to\s+|current (?:property manager|PM)[,:]?\s*)(?!ECO Systems\b)[^\n]{1,100}(?:Property Management|Management LLC)/i;
const ecoOperationalPattern = /(?:management fee|administrative charge) due to ECO Systems LLC|Due to ECO Systems LLC[^\n]{0,100}(?:PM|DAO) fee|Earl Co\s*-\s*ECO Systems LLC|Manager,\s*ECO Systems LLC|ECO Systems as (?:the )?PM|property management (?:has )?transitioned to ECO Systems/i;

/**
 * Updates arrive newest-first. Historical mentions are not enough to put an
 * asset on a live trade surface: use the first decisive management event or
 * current operating record and fail closed when there is no such evidence.
 */
export const isEcoManagedProperty = (property = {}) => {
  // `isDaoOnly` records can be lending pools or other financial instruments,
  // not fractional interests in a specific property. Keep those off the
  // property marketplace until they have their own product and disclosure path.
  if (property.isDaoOnly === true) return false;

  const structuredManagers = [
    property.manager,
    property.management_company,
    property.property_manager,
  ].filter((value) => typeof value === 'string' && value.trim());

  if (structuredManagers.length) {
    return /\bECO Systems\b/i.test(structuredManagers.join(' '));
  }

  for (const update of splitPropertyUpdatesNewestFirst(property.updates)) {
    const managementVote = update.match(managementVotePattern)?.[0];
    if (managementVote) return /\bECO Systems\b/i.test(managementVote);
    if (nonEcoManagerPattern.test(update)) return false;
    if (ecoOperationalPattern.test(update)) return true;
  }

  return false;
};

export const extractMarketplaceProperties = (payload = {}) => {
  const properties = Array.isArray(payload) ? payload : payload?.data?.properties;
  const normalized = (Array.isArray(properties) ? properties : [])
    .map(normalizeCanonicalProperty)
    .filter(Boolean);
  // A current ID that appears anywhere in the feed's migration lineage is
  // ambiguous and therefore cannot become tradable. This catches cross-record
  // lineage collisions in addition to each record's own legacy fields.
  const globalLegacyAssetIds = new Set(normalized.flatMap((property) => property.legacyAssetIds));
  return normalized.filter((property) => !globalLegacyAssetIds.has(property.assetId));
};

export const normalizeMarketplaceRegistryRows = (rows = []) => extractMarketplaceProperties(
  (Array.isArray(rows) ? rows : []).map((row) => ({
    ...(row?.metadata && typeof row.metadata === 'object' ? row.metadata : {}),
    id: row.source_property_id || row.id,
    listingId: row.id,
    assetId: row.current_asset_id,
    assetDecimals: row.asset_decimals,
    assetUnit: row.asset_unit,
    assetClass: row.asset_class || 'real_estate_equity',
    assetTitle: row.asset_title || row.address,
    ownershipInterestPct: row.ownership_interest_pct === null ? null : Number(row.ownership_interest_pct),
    assetLineage: Array.isArray(row.legacy_asset_ids) ? row.legacy_asset_ids : [],
    address: row.address,
    city: row.city,
    state: row.region,
    country: row.country,
    thumbnail: row.image_url,
    manager: row.organization_manager_name,
    dao_app_id: row.dao_app_id,
    participant_app_id: row.participant_app_id,
    organizationId: row.organization_id,
    organizationSlug: row.organization_slug,
    organizationLegalName: row.organization_legal_name,
    organizationLegalNameSourceUrl: row.organization_legal_name_source_url,
    organizationLegalNameSourceLabel: row.organization_legal_name_source_label,
    organizationLegalNameVerifiedAt: row.organization_legal_name_verified_at,
    organizationDisplayName: row.organization_display_name,
    organizationManagerName: row.organization_manager_name,
    organizationType: row.organization_type || 'dao_llc',
    launchCohort: row.launch_cohort,
    catalogSource: row.source,
    propertyLifecycle: row.property_lifecycle,
    governanceSystem: row.governance_system,
    communicationsSystem: row.communications_system,
    governanceUrl: row.governance_url,
    officialCommunicationsUrl: row.official_communications_url,
    governanceReason: row.governance_reason,
  })),
);

export const fetchMarketplaceRegistry = async ({
  supabaseUrl = import.meta.env?.VITE_SUPABASE_URL,
  publishableKey = import.meta.env?.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env?.VITE_SUPABASE_ANON_KEY,
  fetchImpl = fetch,
} = {}) => {
  const baseUrl = String(supabaseUrl || '').replace(/\/$/, '');
  if (!baseUrl || !publishableKey) throw new Error('fre.market catalog is not configured');
  const response = await fetchImpl(`${baseUrl}${MARKETPLACE_CATALOG_PATH}`, {
    headers: {
      Accept: 'application/json',
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
    },
  });
  if (!response.ok) throw new Error(`fre.market catalog returned ${response.status}`);
  const properties = normalizeMarketplaceRegistryRows(await response.json());
  if (!properties.length) throw new Error('fre.market catalog has no active compatible fractional assets');
  return properties;
};

export async function fetchUpstreamMarketplaceProperties() {
  let lastError = null;
  for (const endpoint of [MARKETPLACE_API, DIRECT_MARKETPLACE_API]) {
    try {
      const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`Marketplace API returned ${response.status}`);
      const properties = extractMarketplaceProperties(await response.json());
      if (!properties.length) throw new Error('Marketplace API returned no compatible fractional assets');
      return properties;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Marketplace data is unavailable');
}

export const canUseUpstreamMarketplaceFallback = (requested, isDevelopment = IS_VITE_DEV) => (
  Boolean(requested) && Boolean(isDevelopment)
);

export const selectUpstreamLaunchProperties = (properties = []) => (
  properties.filter(isEcoManagedProperty)
);

/**
 * Production discovery is owned by fre.market and fails closed. The upstream
 * feed remains a development-only convenience and an operator sync input; it
 * never silently authorizes an asset in a production bundle.
 */
export async function fetchMarketplaceProperties({ allowUpstreamFallback = IS_VITE_DEV } = {}) {
  try {
    return await fetchMarketplaceRegistry();
  } catch (registryError) {
    if (!canUseUpstreamMarketplaceFallback(allowUpstreamFallback)) throw registryError;
    const upstream = selectUpstreamLaunchProperties(await fetchUpstreamMarketplaceProperties());
    if (!upstream.length) throw new Error('Upstream marketplace has no compatible ECO launch assets');
    return upstream;
  }
}

export const normalizeAddressLookupKey = (value) => {
  if (!value) return '';

  const [street = '', city = ''] = String(value)
    .split(',')
    .map((part) => part.trim())
    .slice(0, 2);

  return `${street} ${city}`
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
};

export const buildMarketplaceIdSet = (properties = []) => {
  const ids = new Set();

  for (const property of properties) {
    const normalized = normalizeCanonicalProperty(property);
    if (normalized) ids.add(String(normalized.assetId));
  }

  return ids;
};

export const isMarketplaceTradable = (deal = {}, marketplaceIds = new Set()) => {
  const assetId = asPositiveInteger(deal.assetId);
  return Boolean(assetId && marketplaceIds.has(String(assetId)));
};

export const shouldIncludeTradableDeal = (deal = {}, marketplaceIds = new Set()) => {
  if (deal.listingStatus !== 'Active') return false;
  // Never fall back to stale Supabase or metadata guesses for a trade surface.
  if (!marketplaceIds || marketplaceIds.size === 0) return false;
  return isMarketplaceTradable(deal, marketplaceIds);
};

export const normalizeCashflowDeal = (item) => {
  const p = item?.property || {};

  return {
    id: p.id || p.slug || p.assetId,
    property_id: p.id || null,
    assetId: p.assetId || null,
    newAssetId: null,
    address: p.address || 'Unknown property',
    slug: p.slug || null,
    city: p.market || p.city || null,
    state: p.state || null,
    market_price: p.tokenValue ?? null,
    cap_rate: typeof p.cap_rate === 'number' ? p.cap_rate / 100 : null,
    coc: typeof p.coc === 'number' ? p.coc / 100 : null,
    listingStatus: p.listingStatus || null,
    source: 'loftyassist',
  };
};

export const buildLoftyPropertyLookup = (items = []) => {
  const byAddressKey = {};
  const byAssetId = {};

  for (const item of items) {
    const p = normalizeCanonicalProperty(item?.property || {});
    if (!p) continue;
    const key = normalizeAddressLookupKey(p.address);
    if (!key) continue;

    byAddressKey[key] = {
      property_id: p.id || p.slug || null,
      slug: p.slug || null,
      address: p.address || null,
      city: p.market || p.city || null,
      state: p.state || null,
      assetId: p.assetId || null,
      newAssetId: null,
      listingStatus: p.listingStatus || null,
    };

    if (p.assetId) byAssetId[p.assetId] = byAddressKey[key];
  }

  return { byAddressKey, byAssetId };
};

export const attachLoftyPropertyMeta = (items = [], loftyLookup = {}) => {
  const { byAddressKey, byAssetId } = loftyLookup;
  return items.map((item) => {
    // Try assetId first
    if (item.assetId && byAssetId[item.assetId]) {
      const match = byAssetId[item.assetId];
      return { ...item, ...match };
    }
    // Fall back to address lookup
    const lookupValue = item.address || item.scenario || '';
    const loftyMatch = byAddressKey[normalizeAddressLookupKey(lookupValue)];
    if (!loftyMatch) return item;
    return { ...item, ...loftyMatch };
  });
};

export const filterTradableDeals = (items = [], marketplaceIds = new Set()) => (
  items.filter((item) => shouldIncludeTradableDeal(item, marketplaceIds))
);

export const extractLpPools = (payload = {}) => {
  const pools = Array.isArray(payload) ? payload : payload?.data?.pools;
  return Array.isArray(pools) ? pools : [];
};

export const joinCurrentPropertiesWithPools = (properties = [], pools = []) => {
  const poolByAssetId = new Map();
  for (const pool of pools) {
    const assetId = asPositiveInteger(pool?.property?.assetId ?? pool?.assets?.base?.id);
    if (assetId) poolByAssetId.set(assetId, pool);
  }
  return properties.map((property) => ({
    property,
    liquidityPool: poolByAssetId.get(property.assetId) || {},
  }));
};

export async function fetchLpPools() {
  let lastError = null;
  for (const endpoint of [LP_MARKETPLACE_API, FALLBACK_LP_MARKETPLACE_API]) {
    try {
      const response = await fetch(endpoint, { headers: { Accept: 'application/json' } });
      if (!response.ok) throw new Error(`LP marketplace API returned ${response.status}`);
      const pools = extractLpPools(await response.json());
      if (!pools.length) throw new Error('LP marketplace returned no pools');
      return pools;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('LP marketplace data is unavailable');
}

export async function fetchLoftyPropertyItems({ includeAssistFallback = false } = {}) {
  const [properties, pools] = await Promise.all([
    fetchMarketplaceProperties(),
    fetchLpPools(),
  ]);
  const items = joinCurrentPropertiesWithPools(properties, pools);
  return includeAssistFallback ? items : items.filter(({ property }) => isEcoManagedProperty(property));
}

// Fetch live LP marketplace prices (176 pools)
// Returns a map of assetId (Number) -> price (Number in USD)
export async function fetchLpPrices() {
  try {
    const pools = await fetchLpPools();
    const priceMap = {};
    for (const pool of pools) {
      const assetId = pool?.property?.assetId;
      const price = pool?.price;
      if (assetId != null && price != null) {
        priceMap[Number(assetId)] = Number(price);
      }
    }
    return priceMap;
  } catch (err) {
    console.error('Failed to fetch LP prices:', err);
    return {};
  }
}
