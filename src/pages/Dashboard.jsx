import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Building2, CircleDollarSign, Landmark, MapPin, RefreshCw, ShieldCheck } from 'lucide-react';
import PageTitle from '@/components/PageTitle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { algodClient } from '@/lib/algorand';
import { FRE_MARKET_APP_ID } from '@/lib/config';
import { enrichPropertiesWithOnChainMarket } from '@/lib/fractionalMarket';
import { buildMarketplaceOverview, propertyAsk, propertyMarketInventory } from '@/lib/marketplacePortfolio';
import { fetchMarketplaceProperties, getMarketplaceOrganizationLabel } from '@/lib/loftyDeals';

const money = (value) => new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: value >= 1000 ? 0 : 2,
}).format(Number(value) || 0);

const Dashboard = () => {
  const [properties, setProperties] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const current = await fetchMarketplaceProperties();
      setProperties(await enrichPropertiesWithOnChainMarket({ properties: current, appId: FRE_MARKET_APP_ID, algodClient }));
    } catch (loadError) {
      setError(loadError?.message || 'Current marketplace data is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);
  const overview = useMemo(() => buildMarketplaceOverview(properties), [properties]);
  const active = useMemo(() => [...properties]
    .filter((property) => propertyAsk(property) > 0)
    .sort((left, right) => propertyMarketInventory(right) - propertyMarketInventory(left))
    .slice(0, 6), [properties]);

  const metrics = [
    { label: 'Current fractional ASAs', value: overview.assetCount, detail: `${overview.quotedAssets} with active asks`, icon: Building2 },
    { label: 'DAO / participant entities', value: overview.entityCount, detail: 'Distinct on-chain pairings', icon: Landmark },
    { label: 'Markets represented', value: overview.stateCount, detail: 'US states in launch scope', icon: MapPin },
    { label: 'Available at active asks', value: money(overview.availableValue), detail: `${overview.availableTokens.toLocaleString()} tokens`, icon: CircleDollarSign },
  ];

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mx-auto max-w-[1440px] space-y-8">
      <PageTitle title="Market overview" description="Active fre.market catalog, derived from current fractional real-world-asset ASAs." />

      {loading && <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4" role="status" aria-label="Loading market overview">{[0, 1, 2, 3].map((item) => <div key={item} className="h-32 animate-pulse rounded-xl border border-border/70 bg-card" />)}</div>}
      {!loading && error && <Card><CardContent className="flex min-h-48 flex-col items-center justify-center gap-4 text-center"><p className="text-destructive">{error}</p><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card>}

      {!loading && !error && (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            {metrics.map(({ label, value, detail, icon: Icon }) => (
              <Card key={label} className="shadow-none"><CardHeader className="flex flex-row items-center justify-between pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle><Icon className="h-4 w-4 text-emerald-300" /></CardHeader><CardContent><p className="text-3xl font-semibold tabular-nums">{value}</p><p className="mt-1 text-xs text-muted-foreground">{detail}</p></CardContent></Card>
            ))}
          </div>

          <Card className="border-emerald-400/25 bg-emerald-400/[0.05] shadow-none"><CardContent className="flex flex-col gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between"><div className="flex gap-3"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><div><p className="font-medium">Current-token scope is enforced end to end</p><p className="mt-1 text-sm text-muted-foreground">These metrics and trade links are built from canonical fractional asset IDs; migration lineage and legacy ASAs are excluded.</p></div></div><Button asChild variant="outline"><Link to="/"><span>View marketplace</span><ArrowRight className="ml-2 h-4 w-4" /></Link></Button></CardContent></Card>

          <section>
            <div className="mb-4"><h2 className="text-2xl font-semibold">Most available markets</h2><p className="mt-1 text-sm text-muted-foreground">Current catalog assets ranked by tokens offered.</p></div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {active.map((property) => (
                <Card key={property.assetId} className="shadow-none"><CardContent className="space-y-4 pt-6"><div><p className="text-xs font-medium text-emerald-300">{getMarketplaceOrganizationLabel(property)}</p><h3 className="mt-2 font-semibold">{property.assetTitle || property.address}</h3></div><div className="grid grid-cols-2 gap-3 text-sm"><div><p className="text-xs text-muted-foreground">fre.market ask</p><p className="mt-1 font-medium">{money(propertyAsk(property))}</p></div><div><p className="text-xs text-muted-foreground">Market inventory</p><p className="mt-1 font-medium">{propertyMarketInventory(property).toLocaleString()}</p></div></div><Button asChild className="w-full"><Link to={`/trade?assetId=${property.assetId}`}>Trade current ASA {property.assetId}</Link></Button></CardContent></Card>
              ))}
            </div>
          </section>
        </>
      )}
    </motion.div>
  );
};

export default Dashboard;
