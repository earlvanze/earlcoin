import { countMarketplaceEntities } from './loftyDeals.js';

const finitePositive = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
};

export const propertyAsk = (property = {}) => {
  const askMicro = property?.marketQuote?.askMicro;
  if (typeof askMicro !== 'bigint' && !Number.isSafeInteger(Number(askMicro))) return 0;
  return finitePositive(Number(askMicro) / 1_000_000);
};

export const propertyMarketInventory = (property = {}) => {
  const baseUnits = property?.marketQuote?.inventoryBaseUnits;
  const decimals = Number(property?.assetDecimals);
  if ((typeof baseUnits !== 'bigint' && !Number.isSafeInteger(Number(baseUnits))) || !Number.isInteger(decimals) || decimals < 0) return 0;
  return finitePositive(Number(baseUnits) / (10 ** decimals));
};

export const buildMarketplaceOverview = (properties = []) => {
  const states = new Set();
  let availableTokens = 0;
  let availableValue = 0;
  let quotedAssets = 0;
  for (const property of properties) {
    if (property.state) states.add(String(property.state).trim().toUpperCase());
    const ask = propertyAsk(property);
    const tokens = propertyMarketInventory(property);
    if (ask) quotedAssets += 1;
    availableTokens += tokens;
    availableValue += ask * tokens;
  }
  return {
    assetCount: properties.length,
    entityCount: countMarketplaceEntities(properties),
    stateCount: states.size,
    quotedAssets,
    availableTokens,
    availableValue,
  };
};

export const buildCurrentWalletPortfolio = (properties = [], accountAssets = []) => {
  const balances = new Map(
    accountAssets
      .map((holding) => [Number(holding?.['asset-id']), Number(holding?.amount)])
      .filter(([assetId, amount]) => Number.isSafeInteger(assetId) && assetId > 0 && Number.isSafeInteger(amount) && amount > 0),
  );

  return properties.flatMap((property) => {
    const baseUnits = balances.get(Number(property.assetId));
    if (!baseUnits) return [];
    const divisor = 10 ** Number(property.assetDecimals);
    const tokens = baseUnits / divisor;
    const ask = propertyAsk(property);
    return [{ ...property, baseUnits, tokens, ask, estimatedValue: tokens * ask }];
  });
};
