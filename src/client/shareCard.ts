import type { LanguageCode, UiStrings } from './i18n/types.js';
import type { AdviceResponse, MetaResponse } from './types.js';
import {
  formatRupeesAscii,
  getVerdictPresentation,
  resolveCropLabel,
  resolveMandiLabel,
} from './uiHelpers.js';

const CARD_SIZE = 1080;

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) {
      lines.push(current);
    }
    current = word;
    if (lines.length >= maxLines) {
      break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
}

function drawCardHeader(ctx: CanvasRenderingContext2D, strings: UiStrings, dateText: string): void {
  ctx.fillStyle = '#FAFAF5';
  ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);
  ctx.fillStyle = '#1B5E20';
  ctx.fillRect(0, 0, CARD_SIZE, 136);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText(strings.appName, 64, 78);
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText(`${strings.shareSampleBadge} • ${dateText}`, 64, 114);
}

function drawVerdictSection(
  ctx: CanvasRenderingContext2D,
  data: AdviceResponse,
  strings: UiStrings,
  cropLabel: string,
  mandiLabel: string,
): void {
  const theme = getVerdictPresentation(data.advice.verdict, strings);
  ctx.fillStyle = theme.softBgHex;
  ctx.fillRect(64, 174, CARD_SIZE - 128, 224);
  ctx.strokeStyle = theme.accentHex;
  ctx.lineWidth = 4;
  ctx.strokeRect(64, 174, CARD_SIZE - 128, 224);

  ctx.fillStyle = theme.accentHex;
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.fillText(theme.label, 96, 248);

  ctx.fillStyle = '#1A1A1A';
  ctx.font = 'bold 34px system-ui, sans-serif';
  const headline =
    data.advice.verdict === 'SELL_NOW'
      ? strings.sellNowHeadline
      : `${data.advice.hold_days} ${strings.holdDaysSuffix}`;
  ctx.fillText(headline, 96, 306);

  ctx.font = '26px system-ui, sans-serif';
  ctx.fillText(
    `${cropLabel} • ${mandiLabel} • ${data.request.quantityQuintals} ${strings.historyQuantityUnit}`,
    96,
    360,
  );
}

function drawEconomicsSection(
  ctx: CanvasRenderingContext2D,
  data: AdviceResponse,
  strings: UiStrings,
  accentHex: string,
): void {
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(64, 430, CARD_SIZE - 128, 170);
  ctx.strokeStyle = '#D5D8CE';
  ctx.lineWidth = 2;
  ctx.strokeRect(64, 430, CARD_SIZE - 128, 170);

  ctx.fillStyle = '#4A4E45';
  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText(strings.sharePriceRangeLabel, 96, 480);
  ctx.fillText(strings.shareNetGainLabel, 560, 480);

  ctx.fillStyle = '#1A1A1A';
  ctx.font = 'bold 36px system-ui, sans-serif';
  const rangeText = `${formatRupeesAscii(data.advice.expected_price_range_per_quintal.low)} – ${formatRupeesAscii(data.advice.expected_price_range_per_quintal.high)}`;
  ctx.fillText(rangeText, 96, 540);
  ctx.fillStyle = accentHex;
  ctx.fillText(formatRupeesAscii(data.advice.expected_net_gain_inr), 560, 540);
}

function drawReasonsAndFooter(
  ctx: CanvasRenderingContext2D,
  reasoning: readonly string[],
  strings: UiStrings,
): void {
  ctx.fillStyle = '#1A1A1A';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(strings.reasoningTitle, 64, 656);

  ctx.font = '26px system-ui, sans-serif';
  let y = 706;
  for (const reason of reasoning.slice(0, 2)) {
    const lines = wrapTextLines(ctx, `• ${reason}`, CARD_SIZE - 140, 2);
    for (const line of lines) {
      ctx.fillText(line, 64, y);
      y += 38;
    }
    y += 12;
  }

  ctx.fillStyle = '#FFF4E0';
  ctx.fillRect(64, 944, CARD_SIZE - 128, 92);
  ctx.strokeStyle = '#B26A00';
  ctx.lineWidth = 2;
  ctx.strokeRect(64, 944, CARD_SIZE - 128, 92);
  ctx.fillStyle = '#6E3F00';
  ctx.font = '24px system-ui, sans-serif';
  const disclaimerLines = wrapTextLines(ctx, strings.shareDisclaimerLine, CARD_SIZE - 176, 2);
  ctx.fillText(disclaimerLines[0] ?? strings.shareDisclaimerLine, 88, 998);
}

/**
 * Builds concise plain-text advice summary for WhatsApp or Web Share API sharing.
 */
export function buildShareSummaryText(params: {
  data: AdviceResponse;
  strings: UiStrings;
  lang: LanguageCode;
  meta: MetaResponse | null;
}): string {
  const { data, strings, lang, meta } = params;
  const cropLabel = resolveCropLabel(data.request.crop, lang, meta);
  const mandiLabel = resolveMandiLabel(data.request.mandi, lang, meta);
  const theme = getVerdictPresentation(data.advice.verdict, strings);
  const range = `${formatRupeesAscii(data.advice.expected_price_range_per_quintal.low)}-${formatRupeesAscii(data.advice.expected_price_range_per_quintal.high)}/qtl`;
  const net = formatRupeesAscii(data.advice.expected_net_gain_inr);
  return `${strings.appName}: ${cropLabel} (${data.request.quantityQuintals} ${strings.historyQuantityUnit}, ${mandiLabel}) — ${theme.label}. ${strings.sharePriceRangeLabel}: ${range}. ${strings.shareNetGainLabel}: ${net}. (${strings.shareSampleBadge})`;
}

/**
 * Draws a 1080x1080 mobile-friendly share card on the supplied Canvas element.
 */
export function renderShareCardToCanvas(params: {
  canvas: HTMLCanvasElement;
  data: AdviceResponse;
  strings: UiStrings;
  lang: LanguageCode;
  meta: MetaResponse | null;
}): void {
  const { canvas, data, strings, lang, meta } = params;
  canvas.width = CARD_SIZE;
  canvas.height = CARD_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable');
  }

  const theme = getVerdictPresentation(data.advice.verdict, strings);
  const cropLabel = resolveCropLabel(data.request.crop, lang, meta);
  const mandiLabel = resolveMandiLabel(data.request.mandi, lang, meta);
  drawCardHeader(ctx, strings, data.meta.generatedAt.slice(0, 10));
  drawVerdictSection(ctx, data, strings, cropLabel, mandiLabel);
  drawEconomicsSection(ctx, data, strings, theme.accentHex);
  drawReasonsAndFooter(ctx, data.advice.reasoning, strings);
}

/**
 * Converts a rendered Canvas element into a PNG Blob.
 */
export async function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error('Failed to export share card PNG'));
      }
    }, 'image/png');
  });
}

function triggerBlobDownload(blob: Blob, fileName: string, doc: Document): void {
  const objectUrl = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  link.style.display = 'none';
  doc.body.appendChild(link);
  link.click();
  doc.body.removeChild(link);
  if (typeof URL.revokeObjectURL === 'function') {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

async function tryNativeFileShare(
  nav: Navigator,
  blob: Blob,
  fileName: string,
  title: string,
  text: string,
): Promise<boolean> {
  if (typeof File === 'undefined') {
    return false;
  }
  const file = new File([blob], fileName, { type: 'image/png' });
  const canShare = typeof nav.canShare === 'function' && nav.canShare({ files: [file] });
  if (!canShare || typeof nav.share !== 'function') {
    return false;
  }
  await nav.share({ files: [file], title, text });
  return true;
}

/**
 * Generates the PNG share card and shares via Web Share API or downloads + opens WhatsApp fallback.
 */
export async function shareOrDownloadAdviceCard(params: {
  mode: 'whatsapp' | 'download';
  data: AdviceResponse;
  strings: UiStrings;
  lang: LanguageCode;
  meta: MetaResponse | null;
  documentObj?: Document;
  navigatorObj?: Navigator;
  windowObj?: Window;
}): Promise<{ method: 'web-share' | 'download'; whatsappUrl?: string }> {
  const doc = params.documentObj ?? document;
  const nav = params.navigatorObj ?? navigator;
  const win = params.windowObj ?? window;
  const canvas = doc.createElement('canvas');
  renderShareCardToCanvas({
    canvas,
    data: params.data,
    strings: params.strings,
    lang: params.lang,
    meta: params.meta,
  });

  const blob = await canvasToPngBlob(canvas);
  const fileName = `mandimitra-${params.data.request.crop}-${params.data.request.mandi}.png`;
  const text = buildShareSummaryText({
    data: params.data,
    strings: params.strings,
    lang: params.lang,
    meta: params.meta,
  });

  if (
    params.mode === 'whatsapp' &&
    (await tryNativeFileShare(nav, blob, fileName, params.strings.appName, text))
  ) {
    return { method: 'web-share' };
  }

  triggerBlobDownload(blob, fileName, doc);
  if (params.mode === 'whatsapp') {
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    win.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    return { method: 'download', whatsappUrl };
  }
  return { method: 'download' };
}
