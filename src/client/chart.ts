import type { UiStrings } from './i18n/types.js';
import type { ForecastChartPoint } from './types.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 270;
const PAD_LEFT = 56;
const PAD_RIGHT = 20;
const PAD_TOP = 24;
const PAD_BOTTOM = 40;

interface ChartInput {
  historical: Array<{ date: string; price: number }>;
  forecast: ForecastChartPoint[];
  recommendedSellDay: number;
}

function createSvgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    el.setAttribute(key, String(val));
  }
  return el;
}

function computePriceRange(data: ChartInput): { minPrice: number; maxPrice: number } {
  const allPrices = [
    ...data.historical.map((h) => h.price),
    ...data.forecast.flatMap((f) => [f.lowPrice, f.predictedPrice, f.highPrice]),
  ];
  if (allPrices.length === 0) {
    return { minPrice: 0, maxPrice: 100 };
  }
  const minRaw = Math.min(...allPrices);
  const maxRaw = Math.max(...allPrices);
  const pad = Math.max(50, Math.round((maxRaw - minRaw) * 0.12));
  return { minPrice: Math.max(0, minRaw - pad), maxPrice: maxRaw + pad };
}

function buildLinePath(points: Array<{ x: number; y: number }>): string {
  return points
    .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
}

function renderGridAndAxes(
  svg: SVGSVGElement,
  minPrice: number,
  maxPrice: number,
  xAt: (index: number) => number,
  yAt: (price: number) => number,
  historicalCount: number,
  totalCount: number,
): void {
  const plotRight = VIEW_WIDTH - PAD_RIGHT;
  for (let step = 0; step <= 3; step += 1) {
    const price = minPrice + ((maxPrice - minPrice) * step) / 3;
    const y = yAt(price);
    svg.appendChild(
      createSvgEl('line', { x1: PAD_LEFT, y1: y, x2: plotRight, y2: y, class: 'chart-grid-line' }),
    );
    const label = createSvgEl('text', {
      x: PAD_LEFT - 8,
      y: y + 4,
      'text-anchor': 'end',
      class: 'chart-axis-label',
    });
    label.textContent = `₹${Math.round(price)}`;
    svg.appendChild(label);
  }
  if (historicalCount > 0 && totalCount > historicalCount) {
    const splitX = (xAt(historicalCount - 1) + xAt(historicalCount)) / 2;
    svg.appendChild(
      createSvgEl('line', {
        x1: splitX,
        y1: PAD_TOP,
        x2: splitX,
        y2: VIEW_HEIGHT - PAD_BOTTOM,
        class: 'chart-split-line',
      }),
    );
  }
}

function renderMarker(
  svg: SVGSVGElement,
  point: { x: number; y: number },
  recommendedSellDay: number,
  strings: UiStrings,
): void {
  svg.appendChild(
    createSvgEl('circle', { cx: point.x, cy: point.y, r: 6, class: 'chart-marker-dot' }),
  );
  const markerText = createSvgEl('text', {
    x: Math.min(VIEW_WIDTH - PAD_RIGHT - 4, point.x),
    y: Math.max(PAD_TOP + 12, point.y - 10),
    'text-anchor': point.x > VIEW_WIDTH - 120 ? 'end' : 'middle',
    class: 'chart-marker-label',
  });
  markerText.textContent = `${strings.chartRecommendedMarker} (${recommendedSellDay})`;
  svg.appendChild(markerText);
}

function renderForecastLayer(params: {
  svg: SVGSVGElement;
  forecast: ForecastChartPoint[];
  startIdx: number;
  recommendedSellDay: number;
  lastHistPoint: { x: number; y: number } | undefined;
  xAt: (idx: number) => number;
  yAt: (price: number) => number;
  strings: UiStrings;
}): void {
  const { svg, forecast, startIdx, recommendedSellDay, lastHistPoint, xAt, yAt, strings } = params;
  if (forecast.length === 0) {
    return;
  }
  const upper = forecast.map((p, i) => ({ x: xAt(startIdx + i), y: yAt(p.highPrice) }));
  const lower = [...forecast]
    .reverse()
    .map((p, i) => ({ x: xAt(startIdx + forecast.length - 1 - i), y: yAt(p.lowPrice) }));
  const bandPts = [...upper, ...lower]
    .map((pt) => `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
    .join(' ');
  svg.appendChild(createSvgEl('polygon', { points: bandPts, class: 'chart-band' }));

  const forecastPts = forecast.map((p, i) => ({ x: xAt(startIdx + i), y: yAt(p.predictedPrice) }));
  const linePts = lastHistPoint ? [lastHistPoint, ...forecastPts] : forecastPts;
  svg.appendChild(createSvgEl('path', { d: buildLinePath(linePts), class: 'chart-forecast-line' }));

  if (recommendedSellDay > 0) {
    const markerIdx = forecast.findIndex((p) => p.day === recommendedSellDay);
    const point = markerIdx >= 0 ? forecastPts[markerIdx] : undefined;
    if (point) {
      renderMarker(svg, point, recommendedSellDay, strings);
    }
  }
}

function appendRow(tbody: HTMLElement, cols: readonly string[]): void {
  const tr = document.createElement('tr');
  for (const text of cols) {
    const td = document.createElement('td');
    td.textContent = text;
    tr.appendChild(td);
  }
  tbody.appendChild(tr);
}

function buildAccessibleTable(data: ChartInput, strings: UiStrings): HTMLElement {
  const details = document.createElement('details');
  details.className = 'chart-table-details';
  const summary = document.createElement('summary');
  summary.textContent = strings.chartTableSummary;
  details.appendChild(summary);

  const tableWrap = document.createElement('div');
  tableWrap.className = 'table-scroll';
  const table = document.createElement('table');
  table.className = 'data-table';
  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const heading of [strings.chartColPeriod, strings.chartColPrice, strings.chartColRange]) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = heading;
    headRow.appendChild(th);
  }
  thead.appendChild(headRow);
  const tbody = document.createElement('tbody');
  for (const h of data.historical) {
    appendRow(tbody, [`${h.date} (${strings.chartTypeHistorical})`, `₹${h.price}`, '—']);
  }
  for (const f of data.forecast) {
    appendRow(tbody, [
      `${f.date} (+${f.day} ${strings.daysLabel}, ${strings.chartTypeForecast})`,
      `₹${f.predictedPrice}`,
      `₹${f.lowPrice}–₹${f.highPrice}`,
    ]);
  }
  table.append(thead, tbody);
  tableWrap.appendChild(table);
  details.appendChild(tableWrap);
  return details;
}

function buildLegend(strings: UiStrings): HTMLElement {
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  const entries: Array<[string, string]> = [
    ['legend-item legend-hist', strings.chartHistoricalLegend],
    ['legend-item legend-forecast', strings.chartForecastLegend],
    ['legend-item legend-band', strings.chartBandLegend],
  ];
  for (const [cls, label] of entries) {
    const span = document.createElement('span');
    span.className = cls;
    span.textContent = label;
    legend.appendChild(span);
  }
  return legend;
}

function createChartSvgShell(strings: UiStrings): SVGSVGElement {
  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`,
    role: 'img',
    'aria-labelledby': 'chart-svg-title chart-svg-desc',
    class: 'price-chart-svg',
  });
  const titleEl = createSvgEl('title', { id: 'chart-svg-title' });
  titleEl.textContent = strings.chartTitle;
  const descEl = createSvgEl('desc', { id: 'chart-svg-desc' });
  descEl.textContent = strings.chartDesc;
  svg.append(titleEl, descEl);
  return svg;
}

/**
 * Renders an accessible inline SVG price outlook chart and tabular alternative into a container.
 */
export function renderPriceChart(
  container: HTMLElement,
  data: ChartInput,
  strings: UiStrings,
): void {
  container.replaceChildren();
  const totalCount = data.historical.length + data.forecast.length;
  if (totalCount === 0) {
    return;
  }
  const { minPrice, maxPrice } = computePriceRange(data);
  const plotWidth = VIEW_WIDTH - PAD_LEFT - PAD_RIGHT;
  const plotHeight = VIEW_HEIGHT - PAD_TOP - PAD_BOTTOM;
  const xAt = (idx: number): number =>
    totalCount <= 1 ? PAD_LEFT + plotWidth / 2 : PAD_LEFT + (idx / (totalCount - 1)) * plotWidth;
  const yAt = (price: number): number =>
    maxPrice <= minPrice
      ? PAD_TOP + plotHeight / 2
      : PAD_TOP + ((maxPrice - price) / (maxPrice - minPrice)) * plotHeight;

  const svg = createChartSvgShell(strings);
  renderGridAndAxes(svg, minPrice, maxPrice, xAt, yAt, data.historical.length, totalCount);
  const histPts = data.historical.map((h, i) => ({ x: xAt(i), y: yAt(h.price) }));
  if (histPts.length > 0) {
    svg.appendChild(createSvgEl('path', { d: buildLinePath(histPts), class: 'chart-hist-line' }));
    for (const pt of histPts) {
      svg.appendChild(createSvgEl('circle', { cx: pt.x, cy: pt.y, r: 3, class: 'chart-hist-dot' }));
    }
  }
  renderForecastLayer({
    svg,
    forecast: data.forecast,
    startIdx: data.historical.length,
    recommendedSellDay: data.recommendedSellDay,
    lastHistPoint: histPts[histPts.length - 1],
    xAt,
    yAt,
    strings,
  });
  container.append(svg, buildLegend(strings), buildAccessibleTable(data, strings));
}
