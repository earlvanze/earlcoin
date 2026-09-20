import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight, Briefcase, RefreshCw, ShieldCheck, Wallet } from 'lucide-react';
import PageTitle from '@/components/PageTitle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useAppContext } from '@/contexts/AppContext';
import { INDEXER_URL } from '@/lib/config';
import { FRE_MARKET_APP_ID } from '@/lib/config';
import { algodClient } from '@/lib/algorand';
import { enrichPropertiesWithOnChainMarket } from '@/lib/fractionalMarket';
import { fetchMarketplaceProperties, getMarketplaceOrganizationLabel } from '@/lib/loftyDeals';
import { buildCurrentWalletPortfolio } from '@/lib/marketplacePortfolio';

const money = (value) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(Number(value) || 0);
const tokens = (value) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 6 }).format(Number(value) || 0);

const Portfolio = () => {
  const { accountAddress, handleConnect, isConnected } = useAppContext();
  const [properties, setProperties] = useState([]);
  const [accountAssets, setAccountAssets] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = async () => {
    if (!accountAddress) return;
    setLoading(true);
    setError('');
    try {
      const [current, accountResponse] = await Promise.all([
        fetchMarketplaceProperties(),
        fetch(`${INDEXER_URL}/v2/accounts/${accountAddress}`, { headers: { Accept: 'application/json' } }),
      ]);
      if (!accountResponse.ok) throw new Error(`Algorand Indexer returned ${accountResponse.status}`);
      const account = (await accountResponse.json()).account;
      setProperties(await enrichPropertiesWithOnChainMarket({ properties: current, appId: FRE_MARKET_APP_ID, algodClient }));
      setAccountAssets(account?.assets || []);
    } catch (loadError) {
      setError(loadError?.message || 'Wallet portfolio is unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (accountAddress) load();
    else { setProperties([]); setAccountAssets([]); setError(''); }
  }, [accountAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  const holdings = useMemo(() => buildCurrentWalletPortfolio(properties, accountAssets), [properties, accountAssets]);
  const estimatedValue = useMemo(() => holdings.reduce((sum, holding) => sum + holding.estimatedValue, 0), [holdings]);

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mx-auto max-w-6xl space-y-8">
      <PageTitle title="My property portfolio" description="Current fractional property ASAs held by your connected Algorand wallet." />

      {!isConnected && <Card className="shadow-none"><CardContent className="flex min-h-64 flex-col items-center justify-center text-center"><Wallet className="mb-4 h-9 w-9 text-emerald-300" /><h2 className="text-xl font-semibold">Connect your wallet</h2><p className="mt-2 max-w-lg text-sm text-muted-foreground">Your portfolio is read directly from Algorand and matched only against the current fractional-ASA launch allowlist.</p><Button onClick={handleConnect} className="mt-5"><Wallet className="mr-2 h-4 w-4" />Connect Pera wallet</Button></CardContent></Card>}

      {isConnected && loading && <div className="grid gap-4 md:grid-cols-2" role="status" aria-label="Loading wallet portfolio">{[0, 1, 2, 3].map((item) => <div key={item} className="h-48 animate-pulse rounded-xl border border-border/70 bg-card" />)}</div>}
      {isConnected && !loading && error && <Card><CardContent className="flex min-h-48 flex-col items-center justify-center gap-4 text-center"><p className="text-destructive">{error}</p><Button variant="outline" onClick={load}><RefreshCw className="mr-2 h-4 w-4" />Retry</Button></CardContent></Card>}

      {isConnected && !loading && !error && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="shadow-none"><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Current assets held</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold tabular-nums">{holdings.length}</p></CardContent></Card>
            <Card className="shadow-none"><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Estimated at active asks</CardTitle></CardHeader><CardContent><p className="text-3xl font-semibold tabular-nums">{money(estimatedValue)}</p></CardContent></Card>
            <Card className="shadow-none"><CardHeader className="pb-2"><CardTitle className="text-sm text-muted-foreground">Connected wallet</CardTitle></CardHeader><CardContent><p className="truncate font-mono text-sm">{accountAddress}</p></CardContent></Card>
          </div>

          <div className="flex gap-3 rounded-xl border border-emerald-400/25 bg-emerald-400/[0.05] p-4"><ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-emerald-300" /><div><p className="font-medium">Legacy balances are never presented as tradable</p><p className="mt-1 text-sm text-muted-foreground">Only exact current asset IDs from the active fre.market catalog appear here. Historical tokens, unrelated ASAs, and zero-balance opt-ins are excluded.</p></div></div>

          {holdings.length === 0 ? (
            <Card className="shadow-none"><CardContent className="flex min-h-64 flex-col items-center justify-center text-center"><Briefcase className="mb-4 h-9 w-9 text-muted-foreground" /><h2 className="text-xl font-semibold">No current catalog assets found</h2><p className="mt-2 max-w-lg text-sm text-muted-foreground">This wallet does not currently hold a compatible fractional ASA from the active fre.market catalog. Legacy property tokens are intentionally not substituted.</p><Button asChild className="mt-5"><Link to="/">Browse current assets<ArrowRight className="ml-2 h-4 w-4" /></Link></Button></CardContent></Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2">
              {holdings.map((holding) => (
                <Card key={holding.assetId} className="shadow-none"><CardContent className="space-y-5 pt-6"><div><p className="text-xs font-medium text-emerald-300">{getMarketplaceOrganizationLabel(holding)}</p><h2 className="mt-2 text-lg font-semibold">{holding.address}</h2><p className="mt-1 font-mono text-xs text-muted-foreground">Current ASA {holding.assetId}</p></div><div className="grid grid-cols-3 gap-3 text-sm"><div><p className="text-xs text-muted-foreground">Tokens</p><p className="mt-1 font-medium">{tokens(holding.tokens)}</p></div><div><p className="text-xs text-muted-foreground">Active ask</p><p className="mt-1 font-medium">{money(holding.ask)}</p></div><div><p className="text-xs text-muted-foreground">Estimated value</p><p className="mt-1 font-medium">{money(holding.estimatedValue)}</p></div></div><div className="grid grid-cols-2 gap-3"><Button asChild variant="outline"><Link to={`/diligence/${holding.assetId}`}>Due diligence</Link></Button><Button asChild><Link to={`/trade?assetId=${holding.assetId}`}>Trade current ASA<ArrowRight className="ml-2 h-4 w-4" /></Link></Button></div></CardContent></Card>
              ))}
            </div>
          )}
        </>
      )}
    </motion.div>
  );
};

export default Portfolio;
