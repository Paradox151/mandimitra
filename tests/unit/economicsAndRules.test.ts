import { describe, expect, it } from 'vitest';
import {
  bestHoldDay,
  compareMandis,
  computeSignals,
  forecastPrices,
  holdEconomics,
  ruleBasedAdvice,
  weatherRisk,
  type DailyWeatherPoint,
  type PriceSeriesPoint,
} from '../../src/analytics/index.js';

function makeStrongUptrendSeries(length = 16, base = 1000, step = 250): PriceSeriesPoint[] {
  const start = new Date('2026-08-24T00:00:00Z');
  return Array.from({ length }, (_, idx) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + idx * 7);
    return {
      date: d.toISOString().slice(0, 10),
      modalPricePerQuintal: base + idx * step,
      arrivalsQuintals: idx >= length - 4 ? 700 : 1200,
    };
  });
}

function makeMildWeather(days = 7): DailyWeatherPoint[] {
  return Array.from({ length: days }, (_, idx) => ({
    date: `2026-12-${String(8 + idx).padStart(2, '0')}`,
    precipitationSumMm: 0,
    tempMaxC: 30,
    tempMinC: 18,
    humidityMeanPercent: 55,
  }));
}

describe('weatherRisk, forecastPrices, holdEconomics, compareMandis, and ruleBasedAdvice', () => {
  it('handles missing weather and flags heat wave on tomato and heavy rain', () => {
    expect(weatherRisk([], 'onion').score).toBe(0);

    const extremeHeatTomato = weatherRisk(
      [
        {
          date: '2026-05-01',
          precipitationSumMm: 0,
          tempMaxC: 43,
          tempMinC: 29,
          humidityMeanPercent: 40,
        },
        {
          date: '2026-05-02',
          precipitationSumMm: 0,
          tempMaxC: 42,
          tempMinC: 28,
          humidityMeanPercent: 42,
        },
      ],
      'tomato',
    );
    expect(extremeHeatTomato.spoilageAlert).toBe(true);
    expect(extremeHeatTomato.flags).toContain('HEAT_WAVE_SPOILAGE');
    expect(extremeHeatTomato.score).toBeGreaterThanOrEqual(65);

    const rainyHumidOnion = weatherRisk(
      [
        {
          date: '2026-08-01',
          precipitationSumMm: 35,
          tempMaxC: 31,
          tempMinC: 24,
          humidityMeanPercent: 88,
        },
        {
          date: '2026-08-02',
          precipitationSumMm: 28,
          tempMaxC: 30,
          tempMinC: 24,
          humidityMeanPercent: 85,
        },
      ],
      'onion',
    );
    expect(rainyHumidOnion.supplyDisruption).toBe(true);
    expect(rainyHumidOnion.flags).toContain('HEAVY_RAIN_SUPPLY_RISK');
    expect(rainyHumidOnion.flags).toContain('HIGH_HUMIDITY_FUNGAL');
  });

  it('generates forecastPrices with valid bands and handles empty series', () => {
    const emptySignals = computeSignals({
      series: [],
      weatherForecast: [],
      weatherAvailable: false,
      inputs: {
        crop: 'onion',
        mandi: 'durg',
        quantityQuintals: 20,
        storage: 'UP_TO_2_WEEKS',
        language: 'en',
      },
      latestMandiPrices: [],
    });
    expect(emptySignals.forecast).toEqual([]);

    const series = makeStrongUptrendSeries();
    const forecast = forecastPrices(
      series,
      {
        crop: 'onion',
        arrivalPressure: {
          ratio: 0.7,
          recentAverage: 750,
          baselineAverage: 1200,
          pressure: 'LOW',
          priceBias: 'UPWARD',
        },
        weatherRisk: weatherRisk(makeMildWeather(), 'onion'),
        volatilityPercent: 5,
      },
      14,
    );
    expect(forecast).toHaveLength(14);
    for (const point of forecast) {
      expect(point.lowPrice).toBeLessThanOrEqual(point.predictedPrice);
      expect(point.predictedPrice).toBeLessThanOrEqual(point.highPrice);
    }
  });

  it('computes holdEconomics accurately including zero quantity and zero hold days', () => {
    const forecast = [
      { day: 5, date: '2026-12-12', predictedPrice: 2600, lowPrice: 2450, highPrice: 2750 },
    ];
    const zeroQty = holdEconomics({
      currentPrice: 2200,
      forecast,
      holdDays: 5,
      quantity: 0,
      storageCostPerQuintalPerDay: 3.5,
      spoilageRatePercentPerDay: 0.35,
    });
    expect(zeroQty.netGainInr).toBe(0);
    expect(zeroQty.storageCostInr).toBe(0);

    const zeroDays = holdEconomics({
      currentPrice: 2200,
      forecast,
      holdDays: 0,
      quantity: 20,
      storageCostPerQuintalPerDay: 3.5,
      spoilageRatePercentPerDay: 0.35,
    });
    expect(zeroDays.netGainInr).toBe(0);

    const fiveDays = holdEconomics({
      currentPrice: 2200,
      forecast,
      holdDays: 5,
      quantity: 20,
      storageCostPerQuintalPerDay: 3.5,
      spoilageRatePercentPerDay: 0.35,
    });
    expect(fiveDays.grossGainInr).toBe(8000);
    expect(fiveDays.storageCostInr).toBe(350);
    expect(fiveDays.spoilageLossInr).toBeGreaterThan(0);
    expect(fiveDays.netGainInr).toBeLessThan(fiveDays.grossGainInr);
    expect(fiveDays.netGainInr).toBeGreaterThan(6000);

    expect(
      bestHoldDay([
        { ...zeroDays, netGainInr: 0 },
        { ...fiveDays, netGainInr: -500 },
      ]).holdDays,
    ).toBe(0);
  });

  it('ranks nearby mandis by net price after transport costs', () => {
    const ranked = compareMandis(
      [
        { mandi: 'durg', pricePerQuintal: 2200 },
        { mandi: 'raipur', pricePerQuintal: 2350 },
        { mandi: 'bilaspur', pricePerQuintal: 2300 },
      ],
      { durg: 0, raipur: 45, bilaspur: 160 },
      0.5,
    );
    expect(ranked[0]?.mandi).toBe('raipur');
    expect(ranked[0]?.netPricePerQuintal).toBe(2327);
    expect(ranked[2]?.mandi).toBe('durg');
  });

  it('produces actionable HOLD, SELL_PARTIALLY, and SELL_NOW verdicts with valid voice scripts', () => {
    const strongUptrend = makeStrongUptrendSeries();
    const basePrices = [
      { mandi: 'durg' as const, pricePerQuintal: 4750 },
      { mandi: 'raipur' as const, pricePerQuintal: 4900 },
    ];

    const holdSignals = computeSignals({
      series: strongUptrend,
      weatherForecast: makeMildWeather(),
      weatherAvailable: true,
      inputs: {
        crop: 'onion',
        mandi: 'durg',
        quantityQuintals: 20,
        storage: 'UP_TO_1_MONTH',
        language: 'hi',
      },
      latestMandiPrices: basePrices,
    });
    const holdAdvice = ruleBasedAdvice(holdSignals, {
      crop: 'onion',
      mandi: 'durg',
      quantityQuintals: 20,
      storage: 'UP_TO_1_MONTH',
      language: 'hi',
    });
    expect(holdAdvice.verdict).toBe('HOLD');
    expect(holdAdvice.hold_days).toBeGreaterThan(0);
    expect(holdAdvice.reasoning.length).toBeGreaterThanOrEqual(3);
    expect(holdAdvice.voice_script.split(/\s+/).length).toBeLessThan(45);

    const partialAdvice = ruleBasedAdvice(
      computeSignals({
        series: strongUptrend,
        weatherForecast: makeMildWeather(),
        weatherAvailable: true,
        inputs: {
          crop: 'onion',
          mandi: 'durg',
          quantityQuintals: 20,
          storage: 'UP_TO_1_WEEK',
          language: 'en',
        },
        latestMandiPrices: basePrices,
      }),
      {
        crop: 'onion',
        mandi: 'durg',
        quantityQuintals: 20,
        storage: 'UP_TO_1_WEEK',
        language: 'en',
      },
    );
    expect(partialAdvice.verdict).toBe('SELL_PARTIALLY');
    expect(partialAdvice.sell_fraction_now).toBe(0.5);
    expect(partialAdvice.voice_script).not.toMatch(/[₹%]/);

    const sellNowNoStorage = ruleBasedAdvice(holdSignals, {
      crop: 'onion',
      mandi: 'durg',
      quantityQuintals: 20,
      storage: 'NONE',
      language: 'en',
    });
    expect(sellNowNoStorage.verdict).toBe('SELL_NOW');
    expect(sellNowNoStorage.hold_days).toBe(0);

    const heatWaveTomatoSignals = computeSignals({
      series: strongUptrend,
      weatherForecast: [
        {
          date: '2026-12-08',
          precipitationSumMm: 25,
          tempMaxC: 44,
          tempMinC: 30,
          humidityMeanPercent: 85,
        },
        {
          date: '2026-12-09',
          precipitationSumMm: 25,
          tempMaxC: 43,
          tempMinC: 29,
          humidityMeanPercent: 84,
        },
      ],
      weatherAvailable: true,
      inputs: {
        crop: 'tomato',
        mandi: 'durg',
        quantityQuintals: 20,
        storage: 'UP_TO_2_WEEKS',
        language: 'hi',
      },
      latestMandiPrices: basePrices,
    });
    const tomatoAdvice = ruleBasedAdvice(heatWaveTomatoSignals, {
      crop: 'tomato',
      mandi: 'durg',
      quantityQuintals: 20,
      storage: 'UP_TO_2_WEEKS',
      language: 'hi',
    });
    expect(tomatoAdvice.verdict).toBe('SELL_NOW');
    expect(tomatoAdvice.risks.some((r) => r.type === 'SPOILAGE')).toBe(true);
  });
});
