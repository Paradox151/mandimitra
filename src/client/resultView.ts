import { renderPriceChart } from './chart.js';
import type { LanguageCode, UiStrings } from './i18n/types.js';
import type { AdviceResponse } from './types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text !== undefined) {
    node.textContent = text;
  }
  return node;
}

function formatInr(amount: number, lang: LanguageCode): string {
  const locale = lang === 'hi' ? 'en-IN' : 'en-IN';
  const sign = amount < 0 ? '-' : '';
  return `${sign}₹${Math.abs(Math.round(amount)).toLocaleString(locale)}`;
}

function buildVerdictIcon(verdict: AdviceResponse['advice']['verdict']): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '32');
  svg.setAttribute('height', '32');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'currentColor');
  if (verdict === 'HOLD') {
    path.setAttribute('d', 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm1 11h4v2h-6V7h2z');
  } else if (verdict === 'SELL_NOW') {
    path.setAttribute('d', 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z');
  } else {
    path.setAttribute('d', 'M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-1 15v-4H7l5-7v4h4z');
  }
  svg.appendChild(path);
  return svg;
}

function buildVerdictBanner(
  data: AdviceResponse,
  strings: UiStrings,
  onReplay: () => void,
  onStop: () => void,
): HTMLElement {
  const { verdict, hold_days, sell_fraction_now, summary_one_line } = data.advice;
  const toneClass =
    verdict === 'HOLD'
      ? 'verdict-hold'
      : verdict === 'SELL_NOW'
        ? 'verdict-sell'
        : 'verdict-partial';
  const label =
    verdict === 'HOLD'
      ? strings.verdictHold
      : verdict === 'SELL_NOW'
        ? strings.verdictSellNow
        : strings.verdictSellPartially;
  const headline =
    verdict === 'SELL_NOW' ? strings.sellNowHeadline : `${hold_days} ${strings.holdDaysSuffix}`;

  const banner = el('div', `verdict-banner ${toneClass}`);
  const headerRow = el('div', 'verdict-head');
  headerRow.append(buildVerdictIcon(verdict), el('span', 'verdict-pill', label));
  banner.append(
    headerRow,
    el('h2', 'verdict-headline', headline),
    el('p', 'verdict-summary', summary_one_line),
  );

  if (verdict === 'SELL_PARTIALLY') {
    const pct = Math.round(sell_fraction_now * 100);
    banner.appendChild(el('p', 'verdict-fraction', `${strings.sellFractionNote} ${pct}%`));
  }

  const controls = el('div', 'voice-playback-controls');
  const replayBtn = el('button', 'btn btn-secondary', strings.replayVoiceBtn);
  replayBtn.type = 'button';
  replayBtn.id = 'replay-voice-btn';
  replayBtn.addEventListener('click', onReplay);

  const stopBtn = el('button', 'btn btn-outline', strings.stopVoiceBtn);
  stopBtn.type = 'button';
  stopBtn.id = 'stop-voice-btn';
  stopBtn.addEventListener('click', onStop);

  controls.append(replayBtn, stopBtn);
  const voiceStatus = el('p', 'voice-status');
  voiceStatus.id = 'voice-playback-status';
  voiceStatus.setAttribute('aria-live', 'polite');
  banner.append(controls, voiceStatus);
  return banner;
}

function buildMetricsGrid(
  data: AdviceResponse,
  strings: UiStrings,
  lang: LanguageCode,
): HTMLElement {
  const grid = el('div', 'metrics-grid');
  const cards: Array<[string, string]> = [
    [strings.expectedGainTitle, formatInr(data.advice.expected_net_gain_inr, lang)],
    [
      strings.expectedRangeTitle,
      `${formatInr(data.advice.expected_price_range_per_quintal.low, lang)} – ${formatInr(data.advice.expected_price_range_per_quintal.high, lang)} (${strings.perQuintalUnit})`,
    ],
    [
      strings.bestWindowTitle,
      `${data.advice.best_selling_window.start_in_days}–${data.advice.best_selling_window.end_in_days} ${strings.daysLabel}`,
    ],
    [
      strings.confidenceLabel,
      `${strings.confidenceLevels[data.advice.confidence]} (${data.advice.confidence_score}/100)`,
    ],
  ];
  for (const [title, value] of cards) {
    const card = el('div', 'metric-card');
    card.append(el('span', 'metric-label', title), el('strong', 'metric-value', value));
    grid.appendChild(card);
  }
  return grid;
}

function buildEconomicsSection(
  data: AdviceResponse,
  strings: UiStrings,
  lang: LanguageCode,
): HTMLElement {
  const section = el('section', 'result-section');
  section.appendChild(el('h3', undefined, strings.profitBreakdownTitle));
  const econ = data.economics.recommended;
  const dl = el('dl', 'breakdown-list');
  const rows: Array<[string, string, boolean]> = [
    [strings.grossPriceGainLabel, formatInr(econ.grossGainInr, lang), false],
    [strings.storageCostLabel, formatInr(-econ.storageCostInr, lang), false],
    [strings.spoilageLossLabel, formatInr(-econ.spoilageLossInr, lang), false],
    [strings.netGainLabel, formatInr(econ.netGainInr, lang), true],
  ];
  for (const [term, val, isTotal] of rows) {
    const row = el('div', isTotal ? 'breakdown-row breakdown-total' : 'breakdown-row');
    row.append(el('dt', undefined, term), el('dd', undefined, val));
    dl.appendChild(row);
  }
  section.appendChild(dl);
  return section;
}

function buildReasonsAndRisks(data: AdviceResponse, strings: UiStrings): HTMLElement {
  const wrap = el('div', 'reasons-risks-grid');
  const reasonSec = el('section', 'result-section');
  reasonSec.appendChild(el('h3', undefined, strings.reasoningTitle));
  const ul = el('ul', 'reasons-list');
  for (const reason of data.advice.reasoning) {
    ul.appendChild(el('li', undefined, reason));
  }
  reasonSec.appendChild(ul);

  const riskSec = el('section', 'result-section');
  riskSec.appendChild(el('h3', undefined, strings.risksTitle));
  if (data.advice.risks.length === 0) {
    riskSec.appendChild(el('p', 'muted-text', strings.noRisksText));
  } else {
    const rList = el('ul', 'risks-list');
    for (const risk of data.advice.risks) {
      const li = el('li', `risk-item risk-${risk.severity.toLowerCase()}`);
      const badge = el(
        'span',
        'risk-badge',
        `${strings.riskTypeLabels[risk.type]} • ${strings.severityLabels[risk.severity]}`,
      );
      li.append(badge, el('span', 'risk-msg', risk.message));
      rList.appendChild(li);
    }
    riskSec.appendChild(rList);
  }
  wrap.append(reasonSec, riskSec);
  return wrap;
}

function buildDataSummarySection(
  data: AdviceResponse,
  strings: UiStrings,
  lang: LanguageCode,
): HTMLElement {
  const section = el('section', 'result-section');
  section.appendChild(el('h3', undefined, strings.dataSummaryTitle));
  const summary = data.data_summary;
  const statusLine = el(
    'p',
    'status-chips',
    `${strings.dataQualityLabel}: ${strings.confidenceLevels[summary.dataQuality]} • ${
      summary.weatherAvailable ? strings.weatherAvailableYes : strings.weatherAvailableNo
    }`,
  );
  section.appendChild(statusLine);

  if (!summary.weatherAvailable) {
    section.appendChild(el('p', 'notice-banner', strings.weatherUnavailableNotice));
  }
  if (summary.dataQuality === 'LOW') {
    section.appendChild(el('p', 'notice-banner', strings.lowDataQualityNotice));
  }

  const dl = el('dl', 'breakdown-list');
  const items: Array<[string, string]> = [
    [strings.currentPriceLabel, `${formatInr(summary.currentPricePerQuintal, lang)} / qtl`],
    [
      strings.avg4WeekLabel,
      summary.movingAvg4Week !== null ? formatInr(summary.movingAvg4Week, lang) : '—',
    ],
    [
      strings.avg12WeekLabel,
      summary.movingAvg12Week !== null ? formatInr(summary.movingAvg12Week, lang) : '—',
    ],
    [strings.trendSlopeLabel, `${formatInr(summary.trendSlopePerWeek, lang)} / wk`],
    [strings.arrivalsLabel, strings.arrivalPressureLabels[summary.arrivalPressure.pressure]],
    [strings.volatilityLabel, `${summary.volatilityPercent}%`],
  ];
  for (const [k, v] of items) {
    const row = el('div', 'breakdown-row');
    row.append(el('dt', undefined, k), el('dd', undefined, v));
    dl.appendChild(row);
  }
  section.appendChild(dl);
  return section;
}

/**
 * Renders the full Sell vs. Hold advice result card into the given container.
 */
export function renderAdviceResult(params: {
  container: HTMLElement;
  data: AdviceResponse;
  strings: UiStrings;
  lang: LanguageCode;
  onReplay: () => void;
  onStop: () => void;
}): void {
  const { container, data, strings, lang, onReplay, onStop } = params;
  container.replaceChildren();

  const card = el('article', 'result-card');
  card.appendChild(buildVerdictBanner(data, strings, onReplay, onStop));
  card.appendChild(buildMetricsGrid(data, strings, lang));
  card.appendChild(buildEconomicsSection(data, strings, lang));
  card.appendChild(buildReasonsAndRisks(data, strings));

  const chartSection = el('section', 'result-section');
  chartSection.appendChild(el('h3', undefined, strings.chartTitle));
  const chartContainer = el('div', 'chart-container');
  renderPriceChart(chartContainer, data.chart, strings);
  chartSection.appendChild(chartContainer);
  card.appendChild(chartSection);

  card.appendChild(buildDataSummarySection(data, strings, lang));

  const disclaimer = el('aside', 'disclaimer-box');
  disclaimer.append(
    el('strong', undefined, strings.sampleDisclaimerTitle),
    el('p', undefined, `${strings.sampleDisclaimerBody} (${data.meta.dataLabel})`),
  );
  card.appendChild(disclaimer);
  container.appendChild(card);
}
