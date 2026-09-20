import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import algosdk from 'algosdk';
import { motion } from 'framer-motion';
import { AlertTriangle, ArrowRightLeft, CheckCircle2, Loader2, Wallet } from 'lucide-react';
import PageTitle from '@/components/PageTitle';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useToast } from '@/components/ui/use-toast';
import { useAppContext } from '@/contexts/AppContext';
import { algodClient, getKycRegistryStatus } from '@/lib/algorand';
import { FRE_MARKET_APP_ID, KYC_REGISTRY_APP_ID, USDC_ASA_ID } from '@/lib/config';
import { buildFractionalTradeGroup, calculateSettlementMicro, evaluateTradeReadiness, parseTokenAmount, quoteFromBytes } from '@/lib/fractionalMarket';
import { fetchMarketplaceProperties, getEntityContractLabel, getMarketplaceOrganizationLabel } from '@/lib/loftyDeals';

const assetBalance = (account, assetId) => {
  const holding = (account?.assets || []).find((asset) => Number(asset['asset-id']) === Number(assetId));
  return { optedIn: Boolean(holding), amount: BigInt(holding?.amount || 0) };
};

const displayUnits = (baseUnits, decimals) => Number(baseUnits) / (10 ** decimals);

const FractionalTrade = () => {
  const [searchParams] = useSearchParams();
  const { toast } = useToast();
  const { isConnected, accountAddress, handleConnect, peraWallet, kycVerified } = useAppContext();
  const [properties, setProperties] = useState([]);
  const [assetId, setAssetId] = useState(0);
  const [side, setSide] = useState('buy');
  const [amount, setAmount] = useState('1');
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [market, setMarket] = useState({ assetId: 0, listed: false, bidMicro: 0n, askMicro: 0n, walletProperty: 0n, walletUsdc: 0n, walletPropertyOpted: false, walletUsdcOpted: false, marketProperty: 0n, marketUsdc: 0n, registry: null });
  const refreshRequestId = useRef(0);

  const property = useMemo(() => properties.find((item) => item.assetId === assetId), [properties, assetId]);
  const amountBase = useMemo(() => parseTokenAmount(amount, property?.assetDecimals || 6), [amount, property]);
  const marketMatchesAsset = market.assetId === assetId;
  const activeQuote = marketMatchesAsset ? (side === 'buy' ? market.askMicro : market.bidMicro) : 0n;
  const settlementMicro = useMemo(() => amountBase && activeQuote
    ? calculateSettlementMicro(amountBase, property?.assetDecimals || 6, activeQuote)
    : null, [amountBase, activeQuote, property]);

  useEffect(() => {
    fetchMarketplaceProperties()
      .then((items) => {
        setProperties(items);
        const requested = Number(searchParams.get('assetId'));
        setAssetId(items.some((item) => item.assetId === requested) ? requested : (items[0]?.assetId || 0));
      })
      .catch((error) => toast({ variant: 'destructive', title: 'Marketplace unavailable', description: error.message }))
      .finally(() => setLoading(false));
  }, [searchParams, toast]);

  const refreshState = async () => {
    if (!assetId) return;
    const requestId = ++refreshRequestId.current;
    const registry = isConnected && accountAddress
      ? await getKycRegistryStatus(accountAddress, KYC_REGISTRY_APP_ID)
      : null;
    let account = null;
    if (isConnected && accountAddress) account = await algodClient.accountInformation(accountAddress).do();
    const walletProperty = assetBalance(account, assetId);
    const walletUsdc = assetBalance(account, USDC_ASA_ID);

    if (!FRE_MARKET_APP_ID) {
      if (requestId !== refreshRequestId.current) return;
      setMarket((current) => ({ ...current, assetId, listed: false, bidMicro: 0n, askMicro: 0n, walletProperty: walletProperty.amount, walletUsdc: walletUsdc.amount, walletPropertyOpted: walletProperty.optedIn, walletUsdcOpted: walletUsdc.optedIn, registry }));
      return;
    }

    const appAddress = algosdk.getApplicationAddress(FRE_MARKET_APP_ID);
    const appAccount = await algodClient.accountInformation(appAddress).do();
    const marketProperty = assetBalance(appAccount, assetId);
    const marketUsdc = assetBalance(appAccount, USDC_ASA_ID);
    let quote = { bidMicro: 0n, askMicro: 0n };
    try {
      const box = await algodClient.getApplicationBoxByName(FRE_MARKET_APP_ID, algosdk.encodeUint64(assetId)).do();
      quote = quoteFromBytes(box.value) || quote;
    } catch { /* unlisted is a valid state */ }
    if (requestId !== refreshRequestId.current) return;
    setMarket({
      assetId,
      listed: quote.askMicro > 0n,
      bidMicro: quote.bidMicro,
      askMicro: quote.askMicro,
      walletProperty: walletProperty.amount,
      walletUsdc: walletUsdc.amount,
      walletPropertyOpted: walletProperty.optedIn,
      walletUsdcOpted: walletUsdc.optedIn,
      marketProperty: marketProperty.amount,
      marketUsdc: marketUsdc.amount,
      registry,
    });
  };

  useEffect(() => { refreshState().catch((error) => toast({ variant: 'destructive', title: 'Market state unavailable', description: error.message })); }, [assetId, isConnected, accountAddress]); // eslint-disable-line react-hooks/exhaustive-deps

  const optIntoAsset = async (targetAssetId, label) => {
    if (!accountAddress || !targetAssetId) return;
    setSubmitting(true);
    try {
      const params = await algodClient.getTransactionParams().do();
      const transaction = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({ from: accountAddress, to: accountAddress, assetIndex: targetAssetId, amount: 0, suggestedParams: params });
      const signed = await peraWallet.signTransaction([[{ txn: transaction, signers: [accountAddress] }]], accountAddress);
      const { txId } = await algodClient.sendRawTransaction(signed).do();
      await algosdk.waitForConfirmation(algodClient, txId, 6);
      toast({ title: 'Asset ready', description: `${label} opt-in confirmed on Algorand.` });
      await refreshState();
    } catch (error) { toast({ variant: 'destructive', title: 'Asset opt-in failed', description: error.message }); }
    finally { setSubmitting(false); }
  };

  const optIntoKycRegistry = async () => {
    if (!accountAddress || !KYC_REGISTRY_APP_ID) return;
    setSubmitting(true);
    try {
      const params = await algodClient.getTransactionParams().do();
      const transaction = algosdk.makeApplicationOptInTxnFromObject({
        from: accountAddress,
        appIndex: KYC_REGISTRY_APP_ID,
        suggestedParams: params,
      });
      const signed = await peraWallet.signTransaction(
        [[{ txn: transaction, signers: [accountAddress] }]],
        accountAddress,
      );
      const { txId } = await algodClient.sendRawTransaction(signed).do();
      await algosdk.waitForConfirmation(algodClient, txId, 6);
      toast({
        title: 'KYC registry ready',
        description: 'Wallet opt-in confirmed. fre.market can now activate this wallet after identity verification.',
      });
      await refreshState();
    } catch (error) {
      toast({ variant: 'destructive', title: 'KYC registry opt-in failed', description: error.message });
    } finally {
      setSubmitting(false);
    }
  };

  const executeTrade = async () => {
    if (!FRE_MARKET_APP_ID || !property || !amountBase || !settlementMicro || !accountAddress) return;
    if (amountBase > BigInt(Number.MAX_SAFE_INTEGER) || settlementMicro > BigInt(Number.MAX_SAFE_INTEGER)) {
      toast({ variant: 'destructive', title: 'Trade amount is too large' });
      return;
    }
    setSubmitting(true);
    try {
      const params = await algodClient.getTransactionParams().do();
      const group = buildFractionalTradeGroup({
        sender: accountAddress,
        appId: FRE_MARKET_APP_ID,
        kycAppId: KYC_REGISTRY_APP_ID,
        propertyAssetId: assetId,
        currentPropertyAssetIds: properties.map((item) => item.assetId),
        usdcAssetId: USDC_ASA_ID,
        side,
        amountBaseUnits: amountBase,
        settlementMicroUsdc: settlementMicro,
        suggestedParams: params,
      });
      const signed = await peraWallet.signTransaction([group.map((txn) => ({ txn, signers: [accountAddress] }))], accountAddress);
      const { txId } = await algodClient.sendRawTransaction(signed).do();
      await algosdk.waitForConfirmation(algodClient, txId, 8);
      toast({ title: 'Trade settled', description: `Atomic ${side} confirmed on Algorand.` });
      await refreshState();
    } catch (error) {
      toast({ variant: 'destructive', title: 'Trade failed', description: error.message });
    } finally { setSubmitting(false); }
  };

  const { registryReady, inventoryReady, walletReady, canTrade } = evaluateTradeReadiness({
    selectedAssetId: assetId,
    market,
    side,
    amountBase,
    settlementMicro,
    marketAppId: FRE_MARKET_APP_ID,
    isConnected,
    kycVerified,
    submitting,
  });

  if (loading) return <div className="flex min-h-[360px] items-center justify-center"><Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading current market</div>;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
      <PageTitle title="Trade fractional property" description="Atomic USDC settlement for current six-decimal property ASAs." />

      {!FRE_MARKET_APP_ID && <Card className="border-amber-400/30 bg-amber-400/5"><CardContent className="flex gap-3 pt-6"><AlertTriangle className="h-5 w-5 shrink-0 text-amber-300" /><div><p className="font-medium">Current-ASA market contract is awaiting deployment</p><p className="mt-1 text-sm text-muted-foreground">Trading remains disabled until the new contract is deployed, registered with current ASAs, and funded. The legacy DODO exchange is intentionally not used.</p></div></CardContent></Card>}

      <div className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <Card>
          <CardHeader><CardTitle>Select a current DAO asset</CardTitle></CardHeader>
          <CardContent className="space-y-5">
            <label htmlFor="current-property-asset" className="text-sm font-medium">Current property asset</label>
            <select id="current-property-asset" value={assetId} onChange={(event) => setAssetId(Number(event.target.value))} className="h-11 w-full rounded-md border border-input bg-background px-3 text-sm">
              {properties.map((item) => <option key={item.assetId} value={item.assetId}>{item.address} / {getMarketplaceOrganizationLabel(item)} / ASA {item.assetId}</option>)}
            </select>
            {property && <div className="rounded-lg border border-border/70 p-4"><p className="font-semibold">{property.address}</p><p className="mt-1 text-sm text-emerald-300">{getMarketplaceOrganizationLabel(property)}</p>{property.organizationLegalName && property.organizationLegalName !== getMarketplaceOrganizationLabel(property) && <p className="mt-1 text-xs text-muted-foreground">{property.organizationLegalName}</p>}<p className="mt-2 text-sm text-muted-foreground">{getEntityContractLabel(property)} / {property.assetUnit} / current ASA {property.assetId} / {property.assetDecimals} decimals</p></div>}
            <div className="grid grid-cols-2 gap-2">
              {['buy', 'sell'].map((value) => <Button key={value} variant={side === value ? 'default' : 'outline'} onClick={() => setSide(value)} className="capitalize">{value}</Button>)}
            </div>
            <div><label className="mb-2 block text-sm text-muted-foreground">Property tokens</label><Input inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></div>
            <div className="rounded-lg bg-secondary/30 p-4 text-sm"><div className="flex justify-between"><span className="text-muted-foreground">On-chain {side === 'buy' ? 'ask' : 'bid'}</span><span>{activeQuote ? `$${(Number(activeQuote) / 1e6).toFixed(2)}` : side === 'sell' ? 'Buyback not enabled' : 'Not listed'}</span></div><div className="mt-2 flex justify-between"><span className="text-muted-foreground">Settlement</span><span>{settlementMicro ? `${(Number(settlementMicro) / 1e6).toFixed(2)} USDC` : 'Not available'}</span></div></div>
            {!isConnected ? <Button onClick={handleConnect} className="w-full"><Wallet className="mr-2 h-4 w-4" /> Connect wallet</Button> : !marketMatchesAsset ? <Button disabled className="w-full">Loading current market</Button> : market.registry && !market.registry.optedIn ? <Button onClick={optIntoKycRegistry} disabled={submitting} className="w-full">Opt into KYC registry</Button> : !market.walletPropertyOpted && side === 'buy' ? <Button onClick={() => optIntoAsset(assetId, 'Current property ASA')} disabled={submitting} className="w-full">Opt into current property ASA</Button> : !market.walletUsdcOpted ? <Button onClick={() => optIntoAsset(USDC_ASA_ID, 'USDC')} disabled={submitting} className="w-full">Opt into USDC</Button> : <Button onClick={executeTrade} disabled={!canTrade} className="w-full"><ArrowRightLeft className="mr-2 h-4 w-4" />{submitting ? 'Submitting...' : `${side === 'buy' ? 'Buy' : 'Sell'} current ASA`}</Button>}
          </CardContent>
        </Card>

        <Card><CardHeader><CardTitle>Settlement readiness</CardTitle></CardHeader><CardContent className="space-y-3 text-sm">
          {[['Current ASA listed', marketMatchesAsset && market.listed], ['Identity verification complete', kycVerified], ['KYC registry opted in', marketMatchesAsset && Boolean(market.registry?.optedIn)], ['KYC registry active', registryReady], ['Wallet connected', isConnected], ['Wallet asset opt-ins ready', walletReady], ['Trade inventory available', inventoryReady]].map(([label, ready]) => <div key={label} className="flex items-center justify-between"><span className="text-muted-foreground">{label}</span>{ready ? <CheckCircle2 className="h-4 w-4 text-emerald-400" /> : <span className="text-xs text-amber-300">Pending</span>}</div>)}
          <div className="border-t border-border/60 pt-3 text-xs text-muted-foreground">Wallet: {displayUnits(market.walletProperty, property?.assetDecimals || 6).toLocaleString()} property tokens / {displayUnits(market.walletUsdc, 6).toLocaleString()} USDC</div>
        </CardContent></Card>
      </div>
    </motion.div>
  );
};

export default FractionalTrade;
