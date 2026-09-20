import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet';
import { ArrowLeft, Building2, FileText, RefreshCw, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { BRAND } from '@/lib/brand';
import { algodClient } from '@/lib/algorand';
import { FRE_MARKET_APP_ID } from '@/lib/config';
import { enrichPropertiesWithOnChainMarket } from '@/lib/fractionalMarket';
import { buildDueDiligence } from '@/lib/dueDiligence';
import { propertyAsk, propertyMarketInventory } from '@/lib/marketplacePortfolio';
import { fetchMarketplaceProperties, getEntityContractLabel, getMarketplaceDocuments, getMarketplaceOrganizationLabel } from '@/lib/loftyDeals';

const currency = (value) => value !== null && value !== undefined && Number.isFinite(Number(value))
  ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(Number(value))
  : 'Not reported';
const percent = (value) => value !== null && value !== undefined && Number.isFinite(Number(value))
  ? `${Number(value).toFixed(2)}%`
  : 'Not reported';

export default function Diligence() {
  const { assetId: param } = useParams();
  const assetId = Number(param);
  const [properties, setProperties] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const property = useMemo(() => properties.find((item) => item.assetId === assetId), [properties, assetId]);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const catalog = await fetchMarketplaceProperties();
      setProperties(await enrichPropertiesWithOnChainMarket({ properties: catalog, appId: FRE_MARKET_APP_ID, algodClient }));
    } catch (loadError) { setError(loadError?.message || 'Due diligence is unavailable.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  if (loading) return <div className="mx-auto max-w-5xl space-y-5" aria-busy="true"><div className="h-5 w-44 animate-pulse rounded bg-secondary" /><div className="h-48 animate-pulse rounded-xl bg-secondary" /></div>;
  if (error) return <Card className="mx-auto max-w-3xl shadow-none"><CardContent className="flex min-h-[280px] flex-col items-center justify-center gap-4"><p className="text-destructive">{error}</p><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card>;
  if (!property) return <Card className="mx-auto max-w-3xl shadow-none"><CardContent className="flex min-h-[280px] flex-col items-center justify-center text-center"><Building2 className="mb-3 h-9 w-9 text-muted-foreground" /><h1 className="text-xl font-semibold">Due diligence record not found</h1><p className="mt-2 text-sm text-muted-foreground">Only active current-ASAs receive a fre.market diligence record.</p><Button asChild variant="outline" className="mt-5"><Link to="/marketplace">View marketplace</Link></Button></CardContent></Card>;

  const diligence = buildDueDiligence(property);
  const documents = getMarketplaceDocuments(property);
  return <main className="mx-auto max-w-5xl space-y-8">
    <Helmet><title>{`${property.address} due diligence | ${BRAND.name}`}</title><meta name="description" content={`Primary-source property, entity, and financial record for ${property.address}.`} /></Helmet>
    <Link to={`/marketplace/${property.assetId}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="mr-2 h-4 w-4" />Back to listing</Link>
    <header className="border-b border-border/70 pb-8"><p className="text-sm font-semibold text-emerald-300">Property vault · current ASA {property.assetId}</p><h1 className="mt-3 text-4xl font-semibold tracking-[-0.035em] sm:text-5xl">{property.address}</h1><p className="mt-4 max-w-3xl text-base leading-relaxed text-muted-foreground">A single review surface for the asset identity, entity record, financial inputs, and attached source material used to evaluate this listing.</p></header>
    <div className="grid gap-5 md:grid-cols-3"><Card className="shadow-none"><CardContent className="pt-5"><p className="text-xs text-muted-foreground">Issuer</p><p className="mt-2 font-semibold">{getMarketplaceOrganizationLabel(property)}</p></CardContent></Card><Card className="shadow-none"><CardContent className="pt-5"><p className="text-xs text-muted-foreground">Entity contracts</p><p className="mt-2 text-sm font-medium">{getEntityContractLabel(property)}</p></CardContent></Card><Card className="shadow-none"><CardContent className="pt-5"><p className="text-xs text-muted-foreground">Token precision</p><p className="mt-2 font-semibold">{property.assetDecimals} decimals · {property.assetUnit}</p></CardContent></Card></div>
    <section className="rounded-xl border border-border/70 bg-card/40 p-5"><div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="text-xs font-semibold uppercase tracking-[0.12em] text-emerald-300">Investor decision snapshot</p><h2 className="mt-2 text-xl font-semibold">Market and record status</h2></div><Button asChild><Link to={`/trade?assetId=${property.assetId}`}>Trade current ASA</Link></Button></div><dl className="mt-5 grid gap-4 sm:grid-cols-3"><div><dt className="text-xs text-muted-foreground">Current ask</dt><dd className="mt-1 font-semibold tabular-nums">{propertyAsk(property) ? currency(propertyAsk(property)) : 'No active ask'}</dd></div><div><dt className="text-xs text-muted-foreground">Market inventory</dt><dd className="mt-1 font-semibold tabular-nums">{propertyMarketInventory(property).toLocaleString()} tokens</dd></div><div><dt className="text-xs text-muted-foreground">Financial record</dt><dd className={diligence.completeness.hasFinancialSnapshot ? 'mt-1 font-semibold text-emerald-300' : 'mt-1 font-semibold text-muted-foreground'}>{diligence.completeness.hasFinancialSnapshot ? `${diligence.completeness.populatedFinancials} reported inputs` : 'No reported inputs'}</dd></div></dl></section>
    <section className="grid gap-8 lg:grid-cols-[1fr_0.9fr]"><div><h2 className="text-2xl font-semibold">Financial data</h2><p className="mt-2 text-sm text-muted-foreground">Reported inputs only. Values without a supplied source remain unfilled.</p><dl className="mt-5 divide-y divide-border/70 rounded-xl border border-border/70">{diligence.financials.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-4 px-5 py-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{currency(value)}</dd></div>)}</dl></div><div><h2 className="text-2xl font-semibold">Return profile</h2><p className="mt-2 text-sm text-muted-foreground">Calculated only when the necessary reported inputs are present.</p><dl className="mt-5 divide-y divide-border/70 rounded-xl border border-border/70">{diligence.returnMetrics.map(([label, value]) => <div key={label} className="flex items-center justify-between gap-4 px-5 py-4"><dt className="text-sm text-muted-foreground">{label}</dt><dd className="font-medium tabular-nums">{percent(value)}</dd></div>)}</dl>{diligence.sourceDate && <p className="mt-3 text-xs text-muted-foreground">Financial record date: {new Date(diligence.sourceDate).toLocaleDateString()}</p>}</div></section>
    <section><h2 className="text-2xl font-semibold">Source material</h2><div className="mt-5 space-y-2">{property.organizationLegalNameSourceUrl && <a href={property.organizationLegalNameSourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-xl border border-border/70 p-4 hover:border-emerald-400/40"><span className="flex items-center gap-3"><ShieldCheck className="h-5 w-5 text-emerald-300" /><span><span className="block font-medium">Legal entity evidence</span><span className="text-xs text-muted-foreground">{property.organizationLegalNameSourceLabel}</span></span></span><span className="text-xs text-muted-foreground">Open source</span></a>}{documents.map((document) => document.isInternalVault ? <Link key={document.targetUrl} to={document.targetUrl} className="flex items-center justify-between rounded-xl border border-border/70 p-4 hover:border-emerald-400/40"><span className="flex items-center gap-3"><FileText className="h-5 w-5 text-emerald-300" /><span className="font-medium">{document.title}</span></span><span className="text-xs text-emerald-300">In vault</span></Link> : <a key={document.targetUrl} href={document.targetUrl} target="_blank" rel="noopener noreferrer" className="flex items-center justify-between rounded-xl border border-border/70 p-4 hover:border-emerald-400/40"><span className="flex items-center gap-3"><FileText className="h-5 w-5 text-muted-foreground" /><span className="font-medium">{document.title}</span></span><span className="text-xs text-muted-foreground">Open source</span></a>)}{!property.organizationLegalNameSourceUrl && !documents.length && <p className="rounded-xl border border-border/70 p-4 text-sm text-muted-foreground">No public source material is attached to this active listing.</p>}</div></section>
  </main>;
}
