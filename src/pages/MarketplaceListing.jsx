import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { ArrowLeft, ArrowRight, Building2, ExternalLink, FileText, Landmark, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BRAND } from '@/lib/brand';
import { algodClient } from '@/lib/algorand';
import { FRE_MARKET_APP_ID } from '@/lib/config';
import { enrichPropertiesWithOnChainMarket } from '@/lib/fractionalMarket';
import { propertyAsk, propertyMarketInventory } from '@/lib/marketplacePortfolio';
import {
  fetchMarketplaceProperties,
  getEntityContractLabel,
  getMarketplaceDocuments,
  getMarketplaceAuthority,
  getMarketplaceOrganizationLabel,
} from '@/lib/loftyDeals';

const money = (value, fallback = 'Not reported') => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0
    ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(number)
    : fallback;
};

const percent = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? `${number.toFixed(2)}%` : 'Not reported';
};

const askPrice = propertyAsk;

const plainDescription = (value) => String(value || '')
  .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
  .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  .replace(/^\s{0,3}#{1,6}\s+/gm, '')
  .replace(/^\s*[-*+]\s+/gm, '')
  .replace(/[*_`]+/g, '')
  .replace(/[\u2014\u2013]/g, '-')
  .replace(/\n{3,}/g, '\n\n')
  .trim()
  .slice(0, 1400);

const MarketplaceListing = () => {
  const { assetId: assetIdParam } = useParams();
  const assetId = Number(assetIdParam);
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const property = useMemo(
    () => properties.find((item) => item.assetId === assetId),
    [assetId, properties],
  );

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const current = await fetchMarketplaceProperties();
      setProperties(await enrichPropertiesWithOnChainMarket({ properties: current, appId: FRE_MARKET_APP_ID, algodClient }));
    } catch (loadError) {
      setError(loadError?.message || 'Listing data is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  if (loading) {
    return <div className="mx-auto max-w-[1200px] space-y-6" aria-busy="true"><div className="h-5 w-40 animate-pulse rounded bg-secondary" /><div className="grid gap-8 lg:grid-cols-[1.4fr_0.8fr]"><div className="aspect-[16/10] animate-pulse rounded-xl bg-secondary" /><div className="space-y-4"><div className="h-10 animate-pulse rounded bg-secondary" /><div className="h-40 animate-pulse rounded-xl bg-secondary" /></div></div></div>;
  }

  if (error) {
    return <Card className="mx-auto max-w-3xl shadow-none"><CardContent className="flex min-h-[320px] flex-col items-center justify-center gap-4 text-center"><p className="text-destructive">{error}</p><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card>;
  }

  if (!property || !Number.isSafeInteger(assetId) || assetId <= 0) {
    return <Card className="mx-auto max-w-3xl shadow-none"><CardContent className="flex min-h-[320px] flex-col items-center justify-center text-center"><Building2 className="mb-3 h-9 w-9 text-muted-foreground" /><h1 className="text-xl font-semibold">Current property listing not found</h1><p className="mt-2 max-w-md text-sm text-muted-foreground">This ASA is not in the active fre.market property catalog. Legacy and unsupported assets do not receive listing pages.</p><Button asChild variant="outline" className="mt-5"><Link to="/marketplace">Return to marketplace</Link></Button></CardContent></Card>;
  }

  const documents = getMarketplaceDocuments(property);
  const authority = getMarketplaceAuthority(property);
  const availableTokens = propertyMarketInventory(property);
  const overview = plainDescription(property.description);
  const title = `${property.address} fractional property | ${BRAND.name}`;

  return (
    <main className="mx-auto max-w-[1200px] space-y-8">
      <Helmet><title>{title}</title><meta name="description" content={`Review the current fractional ASA, DAO LLC identity, documents, and trading details for ${property.address}.`} /></Helmet>

      <Link to="/marketplace" className="inline-flex items-center text-sm text-muted-foreground transition-colors hover:text-foreground"><ArrowLeft className="mr-2 h-4 w-4" />Back to marketplace</Link>

      <section className="grid gap-8 border-b border-border/70 pb-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.75fr)] lg:items-start">
        <div className="overflow-hidden rounded-xl border border-border/70 bg-secondary">
          {property.thumbnail ? <img src={property.thumbnail} alt={`Property at ${property.address}`} className="aspect-[16/10] h-full w-full object-cover" /> : <div className="flex aspect-[16/10] items-center justify-center"><Building2 className="h-12 w-12 text-muted-foreground" /></div>}
        </div>
        <div className="space-y-6">
          <div>
            <p className="text-sm font-semibold text-emerald-300">{getMarketplaceOrganizationLabel(property)}</p>
            <h1 className="mt-3 text-4xl font-semibold leading-[1.05] tracking-[-0.03em] sm:text-5xl">{property.address}</h1>
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">A current fractional property ASA in the verified fre.market catalog. Review the entity and asset proof before trading.</p>
          </div>
          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-y border-border/70 py-5">
            <div><dt className="text-xs text-muted-foreground">Current ask</dt><dd className="mt-1 text-xl font-semibold">{money(askPrice(property), 'No active ask')}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Tokens for sale</dt><dd className="mt-1 text-xl font-semibold tabular-nums">{availableTokens.toLocaleString()}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Cash on cash</dt><dd className="mt-1 font-medium">{percent(property.coc)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Monthly rent</dt><dd className="mt-1 font-medium">{money(property.monthly_rent)}</dd></div>
          </dl>
          <div className="grid grid-cols-2 gap-3"><Button asChild variant="outline" size="lg"><Link to={`/diligence/${property.assetId}`}>Due diligence</Link></Button><Button asChild size="lg"><Link to={`/trade?assetId=${property.assetId}`}>Trade current ASA<ArrowRight className="ml-2 h-4 w-4" /></Link></Button></div>
        </div>
      </section>

      <section className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.72fr)]">
        <div className="space-y-8">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Property and token</h2>
            <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
              <div><dt className="text-xs text-muted-foreground">Property type</dt><dd className="mt-1 capitalize">{property.property_type || 'Not reported'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Region</dt><dd className="mt-1">{[property.city, property.state, property.country].filter(Boolean).join(', ') || 'Not reported'}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Token unit</dt><dd className="mt-1 font-mono">{property.assetUnit}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Fraction precision</dt><dd className="mt-1">{property.assetDecimals} decimals</dd></div>
              <div><dt className="text-xs text-muted-foreground">Current Algorand ASA</dt><dd className="mt-1 font-mono">{property.assetId}</dd></div>
              <div><dt className="text-xs text-muted-foreground">Entity contracts</dt><dd className="mt-1">{getEntityContractLabel(property)}</dd></div>
            </dl>
          </div>

          {overview && <div><h2 className="text-2xl font-semibold tracking-tight">Overview</h2><p className="mt-4 whitespace-pre-line text-sm leading-7 text-muted-foreground">{overview}</p></div>}

          <div>
            <h2 className="text-2xl font-semibold tracking-tight">Documents and evidence</h2>
            <div className="mt-4 space-y-2">
              {property.organizationLegalNameSourceUrl && <a href={property.organizationLegalNameSourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-start justify-between gap-4 rounded-xl border border-border/70 p-4 transition-colors hover:border-emerald-400/40"><span className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><span><span className="block font-medium">Legal entity evidence</span><span className="mt-1 block text-xs leading-relaxed text-muted-foreground">{property.organizationLegalNameSourceLabel}</span></span></span><ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" /></a>}
              {documents.map((document) => document.isInternalVault ? <Link key={document.targetUrl} to={document.targetUrl} className="flex items-center justify-between gap-4 rounded-xl border border-border/70 p-4 transition-colors hover:border-emerald-400/40"><span className="flex items-center gap-3"><FileText className="h-5 w-5 text-emerald-300" /><span className="font-medium">{document.title}</span></span><span className="text-xs font-medium text-emerald-300">Open vault</span></Link> : <a key={document.targetUrl} href={document.targetUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between gap-4 rounded-xl border border-border/70 p-4 transition-colors hover:border-emerald-400/40"><span className="flex items-center gap-3"><FileText className="h-5 w-5 text-muted-foreground" /><span className="font-medium">{document.title}</span></span><ExternalLink className="h-4 w-4 shrink-0 text-muted-foreground" /></a>)}
              {!property.organizationLegalNameSourceUrl && documents.length === 0 && <p className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">No public documents are attached to this listing.</p>}
            </div>
          </div>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-6">
          <div className="rounded-xl border border-emerald-400/25 bg-emerald-400/[0.06] p-5">
            <div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><div><h2 className="font-semibold">Current asset verified</h2><p className="mt-2 text-sm leading-relaxed text-muted-foreground">fre.market admits only the cataloged current ASA. Historical lineage IDs cannot be selected or submitted to the settlement contract.</p></div></div>
          </div>
          <div className="rounded-xl border border-border/70 p-5">
            <h2 className="font-semibold">Legal entity</h2>
            <p className="mt-3 text-sm leading-relaxed">{property.organizationLegalName}</p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">Managed by {property.organizationManagerName || 'ECO Systems LLC'}. Identity evidence was verified {property.organizationLegalNameVerifiedAt ? new Date(property.organizationLegalNameVerifiedAt).toLocaleDateString() : 'before activation'}.</p>
          </div>
          <div className="rounded-xl border border-border/70 p-5">
            <div className="flex gap-3">
              <Landmark className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" />
              <div>
                <h2 className="font-semibold">Governance route</h2>
                <p className="mt-2 text-sm leading-relaxed">{authority.governanceLabel}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{authority.communicationsLabel}. Trading settles on fre.market independently of the communications interface.</p>
                {(authority.officialCommunicationsUrl || authority.governanceUrl) && <a href={authority.officialCommunicationsUrl || authority.governanceUrl} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center text-xs font-medium text-emerald-300 hover:text-emerald-200">Open official record<ExternalLink className="ml-1.5 h-3.5 w-3.5" /></a>}
              </div>
            </div>
          </div>
          <p className="px-1 text-xs leading-relaxed text-muted-foreground">Marketplace information is provided for review and does not guarantee returns. Wallet identity, asset opt-ins, live quotes, and settlement inventory are checked again before a trade can be submitted.</p>
        </aside>
      </section>
    </main>
  );
};

export default MarketplaceListing;
