import { CROPS, MANDIS } from './cropConfig.js';
import type {
  AdviceOutput,
  AdviceRequestInputs,
  AdviceRiskItem,
  AnalyticsSignals,
  ConfidenceLevel,
  Verdict,
} from './types.js';

function buildPartialDecision(signals: AnalyticsSignals): {
  verdict: Verdict;
  holdDays: number;
  sellFractionNow: number;
  expectedNetGainInr: number;
} {
  const partialDays = Math.max(
    1,
    Math.min(signals.storageMaxDays, signals.bestUnconstrainedHold.holdDays),
  );
  const partialGain =
    signals.recommendedHold.netGainInr > 0
      ? Math.round(signals.recommendedHold.netGainInr * 0.5)
      : 0;
  return {
    verdict: 'SELL_PARTIALLY',
    holdDays: partialDays,
    sellFractionNow: 0.5,
    expectedNetGainInr: partialGain,
  };
}

function determineVerdict(
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
): { verdict: Verdict; holdDays: number; sellFractionNow: number; expectedNetGainInr: number } {
  const cropConfig = CROPS[inputs.crop];
  const currentSaleValue = signals.currentPricePerQuintal * inputs.quantityQuintals;
  const minThresholdInr = currentSaleValue * 0.03;
  const severePerishableSpoilage = cropConfig.perishable && signals.weatherRisk.score > 70;

  if (
    inputs.storage === 'NONE' ||
    severePerishableSpoilage ||
    signals.bestUnconstrainedHold.holdDays === 0 ||
    signals.bestUnconstrainedHold.netGainInr < minThresholdInr
  ) {
    return { verdict: 'SELL_NOW', holdDays: 0, sellFractionNow: 1, expectedNetGainInr: 0 };
  }

  if (
    signals.storageMaxDays >= signals.bestUnconstrainedHold.holdDays &&
    signals.recommendedHold.netGainInr >= minThresholdInr
  ) {
    return {
      verdict: 'HOLD',
      holdDays: signals.recommendedHold.holdDays,
      sellFractionNow: 0,
      expectedNetGainInr: signals.recommendedHold.netGainInr,
    };
  }

  return buildPartialDecision(signals);
}

function buildConfidence(signals: AnalyticsSignals): {
  confidence: ConfidenceLevel;
  score: number;
} {
  let score = 72;
  if (signals.dataQuality === 'LOW') {
    score -= 28;
  } else if (signals.dataQuality === 'MEDIUM') {
    score -= 12;
  }
  if (!signals.weatherAvailable) {
    score -= 15;
  }
  if (signals.trendRSquared < 0.2) {
    score -= 12;
  }
  if (signals.volatilityPercent > 15) {
    score -= 10;
  }
  const bounded = Math.min(95, Math.max(25, Math.round(score)));
  const confidence: ConfidenceLevel = bounded >= 70 ? 'HIGH' : bounded >= 50 ? 'MEDIUM' : 'LOW';
  return { confidence, score: bounded };
}

function addMarketRisks(risks: AdviceRiskItem[], signals: AnalyticsSignals, isHi: boolean): void {
  if (signals.volatilityPercent >= 10) {
    risks.push({
      type: 'PRICE_VOLATILITY',
      severity: signals.volatilityPercent >= 18 ? 'HIGH' : 'MEDIUM',
      message: isHi
        ? 'हाल के हफ्तों में मंडी भाव में तेज़ उतार-चढ़ाव रहा है।'
        : 'Weekly mandi prices have shown noticeable volatility.',
    });
  }
  if (signals.arrivalPressure.pressure === 'HIGH') {
    risks.push({
      type: 'MARKET_ARRIVALS',
      severity: 'MEDIUM',
      message: isHi
        ? 'मंडी में आवक अधिक होने से भाव पर दबाव रह सकता है।'
        : 'High mandi arrivals may put downward pressure on prices.',
    });
  }
}

function buildRisks(signals: AnalyticsSignals, inputs: AdviceRequestInputs): AdviceRiskItem[] {
  const isHi = inputs.language === 'hi';
  const risks: AdviceRiskItem[] = [];
  if (!signals.weatherAvailable || signals.dataQuality === 'LOW' || signals.trendRSquared < 0.2) {
    risks.push({
      type: 'DATA_QUALITY',
      severity: signals.dataQuality === 'LOW' ? 'HIGH' : 'MEDIUM',
      message: isHi
        ? 'मौसम या कीमत के पुराने रुझान में अनिश्चितता है।'
        : 'Price trend or weather data has moderate uncertainty.',
    });
  }
  if (signals.weatherRisk.spoilageAlert) {
    risks.push({
      type: 'SPOILAGE',
      severity: signals.weatherRisk.score > 70 ? 'HIGH' : 'MEDIUM',
      message: isHi
        ? 'गर्मी या नमी से उपज खराब होने का खतरा अधिक है।'
        : 'Heat or humidity raises crop spoilage risk during storage.',
    });
  }
  addMarketRisks(risks, signals, isHi);
  return risks;
}

function buildReasoning(
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
  verdict: Verdict,
  holdDays: number,
  netGain: number,
): string[] {
  const isHi = inputs.language === 'hi';
  const cropName = isHi ? CROPS[inputs.crop].nameHi : CROPS[inputs.crop].nameEn;
  const mandiName = isHi ? MANDIS[inputs.mandi].nameHi : MANDIS[inputs.mandi].nameEn;
  const trendDirHi = signals.trendSlopePerWeek >= 0 ? 'बढ़त' : 'नरमी';
  const trendDirEn = signals.trendSlopePerWeek >= 0 ? 'upward' : 'softening';
  const reasons: string[] = [
    isHi
      ? `${mandiName} में ${cropName} का ताज़ा भाव ₹${signals.currentPricePerQuintal} प्रति क्विंटल है।`
      : `Current ${cropName} rate in ${mandiName} is Rs ${signals.currentPricePerQuintal} per quintal.`,
    isHi
      ? `पिछले हफ्तों के भाव में ${trendDirHi} का रुझान और आवक स्थिति ${signals.arrivalPressure.pressure === 'LOW' ? 'कम' : signals.arrivalPressure.pressure === 'HIGH' ? 'अधिक' : 'सामान्य'} है।`
      : `Recent price trend is ${trendDirEn} with ${signals.arrivalPressure.pressure.toLowerCase()} mandi arrivals.`,
  ];
  reasons.push(
    verdict === 'SELL_NOW'
      ? isHi
        ? 'भंडारण खर्च और खराब होने के जोखिम के बाद रुकने से पर्याप्त अतिरिक्त लाभ नहीं दिख रहा।'
        : 'Holding does not clear storage cost and spoilage risk with enough net gain.'
      : isHi
        ? `${holdDays} दिन रुकने पर खर्च और नुकसान घटाकर लगभग ₹${netGain} का अतिरिक्त लाभ संभावित है।`
        : `Holding for ${holdDays} days could add about Rs ${netGain} after storage and spoilage.`,
  );
  return reasons.map((line) => line.slice(0, 158));
}

function buildVoiceScript(
  inputs: AdviceRequestInputs,
  verdict: Verdict,
  holdDays: number,
  netGain: number,
  signals: AnalyticsSignals,
): string {
  const cropName = inputs.language === 'hi' ? CROPS[inputs.crop].nameHi : CROPS[inputs.crop].nameEn;
  const absGain = Math.max(0, Math.round(netGain));

  if (inputs.language === 'hi') {
    if (verdict === 'SELL_NOW') {
      return `आज ${cropName} बेचना बेहतर है। शून्य दिन रुकें क्योंकि भंडारण और खराब होने के जोखिम के बाद अतिरिक्त लाभ कम है।`;
    }
    if (verdict === 'SELL_PARTIALLY') {
      return `आधा ${cropName} आज बेचें और बाकी ${holdDays} दिन रोकें। इससे लगभग ${absGain} रुपये अतिरिक्त मिल सकते हैं क्योंकि आवक और भाव का रुझान मददगार है।`;
    }
    return `${cropName} को ${holdDays} दिन रोकना बेहतर है। इससे लगभग ${absGain} रुपये अतिरिक्त लाभ हो सकता है क्योंकि हाल के भाव का रुझान मजबूत है।`;
  }

  if (verdict === 'SELL_NOW') {
    return `Sell your ${cropName} today and hold zero days. After storage and spoilage costs, holding gives little extra gain.`;
  }
  if (verdict === 'SELL_PARTIALLY') {
    return `Sell half your ${cropName} today and hold the rest for ${holdDays} days. You may gain about ${absGain} rupees because market signals look supportive.`;
  }
  const reasonEn =
    signals.arrivalPressure.pressure === 'LOW'
      ? 'arrivals are lower than usual'
      : 'recent price momentum is positive';
  return `Hold your ${cropName} for ${holdDays} days. You could gain about ${absGain} rupees because ${reasonEn}.`;
}

function buildSummaryOneLine(
  language: 'hi' | 'en',
  verdict: Verdict,
  holdDays: number,
  expectedNetGainInr: number,
): string {
  if (language === 'hi') {
    return verdict === 'SELL_NOW'
      ? 'आज बेचना बेहतर रहेगा।'
      : `${holdDays} दिन रुकने से लगभग ₹${expectedNetGainInr} अधिक मिल सकते हैं।`;
  }
  return verdict === 'SELL_NOW'
    ? 'Selling today is recommended.'
    : `Hold ${holdDays} days for an estimated Rs ${expectedNetGainInr} net gain.`;
}

function buildSellingWindow(holdDays: number): { start_in_days: number; end_in_days: number } {
  return holdDays === 0
    ? { start_in_days: 0, end_in_days: 0 }
    : { start_in_days: Math.max(1, holdDays - 1), end_in_days: Math.min(30, holdDays + 1) };
}

/**
 * Deterministic fallback decision engine returning the exact Gemini AdviceOutput schema.
 */
export function ruleBasedAdvice(
  signals: AnalyticsSignals,
  inputs: AdviceRequestInputs,
): AdviceOutput {
  const decision = determineVerdict(signals, inputs);
  const { confidence, score } = buildConfidence(signals);
  const targetDay =
    signals.forecast.find((f) => f.day === decision.holdDays) ?? signals.forecast[0];
  const low = targetDay ? targetDay.lowPrice : signals.currentPricePerQuintal;
  const high = targetDay ? targetDay.highPrice : signals.currentPricePerQuintal;
  const summary = buildSummaryOneLine(
    inputs.language,
    decision.verdict,
    decision.holdDays,
    decision.expectedNetGainInr,
  );

  return {
    verdict: decision.verdict,
    hold_days: decision.holdDays,
    sell_fraction_now: decision.sellFractionNow,
    confidence,
    confidence_score: score,
    expected_price_range_per_quintal: { low: Math.min(low, high), high: Math.max(low, high) },
    expected_net_gain_inr: decision.expectedNetGainInr,
    reasoning: buildReasoning(
      signals,
      inputs,
      decision.verdict,
      decision.holdDays,
      decision.expectedNetGainInr,
    ),
    risks: buildRisks(signals, inputs),
    best_selling_window: buildSellingWindow(decision.holdDays),
    summary_one_line: summary.slice(0, 118),
    voice_script: buildVoiceScript(
      inputs,
      decision.verdict,
      decision.holdDays,
      decision.expectedNetGainInr,
      signals,
    ),
  };
}
