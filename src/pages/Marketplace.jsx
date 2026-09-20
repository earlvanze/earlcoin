import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Helmet } from 'react-helmet';
import { ArrowRight, Building2, CheckCircle2, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { BRAND } from '@/lib/brand';
import { algodClient } from '@/lib/algorand';
import { FRE_MARKET_APP_ID } from '@/lib/config';
import { enrichPropertiesWithOnChainMarket } from '@/lib/fractionalMarket';
import { countMarketplaceEntities, fetchMarketplaceProperties, getEntityContractLabel, getMarketplaceAuthority, getMarketplaceOrganizationLabel } from '@/lib/loftyDeals';
import { propertyAsk, propertyMarketInventory } from '@/lib/marketplacePortfolio';
import { buildDueDiligence } from '@/lib/dueDiligence';

const formatPercent = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2)}%` : 'Not reported';
};

const formatPrice = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(number)
    : 'No active ask';
};

const getAskPrice = propertyAsk;
const getEntityLabel = (property) => `${getMarketplaceOrganizationLabel(property)} / ${getEntityContractLabel(property)} / ${property.assetUnit || `ASA ${property.assetId}`}`;

const ListingSkeleton = () => (
  <div className="overflow-hidden rounded-xl border border-border/70 bg-card" aria-hidden="true">
    <div className="aspect-[16/9] animate-pulse bg-secondary/70" />
    <div className="space-y-5 p-5">
      <div className="space-y-3">
        <div className="h-3 w-2/3 animate-pulse rounded bg-secondary" />
        <div className="h-6 w-5/6 animate-pulse rounded bg-secondary" />
      </div>
      <div className="grid grid-cols-3 gap-3">
        {[0, 1, 2].map((item) => <div key={item} className="h-12 animate-pulse rounded bg-secondary/70" />)}
      </div>
      <div className="h-10 animate-pulse rounded-md bg-secondary/70" />
    </div>
  </div>
);

const Marketplace = () => {
  const [properties, setProperties] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const entityCount = useMemo(() => countMarketplaceEntities(properties), [properties]);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const current = await fetchMarketplaceProperties();
      setProperties(await enrichPropertiesWithOnChainMarket({ properties: current, appId: FRE_MARKET_APP_ID, algodClient }));
    } catch (loadError) {
      setError(loadError?.message || 'Marketplace data is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const visible = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const sorted = [...properties].sort((a, b) => propertyMarketInventory(b) - propertyMarketInventory(a));
    if (!normalizedQuery) return sorted;
    return sorted.filter((property) => [
      property.address,
      property.assetUnit,
      property.assetId,
      property.city,
      property.state,
      getEntityLabel(property),
    ].filter(Boolean).join(' ').toLowerCase().includes(normalizedQuery));
  }, [properties, query]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mx-auto max-w-[1440px] space-y-8">
      <Helmet>
        <title>{`Fractional asset marketplace | ${BRAND.name}`}</title>
        <meta name="description" content="Trade current fractional real-world-asset ASAs from reviewed issuer listings on fre.market." />
      </Helmet>

      <section className="grid gap-8 border-b border-border/70 pb-8 lg:grid-cols-[minmax(0,1.6fr)_minmax(280px,0.8fr)] lg:items-end">
        <div>
          <p className="mb-3 text-sm font-semibold text-emerald-300">Launched with the ECO Systems managed portfolio</p>
          <h1 className="max-w-3xl text-4xl font-semibold leading-[1.05] tracking-[-0.035em] text-foreground sm:text-5xl lg:text-6xl">
            Buy and sell fractional real-world assets.
          </h1>
          <p className="mt-4 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
            Trade current Algorand ASAs with USDC settlement across property equity, notes, energy projects, and partnership interests.
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-6 border-l-0 border-border/70 lg:border-l lg:pl-8">
          <div>
            <dt className="text-sm text-muted-foreground">Tradable assets</dt>
            <dd className="mt-1 text-4xl font-semibold tabular-nums">{loading ? '...' : properties.length}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">Legal entities</dt>
            <dd className="mt-1 text-4xl font-semibold tabular-nums">{loading ? '...' : entityCount}</dd>
          </div>
        </dl>
      </section>

      <div className="flex flex-col gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
          <div>
            <p className="font-medium">Only reviewed current asset tokens can trade</p>
            <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">Legacy ASAs and historical lineage IDs are blocked before an order reaches your wallet.</p>
          </div>
        </div>
        <div className="flex w-fit items-center gap-1.5 whitespace-nowrap text-sm font-medium text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Legacy ASAs blocked</div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="w-full max-w-xl space-y-2">
          <label htmlFor="marketplace-search" className="text-sm font-medium">Search assets</label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input id="marketplace-search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Address, entity, token, or ASA" className="h-11 bg-card pl-9" />
          </div>
        </div>
        {!loading && !error && <p className="text-sm text-muted-foreground" aria-live="polite">Showing {visible.length} of {properties.length}</p>}
      </div>

      {loading && (
        <div>
          <p className="sr-only" role="status">Loading current assets</p>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((item) => <ListingSkeleton key={item} />)}</div>
        </div>
      )}

      {!loading && error && (
        <Card className="shadow-none"><CardContent className="flex min-h-[240px] flex-col items-center justify-center gap-4 text-center"><p className="text-destructive">{error}</p><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" /> Retry</Button></CardContent></Card>
      )}

      {!loading && !error && visible.length === 0 && (
        <Card className="shadow-none"><CardContent className="flex min-h-[240px] flex-col items-center justify-center text-center"><Building2 className="mb-3 h-8 w-8 text-muted-foreground" /><p className="font-medium">No matching current assets</p><p className="mt-1 text-sm text-muted-foreground">Try a different address, entity, token, or ASA.</p></CardContent></Card>
      )}

      {!loading && !error && visible.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visible.map((property) => (
            <Card key={property.assetId} className="group overflow-hidden border-border/70 bg-card shadow-none transition-transform duration-200 hover:-translate-y-0.5 motion-reduce:transform-none motion-reduce:transition-none">
              <div className="aspect-[16/9] bg-secondary">
                {property.thumbnail ? <img src={property.thumbnail} alt={`Property at ${property.address}`} className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015] motion-reduce:transform-none motion-reduce:transition-none" loading="lazy" /> : <div className="flex h-full items-center justify-center"><Building2 className="h-10 w-10 text-muted-foreground" /></div>}
              </div>
              <CardContent className="space-y-4 pt-5">
                <div>
                  <p className="text-xs font-medium leading-relaxed text-emerald-300">{getMarketplaceOrganizationLabel(property)}</p>
                  <h2 className="mt-2 text-lg font-semibold leading-snug">{property.address}</h2>
                </div>
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div><p className="text-xs text-muted-foreground">Ask</p><p className="mt-1 font-medium">{formatPrice(getAskPrice(property))}</p></div>
                  <div><p className="text-xs text-muted-foreground">Cash on cash</p><p className="mt-1 font-medium">{formatPercent(property.coc)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Market inventory</p><p className="mt-1 font-medium">{propertyMarketInventory(property).toLocaleString()}</p></div>
                </div>
                <div className="rounded-md border border-border/70 bg-secondary/30 px-3 py-2 text-xs text-muted-foreground">
                  {property.organizationLegalName && <><span className="font-medium text-foreground">{property.organizationLegalName}</span><br /></>}
                  <span>{getEntityContractLabel(property)}</span><br />
                  Current ASA <span className="font-mono text-foreground">{property.assetId}</span><span className="mx-1.5 text-border">/</span>{property.assetDecimals} decimals
                  <br />{getMarketplaceAuthority(property).governanceLabel}
                </div>
                <div className="flex items-center justify-between rounded-md bg-secondary/30 px-3 py-2 text-xs">
                  <span className="text-muted-foreground">Financial record</span>
                  <span className={buildDueDiligence(property).completeness.hasFinancialSnapshot ? 'font-medium text-emerald-300' : 'text-muted-foreground'}>
                    {buildDueDiligence(property).completeness.hasFinancialSnapshot ? `${buildDueDiligence(property).completeness.populatedFinancials} reported inputs` : 'No reported inputs'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button asChild variant="outline"><Link to={`/marketplace/${property.assetId}`}>View details</Link></Button>
                  <Button asChild><Link to={`/trade?assetId=${property.assetId}`}><span>Trade</span><ArrowRight className="ml-2 h-4 w-4" /></Link></Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </motion.div>
  );
};

export default Marketplace;
