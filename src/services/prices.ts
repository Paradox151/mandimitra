import fs from 'node:fs';
import path from 'node:path';
import {
  MANDI_IDS,
  normalizeCropId,
  normalizeMandiId,
  type CropId,
  type MandiId,
} from '../analytics/cropConfig.js';
import type { MandiPriceInput, PriceSeriesPoint } from '../analytics/types.js';
import type { Logger } from '../server/logger.js';

/**
 * Full price observation record including crop and mandi identifiers.
 */
export interface PriceRecord extends PriceSeriesPoint {
  mandi: MandiId;
  crop: CropId;
}

/**
 * Repository contract for accessing historical and latest mandi prices.
 */
export interface PriceRepository {
  getSeries(crop: CropId, mandi: MandiId): Promise<PriceSeriesPoint[]>;
  getLatestPricesByCrop(crop: CropId): Promise<MandiPriceInput[]>;
}

const EXPECTED_HEADER = 'date,mandi,crop,modal_price_per_quintal,arrivals_quintals';
const DATA_GOV_RESOURCE_ID = '9ef84268-d588-465a-a308-a864a43d0070';

function parseCsvLine(line: string): PriceRecord | null {
  const parts = line.split(',').map((part) => part.trim());
  if (parts.length !== 5) {
    return null;
  }
  const [dateStr, mandiRaw, cropRaw, priceRaw, arrivalsRaw] = parts;
  if (!dateStr || !mandiRaw || !cropRaw || !priceRaw || !arrivalsRaw) {
    return null;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return null;
  }
  const mandi = normalizeMandiId(mandiRaw);
  const crop = normalizeCropId(cropRaw);
  const price = Number(priceRaw);
  const arrivals = Number(arrivalsRaw);
  if (
    !mandi ||
    !crop ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(arrivals) ||
    arrivals < 0
  ) {
    return null;
  }
  return { date: dateStr, mandi, crop, modalPricePerQuintal: price, arrivalsQuintals: arrivals };
}

/**
 * Parses CSV content into validated, date-sorted PriceRecord items.
 */
export function parsePricesCsv(csvContent: string): PriceRecord[] {
  const lines = csvContent
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length === 0) {
    return [];
  }
  const startIndex = lines[0]?.toLowerCase() === EXPECTED_HEADER ? 1 : 0;
  const records: PriceRecord[] = [];
  for (let i = startIndex; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) {
      continue;
    }
    const parsed = parseCsvLine(line);
    if (parsed) {
      records.push(parsed);
    }
  }
  return records.sort((a, b) => a.date.localeCompare(b.date));
}

function indexRecords(records: readonly PriceRecord[]): Map<string, PriceSeriesPoint[]> {
  const index = new Map<string, PriceSeriesPoint[]>();
  for (const record of records) {
    const key = `${record.crop}:${record.mandi}`;
    const existing = index.get(key) ?? [];
    existing.push({
      date: record.date,
      modalPricePerQuintal: record.modalPricePerQuintal,
      arrivalsQuintals: record.arrivalsQuintals,
    });
    index.set(key, existing);
  }
  for (const series of index.values()) {
    series.sort((a, b) => a.date.localeCompare(b.date));
  }
  return index;
}

/**
 * In-memory price repository for deterministic unit and integration tests.
 */
export class InMemoryPriceRepository implements PriceRepository {
  private readonly seriesByKey: Map<string, PriceSeriesPoint[]>;

  /**
   * Initializes the in-memory repository from pre-parsed price records.
   */
  public constructor(records: readonly PriceRecord[]) {
    this.seriesByKey = indexRecords(records);
  }

  /**
   * Returns sorted historical price points for a crop and mandi pair.
   */
  public async getSeries(crop: CropId, mandi: MandiId): Promise<PriceSeriesPoint[]> {
    return [...(this.seriesByKey.get(`${crop}:${mandi}`) ?? [])];
  }

  /**
   * Returns the most recent price for each mandi that has data for the crop.
   */
  public async getLatestPricesByCrop(crop: CropId): Promise<MandiPriceInput[]> {
    const latest: MandiPriceInput[] = [];
    for (const mandi of MANDI_IDS) {
      const series = this.seriesByKey.get(`${crop}:${mandi}`);
      const lastPoint = series?.[series.length - 1];
      if (lastPoint) {
        latest.push({
          mandi,
          pricePerQuintal: lastPoint.modalPricePerQuintal,
          arrivalsQuintals: lastPoint.arrivalsQuintals,
          latestDate: lastPoint.date,
        });
      }
    }
    return latest;
  }
}

function normalizeDataGovDate(rawDate: unknown): string | null {
  if (typeof rawDate !== 'string') {
    return null;
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
    return rawDate;
  }
  const ddmmyyyy = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(rawDate.trim());
  if (ddmmyyyy) {
    return `${ddmmyyyy[3]}-${ddmmyyyy[2]}-${ddmmyyyy[1]}`;
  }
  return null;
}

function parseDataGovRecord(raw: unknown): PriceRecord | null {
  if (raw === null || typeof raw !== 'object') {
    return null;
  }
  const rec = raw as Record<string, unknown>;
  const crop = typeof rec['commodity'] === 'string' ? normalizeCropId(rec['commodity']) : null;
  const mandi = typeof rec['market'] === 'string' ? normalizeMandiId(rec['market']) : null;
  const date = normalizeDataGovDate(rec['arrival_date']);
  const price = Number(rec['modal_price']);
  if (!crop || !mandi || !date || !Number.isFinite(price) || price <= 0) {
    return null;
  }
  return { date, mandi, crop, modalPricePerQuintal: price, arrivalsQuintals: 1000 };
}

/**
 * Fetches optional recent Agmarknet prices from data.gov.in with a 10s timeout and silent fallback.
 */
export async function fetchOptionalLivePrices(params: {
  apiKey: string;
  fetchFn?: typeof fetch;
  logger?: Logger;
}): Promise<PriceRecord[]> {
  if (!params.apiKey) {
    return [];
  }
  const fetchImpl = params.fetchFn ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const url = new URL(`https://api.data.gov.in/resource/${DATA_GOV_RESOURCE_ID}`);
    url.searchParams.set('api-key', params.apiKey);
    url.searchParams.set('format', 'json');
    url.searchParams.set('limit', '100');
    url.searchParams.set('filters[state]', 'Chhattisgarh');

    const res = await fetchImpl(url.toString(), { signal: controller.signal });
    if (!res.ok) {
      params.logger?.warn('live_price_fetch_failed', { status: res.status });
      return [];
    }
    const payload = (await res.json()) as { records?: unknown[] };
    if (!Array.isArray(payload.records)) {
      return [];
    }
    return payload.records
      .map((item) => parseDataGovRecord(item))
      .filter((item): item is PriceRecord => item !== null);
  } catch (err) {
    params.logger?.warn('live_price_fetch_error', {
      reason: err instanceof Error ? err.message : 'unknown',
    });
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function resolveCsvPath(explicitPath?: string): string {
  if (explicitPath) {
    return explicitPath;
  }
  const cwdCandidate = path.resolve(process.cwd(), 'data', 'prices.csv');
  if (fs.existsSync(cwdCandidate)) {
    return cwdCandidate;
  }
  const taskRoot = process.env['LAMBDA_TASK_ROOT'];
  if (taskRoot) {
    const lambdaCandidate = path.resolve(taskRoot, 'data', 'prices.csv');
    if (fs.existsSync(lambdaCandidate)) {
      return lambdaCandidate;
    }
  }
  return cwdCandidate;
}

/**
 * Loads prices once from CSV into memory and optionally merges live Agmarknet observations.
 */
export async function createCsvPriceRepository(
  options: {
    csvPath?: string;
    dataGovApiKey?: string;
    fetchFn?: typeof fetch;
    logger?: Logger;
  } = {},
): Promise<PriceRepository> {
  const resolvedPath = resolveCsvPath(options.csvPath);
  const csvContent = fs.readFileSync(resolvedPath, 'utf8');
  const baseRecords = parsePricesCsv(csvContent);
  const liveRecords = options.dataGovApiKey
    ? await fetchOptionalLivePrices({
        apiKey: options.dataGovApiKey,
        ...(options.fetchFn ? { fetchFn: options.fetchFn } : {}),
        ...(options.logger ? { logger: options.logger } : {}),
      })
    : [];

  const mergedByKey = new Map<string, PriceRecord>();
  for (const record of [...baseRecords, ...liveRecords]) {
    mergedByKey.set(`${record.crop}:${record.mandi}:${record.date}`, record);
  }
  return new InMemoryPriceRepository([...mergedByKey.values()]);
}
