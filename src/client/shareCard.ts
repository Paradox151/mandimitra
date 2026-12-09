import type { LanguageCode, UiStrings } from './i18n/types.js';
import type { AdviceResponse, MetaResponse } from './types.js';

const CARD_SIZE = 1080;

/**
 * Formats an INR integer cleanly without relying on external libraries.
 */
function formatRupees(amount: number): string {
  const sign = amount < 0 ? '-' : '';
  return `${sign}Rs ${Math.abs(Math.round(amount)).toLocaleString('en-IN')}`;
}

function resolveCropMandiLabels(
  data: AdviceResponse,
  lang: LanguageCode,
  meta: MetaResponse | null,
): { cropLabel: string; mandiLabel: string } {
  const cropMatch = meta?.crops.find((c) => c.id === data.request.crop);
  const mandiMatch = meta?.mandis.find((m) => m.id === data.request.mandi);
  const cropLabel = cropMatch
    ? lang === 'hi'
      ? cropMatch.nameHi
      : cropMatch.nameEn
    : data.request.crop;
  const mandiLabel = mandiMatch
    ? lang === 'hi'
      ? mandiMatch.nameHi
      : mandiMatch.nameEn
    : data.request.mandi;
  return { cropLabel, mandiLabel };
}

function getVerdictTheme(
  verdict: AdviceResponse['advice']['verdict'],
  strings: UiStrings,
): { badge: string; accent: string; softBg: string } {
  if (verdict === 'HOLD') {
    return { badge: strings.verdictHold, accent: '#1B5E20', softBg: '#E8F5E9' };
  }
  if (verdict === 'SELL_NOW') {
    return { badge: strings.verdictSellNow, accent: '#B00020', softBg: '#FDECEE' };
  }
  return { badge: strings.verdictSellPartially, accent: '#B26A00', softBg: '#FFF4E0' };
}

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
    } else {
      if (current) {
        lines.push(current);
      }
      current = word;
      if (lines.length >= maxLines) {
        break;
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines.slice(0, maxLines);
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
  const { cropLabel, mandiLabel } = resolveCropMandiLabels(data, lang, meta);
  const theme = getVerdictTheme(data.advice.verdict, strings);
  const range = `${formatRupees(data.advice.expected_price_range_per_quintal.low)}-${formatRupees(data.advice.expected_price_range_per_quintal.high)}/qtl`;
  const net = formatRupees(data.advice.expected_net_gain_inr);
  return `${strings.appName}: ${cropLabel} (${data.request.quantityQuintals} ${strings.historyQuantityUnit}, ${mandiLabel}) — ${theme.badge}. ${strings.sharePriceRangeLabel}: ${range}. ${strings.shareNetGainLabel}: ${net}. (${strings.shareSampleBadge})`;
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

  const theme = getVerdictTheme(data.advice.verdict, strings);
  const { cropLabel, mandiLabel } = resolveCropMandiLabels(data, lang, meta);
  const dateText = data.meta.generatedAt.slice(0, 10);

  ctx.fillStyle = '#FAFAF5';
  ctx.fillRect(0, 0, CARD_SIZE, CARD_SIZE);

  ctx.fillStyle = '#1B5E20';
  ctx.fillRect(0, 0, CARD_SIZE, 136);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 46px system-ui, sans-serif';
  ctx.fillText(strings.appName, 64, 78);

  ctx.font = '24px system-ui, sans-serif';
  ctx.fillText(`${strings.shareSampleBadge} • ${dateText}`, 64, 114);

  ctx.fillStyle = theme.softBg;
  ctx.fillRect(64, 174, CARD_SIZE - 128, 224);
  ctx.strokeStyle = theme.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(64, 174, CARD_SIZE - 128, 224);

  ctx.fillStyle = theme.accent;
  ctx.font = 'bold 48px system-ui, sans-serif';
  ctx.fillText(theme.badge, 96, 248);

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
  const rangeText = `${formatRupees(data.advice.expected_price_range_per_quintal.low)} – ${formatRupees(data.advice.expected_price_range_per_quintal.high)}`;
  ctx.fillText(rangeText, 96, 540);
  ctx.fillStyle = theme.accent;
  ctx.fillText(formatRupees(data.advice.expected_net_gain_inr), 560, 540);

  ctx.fillStyle = '#1A1A1A';
  ctx.font = 'bold 30px system-ui, sans-serif';
  ctx.fillText(strings.reasoningTitle, 64, 656);

  ctx.font = '26px system-ui, sans-serif';
  let y = 706;
  for (const reason of data.advice.reasoning.slice(0, 2)) {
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

  if (params.mode === 'whatsapp' && typeof File !== 'undefined') {
    const file = new File([blob], fileName, { type: 'image/png' });
    const canShare = typeof nav.canShare === 'function' && nav.canShare({ files: [file] });
    if (canShare && typeof nav.share === 'function') {
      await nav.share({ files: [file], title: params.strings.appName, text });
      return { method: 'web-share' };
    }
  }

  triggerBlobDownload(blob, fileName, doc);
  if (params.mode === 'whatsapp') {
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    win.open(whatsappUrl, '_blank', 'noopener,noreferrer');
    return { method: 'download', whatsappUrl };
  }
  return { method: 'download' };
}
