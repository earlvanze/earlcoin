import { normalizeMarketplaceRegistryRows } from '../../src/lib/loftyDeals.js';

export const FRE_MARKET_SUPABASE_URL = 'https://euvxqnabgvbmbnofefqt.supabase.co';
const CATALOG_PATH = '/rest/v1/marketplace_catalog?select=*&order=organization_display_name.asc,address.asc';

export const fetchActiveMarketplaceCatalog = async ({
  fetchImpl = fetch,
  supabaseUrl = process.env.VITE_SUPABASE_URL || FRE_MARKET_SUPABASE_URL,
  publishableKey = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || process.env.FRE_MARKET_SUPABASE_PUBLISHABLE_KEY,
} = {}) => {
  const baseUrl = String(supabaseUrl || '').replace(/\/$/, '');
  if (baseUrl !== FRE_MARKET_SUPABASE_URL) {
    throw new Error(`Refusing catalog from ${baseUrl || 'an unset URL'}; expected ${FRE_MARKET_SUPABASE_URL}`);
  }
  if (!String(publishableKey || '').startsWith('sb_publishable_')) {
    throw new Error('The fre.market Supabase publishable key is required');
  }
  const response = await fetchImpl(`${baseUrl}${CATALOG_PATH}`, {
    headers: {
      Accept: 'application/json',
      apikey: publishableKey,
      Authorization: `Bearer ${publishableKey}`,
    },
  });
  if (!response.ok) throw new Error(`fre.market catalog returned HTTP ${response.status}`);
  const properties = normalizeMarketplaceRegistryRows(await response.json());
  if (!properties.length) throw new Error('fre.market catalog has no active compatible fractional ASAs');
  return properties;
};
