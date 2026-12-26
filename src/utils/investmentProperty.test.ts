import { describe, expect, it } from 'vitest';
import { applyLoss, breakEvenGrowth, capitalGainTax, indexedCostBase, monthsUntilReform, runInvestmentProperty, stampDutyFor, type IpInputs } from './investmentProperty';
import { investorStampDuty } from './stampDuty';
import { DEFAULT_IP } from '../defaults';

const base: IpInputs = { ...DEFAULT_IP, monthsToReform: 8 };
const last = (input: IpInputs) => runInvestmentProperty(input).years.at(-1)!;

describe('capital gains under the 2027 reform', () => {
  it("matches the Budget explainer's cameo: $500k at 1 Jul 2027, sold for $560k two years later", () => {
    // Indexed cost base 500,000 × 1.025² = 525,312.50, so the real gain is $34,687.50; at 47% that's $16,303
    const real = 560000 - 500000 * 1.025 ** 2;
    expect(real).toBeCloseTo(34687.5, 1);
    expect(capitalGainTax(300000, 0, real, 1)).toBeCloseTo(16303, 0);
  });

  it('charges at least 30% on a real gain, before the low income offset and Medicare', () => {
    // $10k gain, no other income: 30% = $3,000, less the $700 offset, plus $200 Medicare
    expect(capitalGainTax(0, 0, 10000, 1)).toBeCloseTo(2500, 6);
    // $20k gain on $20k salary: $6,000 + $400 Medicare; the offset had cleared $252 of tax on
    // the salary and now covers $700 - 0.05 × $2,500 = $575
    expect(capitalGainTax(20000, 0, 20000, 1)).toBeCloseTo(6000 + 400 - (575 - 252), 6);
  });

  it('adds no top-up when the brackets already take 30%', () => {
    expect(capitalGainTax(100000, 0, 20000, 1)).toBeCloseTo(0.32 * 20000, 6);
  });

  it('uses carried-forward losses on the earlier gain first, before its discount', () => {
    // $30k gain to July 2027 (halved: $15k), $50k after it
    expect(applyLoss(15000, 50000, 10000)).toEqual([10000, 50000]);
    expect(applyLoss(15000, 50000, 40000)).toEqual([0, 40000]);
    expect(applyLoss(15000, 50000, 100000)).toEqual([0, 0]);
  });

  it('takes depreciation off the cost before indexing, and leaves holding costs unindexed', () => {
    // $500k spent, $100k claimed, $20k of holding costs, prices up 50%: 400 × 1.5 + 20
    expect(indexedCostBase(500000, 100000, 20000, 1.5)).toBe(620000);
  });

  it('leaves the discounted part at marginal rates', () => {
    // $10k discounted gain on top of $0 income stays under the tax-free threshold (Medicare only)
    expect(capitalGainTax(0, 10000, 0, 1)).toBeCloseTo(200, 6);
  });

  it('counts months to 1 July 2027', () => {
    expect(monthsUntilReform(new Date(2026, 10, 7))).toBe(8);
    expect(monthsUntilReform(new Date(2027, 6, 1))).toBeLessThanOrEqual(0);
  });

  it('uses the 50% discount for a sale before the reform starts', () => {
    const y = runInvestmentProperty({ ...base, years: 1, monthsToReform: 24 }).years[0];
    expect(y.cgtMethod).toBe('discount');
  });
});

describe('investor stamp duty', () => {
  it("matches QRO's worked example: $850k investment property, $31,275", () => {
    expect(investorStampDuty('QLD', 850000)).toBe(31275);
  });

  it('uses the ACT non-owner-occupier table', () => {
    expect(investorStampDuty('ACT', 600000)).toBe(Math.round(11400 + 0.0432 * 100000));
  });

  it('uses VIC general rates with no residence concession', () => {
    expect(investorStampDuty('VIC', 500000)).toBe(Math.round(2870 + 0.06 * 370000));
  });

  it('charges a house-and-land build on the land only', () => {
    const land = stampDutyFor({ kind: 'new', state: 'QLD', price: 1000000, landShare: 55 });
    expect(land).toBe(investorStampDuty('QLD', 550000));
    expect(stampDutyFor({ kind: 'established', state: 'QLD', price: 1000000, landShare: 55 })).toBeGreaterThan(land);
  });
});

describe('negative gearing', () => {
  // A geared, low-yield property that loses money for years
  const geared: IpInputs = { ...base, lvr: 80, grossYield: 3.5, interestRate: 6.5 };

  it('quarantines losses on an established home from July 2027 and carries them forward', () => {
    const run = runInvestmentProperty({ ...geared, kind: 'established' });
    expect(run.years[2].carriedLoss).toBeGreaterThan(0);
    // Before the reform the loss still reduced salary tax
    expect(runInvestmentProperty({ ...geared, kind: 'established', rules: 'old' }).years.every((y) => y.carriedLoss === 0)).toBe(true);
  });

  it('never quarantines a new build', () => {
    expect(runInvestmentProperty({ ...geared, kind: 'new' }).years.every((y) => y.carriedLoss === 0)).toBe(true);
  });

  it('leaves an established home worse off under the reform than under the old rules, all else equal', () => {
    const established = { ...geared, kind: 'established' as const };
    // Shares lose the discount too, so compare the property's yearly tax: no refund on the loss
    const reform = runInvestmentProperty(established).years;
    const old = runInvestmentProperty({ ...established, rules: 'old' }).years;
    expect(reform[3].taxDifference).toBeGreaterThan(old[3].taxDifference);
  });
});

describe('metamorphic relations', () => {
  it('faster property growth helps only the property investor', () => {
    // The NT has no land tax, which would otherwise rise with prices
    const established = { ...base, kind: 'established' as const, state: 'NT' as const };
    const slow = last({ ...established, growth: 3 });
    const fast = last({ ...established, growth: 5 });
    expect(fast.propertyNet).toBeGreaterThan(slow.propertyNet);
    // The shares investor's only link to the property is matching its cash shortfalls, and
    // rent follows rent growth, not prices, once let
    expect(fast.sharesNet).toBeCloseTo(slow.sharesNet, 6);
  });

  it('charges land tax once the land outgrows the threshold, and the shares investor matches it', () => {
    // QLD: a $425k lot pays nothing until it passes $600k; faster growth gets there sooner
    const slow = runInvestmentProperty({ ...base, growth: 2 }).years;
    const fast = runInvestmentProperty({ ...base, growth: 6 }).years;
    expect(fast.at(-1)!.sharesNet).toBeGreaterThan(slow.at(-1)!.sharesNet);
    expect(fast.at(-1)!.cashFlow).toBeLessThan(runInvestmentProperty({ ...base, growth: 6, state: 'NT' }).years.at(-1)!.cashFlow);
  });

  it('higher share returns help both, but the shares-only investor more', () => {
    const low = last({ ...base, etfReturn: 6 });
    const high = last({ ...base, etfReturn: 9 });
    expect(high.sharesNet - low.sharesNet).toBeGreaterThan(high.propertyNet - low.propertyNet);
  });

  it('with no leverage, no costs, no tax effects and identical returns, both finish nearly level', () => {
    const neutral: IpInputs = {
      ...base, kind: 'established', lvr: 0, landShare: 100, maintenance: 0, insurance: 0, councilRates: 0, strata: 0,
      management: 0, vacancy: 0, purchaseCosts: 0, sellingCosts: 0, capitalWorksBase: 0, plant: 0, state: 'NT',
      growth: 3, grossYield: 4, rentGrowth: 3, etfReturn: 7.12, etfFee: 0, etfYield: 4, franking: 0, rules: 'old',
    };
    const y = last(neutral);
    // Stamp duty is the only friction left; the property side carries it as part of its cost
    expect(Math.abs(y.propertyNet - y.sharesNet) / y.sharesNet).toBeLessThan(0.05);
  });

  it('finds a break-even growth rate where the two finish level', () => {
    const g = breakEvenGrowth(base);
    expect(g).not.toBeNull();
    const y = last({ ...base, growth: g! });
    expect(Math.abs(y.propertyNet - y.sharesNet)).toBeLessThan(100);
  });
});

describe('land tax', async () => {
  const { landTaxToday, landTax } = await import('./landTax');

  it("matches the state revenue offices' schedules", () => {
    expect(landTaxToday('QLD', 600000)).toBe(0);
    expect(landTaxToday('QLD', 700000)).toBeCloseTo(1500, 6);
    expect(landTaxToday('NSW', 1200000)).toBeCloseTo(2100, 6);
    // RevenueSA's worked example: $1,470,000 of land pays $2,670
    expect(landTaxToday('SA', 1470000)).toBeCloseTo(2670, 6);
    // VIC bands run "from $X to under $Y"
    expect(landTaxToday('VIC', 100000)).toBe(975);
    expect(landTaxToday('VIC', 500000)).toBeCloseTo(1950, 6);
    // ACT: the fixed charge from the first dollar
    expect(landTaxToday('ACT', 100000)).toBeCloseTo(1778 + 540, 6);
    expect(landTaxToday('NT', 5e6)).toBe(0);
  });

  it('keeps SA in step with land values and ACT with inflation; others stay put', () => {
    expect(landTax('SA', 1470000 * 1.5, 1.5, 1.1)).toBeCloseTo(2670 * 1.5, 6);
    expect(landTax('ACT', 100000 * 1.1, 1.3, 1.1)).toBeCloseTo((1778 + 540) * 1.1, 6);
    expect(landTax('QLD', 700000, 1.5, 1.2)).toBeCloseTo(1500, 6);
  });
});

describe('loan behaviour', () => {
  it('pays interest only for the IO period, then principal and interest over the rest of the term', () => {
    const years = runInvestmentProperty({ ...base, kind: 'established', ioYears: 5 }).years;
    expect(years[4].loanBalance).toBeCloseTo(years[0].loanBalance, 6);
    expect(years[5].loanBalance).toBeLessThan(years[4].loanBalance);
    // 25 years of P&I from year 5 clears the loan by year 30
    expect(runInvestmentProperty({ ...base, kind: 'established', ioYears: 5, years: 30 }).years.at(-1)!.loanBalance).toBeLessThan(1);
  });

  it('adds lenders mortgage insurance to the loan above 80%', () => {
    expect(runInvestmentProperty({ ...base, lvr: 80 }).lmi).toBe(0);
    const high = runInvestmentProperty({ ...base, lvr: 90 });
    expect(high.lmi).toBeGreaterThan(0);
    expect(high.loan).toBeCloseTo(base.price * 0.9 + high.lmi, 6);
    // The premium is borrowed, not paid from the deposit
    expect(high.startingCash).toBeCloseTo(base.price * 0.1 + high.stampDuty + base.purchaseCosts, 6);
  });

  it('grows a new build a point slower for its first 10 years', () => {
    const value = (kind: 'new' | 'established', year: number) =>
      runInvestmentProperty({ ...base, kind, years: 20 }).years[year - 1].propertyValue;
    expect(value('new', 10) / value('established', 10)).toBeCloseTo(Math.pow(1.03 / 1.04, 10), 3);
    expect(value('new', 20) / value('new', 10)).toBeCloseTo(value('established', 20) / value('established', 10), 6);
  });
});

describe('horizon', () => {
  it("doesn't change a year's result", () => {
    const short = runInvestmentProperty({ ...base, years: 8 }).years.at(-1)!;
    const long = runInvestmentProperty({ ...base, years: 25 }).years[7];
    expect(long).toEqual(short);
  });
});

describe('audit fixes', () => {
  it('first raises the rent 12 months after the home is let, not at the first year-end', () => {
    // Let from month 10: three months of the first rent in year 1, then nine more before the rise
    const flat = { ...base, vacancy: 0, growth: 0, rentGrowth: 10 };
    const [y1, y2] = runInvestmentProperty({ ...flat, buildMonths: 9 }).years;
    const monthly = y1.rent / 3;
    expect(y2.rent).toBeCloseTo(monthly * 9 + monthly * 1.1 * 3, 4);
    // So finishing a month sooner or later barely changes the second year's rent
    const year2 = (buildMonths: number) => runInvestmentProperty({ ...base, buildMonths }).years[1].rent;
    expect(Math.abs(year2(11) - year2(12)) / year2(12)).toBeLessThan(0.01);
  });

  it('adds fittings written off back into the gain when the property is sold', () => {
    const cgt = (plant: number) => runInvestmentProperty({ ...base, rules: 'old', years: 10, plant }).years[9].propertyCgt;
    expect(cgt(30000)).toBeGreaterThan(cgt(0));
  });

  it('does not claim capital works on the fittings as well', () => {
    // Year 1 of an old-rules new build, let from the start: deductions are 2.5% of the building less the fittings,
    // plus the fittings' own write-off, so moving $1 from building to fittings changes
    // taxable rent by its plant rate less 2.5%, never by both on the same dollar
    const taxable = (plant: number) => runInvestmentProperty({ ...base, rules: 'old', buildMonths: 0, plant }).years[0].taxableRental;
    // First-year plant write-off at 25% diminishing value, monthly: 1 − (1 − 0.25/12)^12
    const plantRate = 1 - (1 - 0.25 / 12) ** 12;
    expect(taxable(0) - taxable(20000)).toBeCloseTo(20000 * (plantRate - 0.025), 4);
  });

  it('keeps deductions claimed after 1 July 2027 out of the discounted part of the gain', () => {
    // Buying a month before the reform or on the day should give similar results; lumping all
    // capital works into the pre-reform gain made a $70k cliff here
    const lead = (monthsToReform: number) => {
      const y = last({ ...base, monthsToReform });
      return y.propertyNet - y.sharesNet;
    };
    expect(Math.abs(lead(1) - lead(0))).toBeLessThan(20000);
  });

  it('starts quarantining losses in the month after the reform, not the month of it', () => {
    const y1 = runInvestmentProperty({ ...base, kind: 'established', monthsToReform: 12 }).years[0];
    expect(y1.carriedLoss).toBe(0);
  });

  it('reports the tax on the rental alone, without the share investor\'s distributions', () => {
    const y = runInvestmentProperty({ ...base, etfYield: 0 }).years[2];
    expect(y.rentalTax).toBeCloseTo(y.taxDifference, 6);
    const withYield = runInvestmentProperty(base).years[2];
    expect(withYield.rentalTax).toBeCloseTo(y.rentalTax, 6);
  });
});
