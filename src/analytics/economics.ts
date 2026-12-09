import type { MandiId } from './cropConfig.js';
import type {
  HoldEconomicsInput,
  HoldEconomicsResult,
  MandiComparisonEntry,
  MandiPriceInput,
} from './types.js';

function cleanZero(value: number): number {
  const rounded = Math.round(value);
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Computes net rupee gain or loss of holding produce for a given number of days.
 */
export function holdEconomics(input: HoldEconomicsInput): HoldEconomicsResult {
  const holdDays = Math.max(0, Math.round(input.holdDays));
  const quantity = Math.max(0, input.quantity);
  if (holdDays === 0 || quantity === 0 || input.currentPrice <= 0) {
    return {
      holdDays,
      projectedPricePerQuintal: cleanZero(input.currentPrice),
      grossPriceGainPerQuintal: 0,
      grossGainInr: 0,
      storageCostInr: 0,
      spoilageLossInr: 0,
      netGainInr: 0,
      netGainPerQuintal: 0,
    };
  }

  const matchedForecast =
    input.forecast.find((point) => point.day === holdDays) ??
    input.forecast[input.forecast.length - 1];
  const projectedPrice = matchedForecast ? matchedForecast.predictedPrice : input.currentPrice;
  const grossPriceGainPerQuintal = projectedPrice - input.currentPrice;
  const grossGainInr = grossPriceGainPerQuintal * quantity;
  const storageCostInr = input.storageCostPerQuintalPerDay * holdDays * quantity;

  const dailyLossFraction = Math.min(0.5, Math.max(0, input.spoilageRatePercentPerDay / 100));
  const cumulativeLossFraction = Math.min(0.95, 1 - Math.pow(1 - dailyLossFraction, holdDays));
  const spoilageLossInr = projectedPrice * quantity * cumulativeLossFraction;
  const netGainInr = grossGainInr - storageCostInr - spoilageLossInr;

  return {
    holdDays,
    projectedPricePerQuintal: cleanZero(projectedPrice),
    grossPriceGainPerQuintal: cleanZero(grossPriceGainPerQuintal),
    grossGainInr: cleanZero(grossGainInr),
    storageCostInr: cleanZero(storageCostInr),
    spoilageLossInr: cleanZero(spoilageLossInr),
    netGainInr: cleanZero(netGainInr),
    netGainPerQuintal: cleanZero(netGainInr / quantity),
  };
}

/**
 * Selects the candidate hold evaluation with maximum positive net gain, or day 0 if none beats selling now.
 */
export function bestHoldDay(candidates: readonly HoldEconomicsResult[]): HoldEconomicsResult {
  const zeroHold: HoldEconomicsResult = candidates.find((c) => c.holdDays === 0) ?? {
    holdDays: 0,
    projectedPricePerQuintal: candidates[0]?.projectedPricePerQuintal ?? 0,
    grossPriceGainPerQuintal: 0,
    grossGainInr: 0,
    storageCostInr: 0,
    spoilageLossInr: 0,
    netGainInr: 0,
    netGainPerQuintal: 0,
  };

  let best = zeroHold;
  for (const candidate of candidates) {
    if (candidate.holdDays > 0 && candidate.netGainInr > best.netGainInr) {
      best = candidate;
    }
  }
  return best;
}

/**
 * Compares net prices across mandis after subtracting distance-based transport costs.
 */
export function compareMandis(
  currentPrices: readonly MandiPriceInput[],
  distancesKm: Partial<Record<MandiId, number>>,
  transportCostPerKmPerQuintal: number,
): MandiComparisonEntry[] {
  const rate = Math.max(0, transportCostPerKmPerQuintal);
  const entries = currentPrices.map((entry) => {
    const distanceKm = Math.max(0, distancesKm[entry.mandi] ?? 0);
    const transportCostPerQuintal = cleanZero(distanceKm * rate);
    const netPricePerQuintal = cleanZero(entry.pricePerQuintal - transportCostPerQuintal);
    return {
      mandi: entry.mandi,
      pricePerQuintal: cleanZero(entry.pricePerQuintal),
      distanceKm,
      transportCostPerQuintal,
      netPricePerQuintal,
      ...(entry.arrivalsQuintals !== undefined
        ? { arrivalsQuintals: cleanZero(entry.arrivalsQuintals) }
        : {}),
      ...(entry.latestDate !== undefined ? { latestDate: entry.latestDate } : {}),
    };
  });

  return entries.sort((a, b) => b.netPricePerQuintal - a.netPricePerQuintal);
}
