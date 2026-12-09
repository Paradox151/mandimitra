import { CROPS } from '../analytics/cropConfig.js';
import { holdEconomics } from '../analytics/economics.js';
import type { AdviceOutput, AdviceRequestInputs, AnalyticsSignals } from '../analytics/types.js';
import type { VoiceIntentOutput } from './schemas.js';

/**
 * Result of running consistency checks against AI output.
 */
export interface SanityCheckResult {
  valid: boolean;
  reasons: string[];
}

function checkVerdictConsistency(advice: AdviceOutput, reasons: string[]): void {
  if (advice.verdict === 'HOLD' && advice.hold_days === 0) {
    reasons.push('HOLD verdict cannot have hold_days === 0');
  }
  if (advice.verdict === 'SELL_NOW' && advice.hold_days > 0) {
    reasons.push('SELL_NOW verdict cannot have hold_days > 0');
  }
  if (advice.verdict === 'SELL_NOW' && advice.sell_fraction_now < 0.99) {
    reasons.push('SELL_NOW must sell full quantity now (sell_fraction_now = 1)');
  }
  if (advice.verdict === 'HOLD' && advice.sell_fraction_now > 0.01) {
    reasons.push('HOLD must have sell_fraction_now = 0');
  }
  if (
    advice.verdict === 'SELL_PARTIALLY' &&
    (advice.sell_fraction_now <= 0 || advice.sell_fraction_now >= 1)
  ) {
    reasons.push('SELL_PARTIALLY must have sell_fraction_now strictly between 0 and 1');
  }
}

function checkStorageAndWindowBounds(
  advice: AdviceOutput,
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
  reasons: string[],
): void {
  if (advice.expected_price_range_per_quintal.low > advice.expected_price_range_per_quintal.high) {
    reasons.push('expected_price_range_per_quintal.low exceeds high');
  }
  if (advice.best_selling_window.start_in_days > advice.best_selling_window.end_in_days) {
    reasons.push('best_selling_window.start_in_days exceeds end_in_days');
  }
  if (inputs.storage === 'NONE' && advice.verdict !== 'SELL_NOW') {
    reasons.push('Cannot hold when storage capability is NONE');
  }
  if (advice.hold_days > signals.storageMaxDays) {
    reasons.push('hold_days exceeds farmer storageMaxDays');
  }
}

function checkBoundsAndEconomics(
  advice: AdviceOutput,
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
  reasons: string[],
): void {
  checkStorageAndWindowBounds(advice, signals, inputs, reasons);
  const cropConfig = CROPS[inputs.crop];
  const saleValue = signals.currentPricePerQuintal * inputs.quantityQuintals;
  if (advice.verdict === 'HOLD') {
    const holdEval = holdEconomics({
      currentPrice: signals.currentPricePerQuintal,
      forecast: signals.forecast,
      holdDays: advice.hold_days,
      quantity: inputs.quantityQuintals,
      storageCostPerQuintalPerDay: cropConfig.storageCostPerQuintalPerDay,
      spoilageRatePercentPerDay: cropConfig.spoilageRatePercentPerDay,
    });
    if (holdEval.netGainInr < -0.05 * saleValue) {
      reasons.push('HOLD recommended despite engine net gain below -5% of sale value');
    }
  }
  if (
    cropConfig.perishable &&
    signals.weatherRisk.score > 70 &&
    advice.verdict === 'HOLD' &&
    advice.hold_days > 2
  ) {
    reasons.push('Long HOLD recommended for perishable crop despite severe spoilage risk');
  }
}

function checkCalculatedFiguresIntegrity(
  advice: AdviceOutput,
  signals: AnalyticsSignals,
  reasons: string[],
): void {
  if (signals.forecast.length > 0) {
    const minLow = Math.min(...signals.forecast.map((f) => f.lowPrice));
    const maxHigh = Math.max(...signals.forecast.map((f) => f.highPrice));
    if (
      advice.expected_price_range_per_quintal.low < minLow * 0.8 ||
      advice.expected_price_range_per_quintal.high > maxHigh * 1.25
    ) {
      reasons.push('expected_price_range_per_quintal deviates from engine forecast bounds');
    }
  }

  if (advice.verdict === 'SELL_NOW' && Math.abs(advice.expected_net_gain_inr) > 100) {
    reasons.push('SELL_NOW should not claim large non-zero holding net gain');
  } else if (advice.verdict !== 'SELL_NOW') {
    const engineRef = Math.max(0, signals.bestUnconstrainedHold.netGainInr);
    const upperAllowed = Math.max(500, engineRef * 1.25);
    if (advice.expected_net_gain_inr > upperAllowed) {
      reasons.push('expected_net_gain_inr exceeds engine calculated holding gain');
    }
  }
}

/**
 * Validates AI advice for internal consistency and adherence to analytics engine numbers (Section 6D).
 */
export function sanityCheck(
  advice: AdviceOutput,
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
): SanityCheckResult {
  const reasons: string[] = [];
  checkVerdictConsistency(advice, reasons);
  checkBoundsAndEconomics(advice, signals, inputs, reasons);
  checkCalculatedFiguresIntegrity(advice, signals, reasons);
  return { valid: reasons.length === 0, reasons };
}

/**
 * Reconciles AI voice intent so missing required fields never return understood: true.
 */
export function normalizeIntentConsistency(intent: VoiceIntentOutput): VoiceIntentOutput {
  const hasCoreFields =
    intent.crop !== null && intent.mandi !== null && intent.quantity_quintals !== null;
  if (!hasCoreFields || !intent.understood) {
    const defaultQuestion =
      intent.language === 'hi'
        ? 'कृपया फसल, मंडी और मात्रा (क्विंटल में) बताएं।'
        : 'Please share the crop, mandi name, and quantity in quintals.';
    return {
      ...intent,
      understood: false,
      clarification_question: intent.clarification_question ?? defaultQuestion,
    };
  }
  return {
    ...intent,
    understood: true,
    clarification_question: null,
  };
}
