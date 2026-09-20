import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDueDiligence, internalDiligenceUrl } from '../src/lib/dueDiligence.js';

test('property-vault URLs remain internal to fre.market', () => {
  assert.equal(internalDiligenceUrl('https://properties.earlco.in/properties/one', 101), '/diligence/101');
  assert.equal(internalDiligenceUrl('https://example.com/evidence', 101), 'https://example.com/evidence');
});

test('diligence derives a cap rate only from supplied financial inputs', () => {
  const result = buildDueDiligence({ monthly_rent: 2000, annual_expenses: 6000, property_value: 300000, coc: 8.4 });
  assert.equal(result.financials.find(([label]) => label === 'Annual rent')[1], 24000);
  assert.equal(result.financials.find(([label]) => label === 'Net operating income')[1], 18000);
  assert.equal(result.returnMetrics.find(([label]) => label === 'Cap rate')[1], 6);
  assert.equal(result.returnMetrics.find(([label]) => label === 'Cash on cash')[1], 8.4);
  assert.deepEqual(result.completeness, {
    populatedFinancials: 5,
    hasFinancialSnapshot: true,
    hasOperatingSnapshot: true,
    hasValuationBasis: true,
  });
});

test('diligence leaves a missing financial record visibly incomplete', () => {
  const diligence = buildDueDiligence({});
  assert.deepEqual(diligence.completeness, {
    populatedFinancials: 0,
    hasFinancialSnapshot: false,
    hasOperatingSnapshot: false,
    hasValuationBasis: false,
  });
  assert.equal(diligence.financials.every(([, value]) => value === null), true);
});
