import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { generateSamplePricesCsv } from '../../scripts/generate-sample-data.js';
import { CROP_IDS, MANDI_IDS } from '../../src/analytics/cropConfig.js';
import {
  createCsvPriceRepository,
  InMemoryPriceRepository,
  parsePricesCsv,
} from '../../src/services/prices.js';

describe('sample dataset and PriceRepository', () => {
  it('generates deterministic CSV data under 250 KB', () => {
    const first = generateSamplePricesCsv(42);
    const second = generateSamplePricesCsv(42);
    expect(first).toBe(second);

    const csvPath = path.resolve(process.cwd(), 'data', 'prices.csv');
    const stat = fs.statSync(csvPath);
    expect(stat.size).toBeGreaterThan(10_000);
    expect(stat.size).toBeLessThan(250 * 1024);
  });

  it('loads all 8 crops across 5 mandis from bundled data/prices.csv', async () => {
    const repo = await createCsvPriceRepository();
    for (const crop of CROP_IDS) {
      const latest = await repo.getLatestPricesByCrop(crop);
      expect(latest).toHaveLength(MANDI_IDS.length);
      for (const mandi of MANDI_IDS) {
        const series = await repo.getSeries(crop, mandi);
        expect(series.length).toBeGreaterThanOrEqual(150);
      }
    }
  });

  it('parses aliases and skips malformed CSV rows safely', () => {
    const csv = [
      'date,mandi,crop,modal_price_per_quintal,arrivals_quintals',
      '2026-12-07,Durg (Bhilai-Durg),Pyaz,2400,1100',
      'bad-date,durg,onion,2400,1100',
      '2026-12-01,durg,onion,-5,100',
      '2026-11-30,Raipur,Onion,2500,1300',
    ].join('\n');

    const records = parsePricesCsv(csv);
    expect(records).toHaveLength(2);
    expect(records[0]?.date).toBe('2026-11-30');
    expect(records[1]?.crop).toBe('onion');
    expect(records[1]?.mandi).toBe('durg');

    const repo = new InMemoryPriceRepository(records);
    return expect(repo.getSeries('onion', 'durg')).resolves.toHaveLength(1);
  });

  it('merges live data.gov.in prices when available and silently falls back on error', async () => {
    const csvPath = path.resolve(process.cwd(), 'data', 'prices.csv');
    const okFetch = async (): Promise<Response> =>
      new Response(
        JSON.stringify({
          records: [
            {
              commodity: 'Onion',
              market: 'Durg',
              arrival_date: '09/12/2026',
              modal_price: '2890',
            },
          ],
        }),
        { status: 200 },
      );

    const repoWithLive = await createCsvPriceRepository({
      csvPath,
      dataGovApiKey: 'demo-key',
      fetchFn: okFetch,
    });
    const seriesWithLive = await repoWithLive.getSeries('onion', 'durg');
    expect(seriesWithLive[seriesWithLive.length - 1]?.modalPricePerQuintal).toBe(2890);

    const failingFetch = async (): Promise<Response> => {
      throw new Error('network down');
    };
    const repoFallback = await createCsvPriceRepository({
      csvPath,
      dataGovApiKey: 'demo-key',
      fetchFn: failingFetch,
    });
    const fallbackSeries = await repoFallback.getSeries('onion', 'durg');
    expect(fallbackSeries.length).toBeGreaterThanOrEqual(150);
  });
});
