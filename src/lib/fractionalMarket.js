import algosdk from 'algosdk';

const DECIMAL_INPUT = /^\d+(?:\.\d+)?$/;

const asSafePositiveInteger = (value, label) => {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) throw new Error(`${label} must be a positive safe integer`);
  return number;
};

/** Build the exact two-transaction group accepted by fractional_market.py. */
export const buildFractionalTradeGroup = ({
  sender,
  appId,
  kycAppId,
  propertyAssetId,
  currentPropertyAssetIds,
  usdcAssetId,
  side,
  amountBaseUnits,
  settlementMicroUsdc,
  suggestedParams,
}) => {
  if (!algosdk.isValidAddress(sender)) throw new Error('A valid wallet address is required');
  if (!['buy', 'sell'].includes(side)) throw new Error('Trade side must be buy or sell');
  const marketAppId = asSafePositiveInteger(appId, 'Market app ID');
  const registryAppId = asSafePositiveInteger(kycAppId, 'KYC app ID');
  const propertyId = asSafePositiveInteger(propertyAssetId, 'Property ASA ID');
  if (!Array.isArray(currentPropertyAssetIds) || !currentPropertyAssetIds.some((assetId) => Number(assetId) === propertyId)) {
    throw new Error('Property ASA is not in the current-asset allowlist');
  }
  const usdcId = asSafePositiveInteger(usdcAssetId, 'USDC ASA ID');
  if (propertyId === usdcId) throw new Error('Property ASA and USDC ASA must be different');
  const amount = asSafePositiveInteger(amountBaseUnits, 'Property amount');
  const settlement = asSafePositiveInteger(settlementMicroUsdc, 'USDC settlement');
  if (!suggestedParams) throw new Error('Suggested transaction parameters are required');

  const appAddress = algosdk.getApplicationAddress(marketAppId);
  const appCall = algosdk.makeApplicationCallTxnFromObject({
    from: sender,
    appIndex: marketAppId,
    appArgs: [new TextEncoder().encode(side), algosdk.encodeUint64(amount)],
    foreignApps: [registryAppId],
    foreignAssets: [propertyId, usdcId],
    boxes: [{ appIndex: 0, name: algosdk.encodeUint64(propertyId) }],
    suggestedParams: { ...suggestedParams, fee: 2000, flatFee: true },
  });
  const transfer = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    from: sender,
    to: appAddress,
    assetIndex: side === 'buy' ? usdcId : propertyId,
    amount: side === 'buy' ? settlement : amount,
    suggestedParams: { ...suggestedParams, fee: 1000, flatFee: true },
  });

  return algosdk.assignGroupID([appCall, transfer]);
};

export const parseTokenAmount = (value, decimals) => {
  const text = String(value ?? '').trim();
  if (!DECIMAL_INPUT.test(text) || !Number.isInteger(decimals) || decimals < 0) return null;
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > decimals) return null;
  const baseUnits = BigInt(whole) * (10n ** BigInt(decimals))
    + BigInt((fraction + '0'.repeat(decimals)).slice(0, decimals) || '0');
  return baseUnits > 0n ? baseUnits : null;
};

export const priceToMicroUsdc = (price) => {
  const number = Number(price);
  if (!Number.isFinite(number) || number <= 0) return null;
  return BigInt(Math.round(number * 1_000_000));
};

export const calculateSettlementMicro = (amountBaseUnits, decimals, priceMicro) => {
  const amount = BigInt(amountBaseUnits);
  const price = BigInt(priceMicro);
  if (amount <= 0n || price <= 0n || !Number.isInteger(decimals) || decimals < 0) return null;
  const result = (amount * price) / (10n ** BigInt(decimals));
  return result > 0n ? result : null;
};

export const evaluateTradeReadiness = ({
  selectedAssetId,
  market,
  side,
  amountBase,
  settlementMicro,
  marketAppId,
  isConnected,
  kycVerified,
  submitting,
}) => {
  const marketMatchesAsset = Number(market?.assetId) === Number(selectedAssetId);
  const registryReady = marketMatchesAsset && Boolean(market?.registry?.active);
  const inventoryReady = marketMatchesAsset && (side === 'buy'
    ? Boolean(amountBase && amountBase <= market.marketProperty)
    : Boolean(settlementMicro && settlementMicro <= market.marketUsdc && amountBase && amountBase <= market.walletProperty));
  const walletReady = marketMatchesAsset && (side === 'buy'
    ? Boolean(settlementMicro && settlementMicro <= market.walletUsdc && market.walletPropertyOpted && market.walletUsdcOpted)
    : Boolean(amountBase && amountBase <= market.walletProperty && market.walletUsdcOpted));
  const canTrade = Boolean(
    marketAppId
    && marketMatchesAsset
    && market?.listed
    && isConnected
    && kycVerified
    && registryReady
    && inventoryReady
    && walletReady
    && !submitting,
  );

  return { marketMatchesAsset, registryReady, inventoryReady, walletReady, canTrade };
};

export const uint64FromBytes = (value) => {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value || []);
  if (bytes.byteLength !== 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getBigUint64(0, false);
};

export const assetIdFromBoxName = (value) => {
  const decoded = uint64FromBytes(value);
  if (decoded === null || decoded <= 0n || decoded > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return Number(decoded);
};

export const planListingReconciliation = (targetAssetIds = [], boxNames = []) => {
  const target = new Set(targetAssetIds.filter(
    (assetId) => Number.isSafeInteger(assetId) && assetId > 0,
  ));
  const listed = new Set();
  let invalidBoxNames = 0;

  for (const boxName of boxNames) {
    const assetId = assetIdFromBoxName(boxName);
    if (assetId) listed.add(assetId);
    else invalidBoxNames += 1;
  }

  const sorted = (values) => [...values].sort((left, right) => left - right);
  return {
    target: sorted(target),
    listed: sorted(listed),
    missing: sorted([...target].filter((assetId) => !listed.has(assetId))),
    stale: sorted([...listed].filter((assetId) => !target.has(assetId))),
    invalidBoxNames,
  };
};

export const quoteFromBytes = (value) => {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value || []);
  if (bytes.byteLength !== 16) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { bidMicro: view.getBigUint64(0, false), askMicro: view.getBigUint64(8, false) };
};

const accountAssetAmount = (account, assetId) => BigInt(
  (account?.assets || []).find((holding) => Number(holding?.['asset-id']) === Number(assetId))?.amount || 0,
);

const isMissingBoxError = (error) => (
  Number(error?.status || error?.response?.status) === 404
  || /(?:404|box.*not found|no box)/i.test(String(error?.message || ''))
);

/**
 * Attach executable fre.market quotes and inventory to catalog properties.
 * Synced upstream prices remain reference metadata and never become executable
 * prices merely because a listing came from Lofty.
 */
export const enrichPropertiesWithOnChainMarket = async ({ properties = [], appId, algodClient }) => {
  const marketAppId = Number(appId);
  if (!Number.isSafeInteger(marketAppId) || marketAppId <= 0) {
    return properties.map((property) => ({ ...property, marketQuote: null }));
  }
  if (!algodClient) throw new Error('Algod client is required to load fre.market quotes');

  const appAddress = algosdk.getApplicationAddress(marketAppId);
  const marketAccount = await algodClient.accountInformation(appAddress).do();
  return Promise.all(properties.map(async (property) => {
    const assetId = asSafePositiveInteger(property.assetId, 'Catalog property ASA ID');
    let quote = null;
    try {
      const box = await algodClient.getApplicationBoxByName(marketAppId, algosdk.encodeUint64(assetId)).do();
      quote = quoteFromBytes(box.value);
      if (!quote) throw new Error(`fre.market quote box for ASA ${assetId} is malformed`);
    } catch (error) {
      if (!isMissingBoxError(error)) throw error;
    }
    return {
      ...property,
      marketQuote: quote ? {
        ...quote,
        listed: quote.askMicro > 0n,
        inventoryBaseUnits: accountAssetAmount(marketAccount, assetId),
      } : null,
    };
  }));
};
