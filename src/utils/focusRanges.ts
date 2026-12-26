export interface FocusRange {
  extremeLow: number;
  moderateLow: number;
  baseline: number;
  moderateHigh: number;
  extremeHigh: number;
}

/** How far the outer handles sit from today's value, in points: [moderate, extreme]. Judgment calls. */
const SPREADS: Record<string, [near: number, far: number]> = {
  interestRate: [1, 2],
  rentIncreaseRate: [1, 2],
  stockMarketReturn: [2, 4],
  propertyGrowthRate: [1, 2],
  maintenanceRate: [0.5, 1],
  dividendYield: [1, 2],
};

/** Five values in ascending order around the current one, which is always the middle. */
export function calculateFocusRange(metricKey: string, baselineValue: number): FocusRange {
  const b = baselineValue;
  const spread = SPREADS[metricKey];
  if (spread) {
    const [near, far] = spread;
    // Small values step down in proportion, so the low handles don't go below zero
    const down = (points: number, share: number) => (b > 0 ? b - Math.min(points, b * share) : b - points);
    return { extremeLow: down(far, 0.5), moderateLow: down(near, 0.25), baseline: b, moderateHigh: b + near, extremeHigh: b + far };
  }
  if (metricKey === 'monthlyRent') {
    return { extremeLow: b * 0.67, moderateLow: b * 0.83, baseline: b, moderateHigh: b * 1.17, extremeHigh: b * 1.33 };
  }
  const max = metricKey === 'investedShare' ? 100 : Infinity;
  return { extremeLow: b * 0.5, moderateLow: b * 0.75, baseline: b, moderateHigh: Math.min(max, b * 1.25), extremeHigh: Math.min(max, b * 1.5) };
}

export function getMetricLabel(metricKey: string): string {
  const labels: Record<string, string> = {
    interestRate: 'Mortgage rate',
    rentIncreaseRate: 'Rent growth',
    stockMarketReturn: 'Share returns',
    propertyGrowthRate: 'Property growth',
    maintenanceRate: 'Maintenance',
    dividendYield: 'Dividend yield',
    monthlyRent: 'Starting rent',
    investedShare: 'Saving invested',
  };
  return labels[metricKey] || metricKey;
}

export function getMetricUnit(metricKey: string): string {
  if (metricKey === 'monthlyRent') {
    return '$';
  }
  return '%';
}

export function formatCompactValue(value: number, unit: string): string {
  if (unit === '$') {
    if (value >= 1000000) {
      return `$${(value / 1000000).toFixed(1)}m`;
    }
    if (value >= 1000) {
      return `$${(value / 1000).toFixed(1)}k`;
    }
    return `$${Math.round(value)}`;
  }
  return `${Number(value.toFixed(2))}${unit}`;
}
