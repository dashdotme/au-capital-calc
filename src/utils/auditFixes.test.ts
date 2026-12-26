// Regressions found in the December 2026 accuracy audit.
import { describe, expect, it } from 'vitest';
import { CITIES, applyCity } from '../cities';
import { PORTFOLIOS, applyPortfolio } from '../portfolios';
import { DEFAULT_INVESTMENT, DEFAULT_PROPERTY, DEFAULT_RENT } from '../defaults';
import { calculateBreakEven } from './breakeven';
import { Portfolio, dividendYieldIn, finalAdvantage, getMetricValue, runComparison, withMetric } from './calculations';
import { calculateFocusRange, getMetricLabel } from './focusRanges';
import { withPurchaseCosts } from './homeBuyerSupport';
import { describePropertyLead } from './narrative';
import { DEFAULT_STATE, decodeState, encodeState, type SharedState } from './shareState';

const METRICS = ['interestRate', 'rentIncreaseRate', 'stockMarketReturn', 'propertyGrowthRate', 'maintenanceRate', 'dividendYield', 'monthlyRent', 'investedShare'];
const portfolio = (id: string) => applyPortfolio(DEFAULT_INVESTMENT, PORTFOLIOS.find((p) => p.id === id)!);
const city = (id: string) => applyCity(DEFAULT_PROPERTY, DEFAULT_RENT, CITIES.find((c) => c.id === id)!);

describe('links without state rules', () => {
  const result = (s: SharedState) => finalAdvantage(runComparison(withPurchaseCosts(s.property), s.rent, s.investment, s.horizon));

  it('keeps a hand-entered stamp duty and no state', () => {
    const state = { ...DEFAULT_STATE, property: withPurchaseCosts({ ...DEFAULT_PROPERTY, state: undefined, stampDuty: 12345, location: undefined }) };
    const back = decodeState(encodeState(state))!;
    expect(back.property.state).toBeUndefined();
    expect(back.property.stampDuty).toBe(12345);
    expect(result(back)).toBe(result(state));
  });

  it('keeps an edited combined-capitals scenario', () => {
    const [property, rent] = city('capitals');
    const state = { ...DEFAULT_STATE, rent, property: withPurchaseCosts({ ...property, propertyPrice: 900000, location: undefined }) };
    expect(result(decodeState(encodeState(state))!)).toBe(result(state));
  });

  it('keeps a typed mortgage insurance figure through a second share', () => {
    const state = { ...DEFAULT_STATE, property: { ...DEFAULT_PROPERTY, lmiEstimated: false, lmi: 5000 } };
    const once = decodeState(encodeState(state))!;
    const twice = decodeState(encodeState(once))!;
    expect(twice.property.lmi).toBe(5000);
    expect(withPurchaseCosts(twice.property).lmi).toBe(5000);
  });
});

describe('explore handles', () => {
  it('start in ascending order around the current value, for every portfolio', () => {
    for (const { id } of PORTFOLIOS) {
      for (const key of METRICS) {
        const current = getMetricValue(DEFAULT_PROPERTY, DEFAULT_RENT, portfolio(id), key);
        const r = calculateFocusRange(key, current);
        const values = [r.extremeLow, r.moderateLow, r.baseline, r.moderateHigh, r.extremeHigh];
        expect(values, `${id} ${key}`).toEqual([...values].sort((a, b) => a - b));
        expect(r.baseline).toBe(current);
        expect(r.extremeLow).toBeGreaterThan(0);
        expect(getMetricLabel(key)).not.toBe(key);
      }
    }
  });
});

describe('cash savings', () => {
  it('are all interest at any rate: tax is due every year and nothing is a capital gain', () => {
    for (const rate of [0.0275, 0.0375, 0.0475]) {
      const account = new Portfolio(0, 0.39);
      account.contribute(100000);
      for (let m = 0; m < 120; m++) account.grow(rate, dividendYieldIn(portfolio('cash'), rate), 0, true);
      const monthly = (1 + rate) ** (1 / 12) - 1;
      expect(account.value).toBeCloseTo(100000 * (1 + monthly * 0.61) ** 120, 4);
      expect(account.liquidationValue()).toBeCloseTo(account.value, 4);
    }
  });

  it('leave other portfolios on their own yield, and respond to a chosen yield', () => {
    expect(dividendYieldIn(portfolio('global'), 0.2)).toBeCloseTo(0.015, 10);
    const [, , inv] = withMetric(DEFAULT_PROPERTY, DEFAULT_RENT, portfolio('cash'), 'dividendYield', 1);
    expect(dividendYieldIn(inv, 0.0375)).toBeCloseTo(0.01, 10);
  });
});

describe('break-even search', () => {
  it('finds a flip that later flips back (Darwin, Australian shares, 10 years)', () => {
    const [property, rent] = city('darwin');
    const inv = portfolio('australian');
    const favorsBuy = (key: string, v: number) => finalAdvantage(runComparison(...withMetric(property, rent, inv, key, v), 10)) < 0;
    const { results } = calculateBreakEven(property, rent, inv, 10);
    expect(results.find((r) => r.metricKey === 'dividendYield')!.breakEvenValue).not.toBeNull();
    for (const r of results) {
      if (r.breakEvenValue === null) continue;
      // The winner changes across the reported value, and not between it and today's value
      const away = Math.sign(r.breakEvenValue - r.currentValue);
      expect(favorsBuy(r.metricKey, r.breakEvenValue + away * 0.002), r.metricKey).toBe(!r.currentFavorsBuy);
      expect(favorsBuy(r.metricKey, (r.breakEvenValue + r.currentValue) / 2), r.metricKey).toBe(r.currentFavorsBuy);
    }
  });
});

describe('who leads, in words', () => {
  const years = (pattern: string) => [...pattern].map((c, i) => ({ year: i + 1, propertyNet: c === 'P' ? 1 : 0, sharesNet: c === 'P' ? 0 : 1 }));
  it.each([
    ['sss', 'Shares stay ahead for all 3 years.'],
    ['PPP', 'The property is ahead from the first year.'],
    ['sPP', 'Shares lead for the first year while'],
    ['ssP', 'Shares lead for the first 2 years while'],
    ['sPs', 'The property leads for a while, but shares are ahead again by year 3.'],
    ['PsP', 'The lead changes hands, and the property is ahead from year 3.'],
  ])('%s', (pattern, text) => {
    expect(describePropertyLead(years(pattern), 3)).toContain(text);
  });
});
