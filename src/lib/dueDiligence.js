const MONEY_KEYS = {
  monthlyRent: ['monthly_rent', 'monthlyRent', 'rent'],
  annualRent: ['annual_rent', 'annualRent', 'annualized_rent'],
  purchasePrice: ['purchase_price', 'purchasePrice', 'property_price'],
  propertyValue: ['property_value', 'propertyValue', 'valuation', 'estimated_value'],
  monthlyExpenses: ['monthly_expenses', 'monthlyExpenses'],
  annualExpenses: ['annual_expenses', 'annualExpenses'],
};

const numberAt = (record, keys) => {
  for (const key of keys) {
    const value = Number(record?.[key]);
    if (Number.isFinite(value) && value >= 0) return value;
  }
  return null;
};

export const internalDiligenceUrl = (value, assetId) => {
  const candidate = String(value || '').trim();
  if (!candidate) return null;
  try {
    const parsed = new URL(candidate, 'https://fre.market');
    if (parsed.hostname === 'properties.earlco.in') return `/diligence/${assetId}`;
    return parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
};

export const buildDueDiligence = (property = {}) => {
  const monthlyRent = numberAt(property, MONEY_KEYS.monthlyRent);
  const annualRent = numberAt(property, MONEY_KEYS.annualRent) ?? (monthlyRent === null ? null : monthlyRent * 12);
  const monthlyExpenses = numberAt(property, MONEY_KEYS.monthlyExpenses);
  const annualExpenses = numberAt(property, MONEY_KEYS.annualExpenses) ?? (monthlyExpenses === null ? null : monthlyExpenses * 12);
  const netOperatingIncome = annualRent !== null && annualExpenses !== null ? annualRent - annualExpenses : null;
  const purchasePrice = numberAt(property, MONEY_KEYS.purchasePrice);
  const propertyValue = numberAt(property, MONEY_KEYS.propertyValue);
  const valuationBasis = propertyValue ?? purchasePrice;
  const capRate = netOperatingIncome !== null && valuationBasis && valuationBasis > 0
    ? (netOperatingIncome / valuationBasis) * 100
    : null;

  const populatedFinancials = [monthlyRent, annualRent, monthlyExpenses, annualExpenses, netOperatingIncome, purchasePrice, propertyValue]
    .filter((value) => value !== null).length;

  return {
    completeness: {
      populatedFinancials,
      hasFinancialSnapshot: populatedFinancials > 0,
      hasOperatingSnapshot: annualRent !== null && annualExpenses !== null,
      hasValuationBasis: valuationBasis !== null,
    },
    financials: [
      ['Monthly rent', monthlyRent],
      ['Annual rent', annualRent],
      ['Monthly expenses', monthlyExpenses],
      ['Annual expenses', annualExpenses],
      ['Net operating income', netOperatingIncome],
      ['Purchase price', purchasePrice],
      ['Reported property value', propertyValue],
    ],
    returnMetrics: [
      ['Cash on cash', numberAt(property, ['coc', 'cash_on_cash', 'cashOnCash']), 'percent'],
      ['Cap rate', capRate, 'percent'],
      ['Ownership interest', numberAt(property, ['ownershipInterestPct', 'ownership_interest_pct']), 'percent'],
    ],
    sourceDate: property.financialsAsOf || property.financials_as_of || property.updatedAt || property.updated_at || null,
  };
};
