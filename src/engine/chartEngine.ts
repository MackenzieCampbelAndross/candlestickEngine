export type Timeframe = '1m' | '5m' | '15m' | '1h' | '1d';
export type ChartTool = 'pan' | 'trendline';

export interface OHLCVBar {
  time: number; // Unix ms
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface IndicatorConfig {
  ema20: boolean;
  ema50: boolean;
  bollinger: boolean;
  rsi: boolean;
  volume: boolean;
}

export interface Trendline {
  id: string;
  startIndex: number;
  startPrice: number;
  endIndex: number;
  endPrice: number;
}

export interface TelemetrySnapshot {
  fps: number;
  frameTimeMs: number;
  totalBars: number;
  visibleBars: number;
  renderedBars: number;
  downsampled: boolean;
}

export interface CrosshairReadout {
  barIndex: number;
  bar: OHLCVBar | null;
  ema20?: number;
  ema50?: number;
  bbUpper?: number;
  bbMiddle?: number;
  bbLower?: number;
  rsi?: number;
  cursorPrice: number;
}

const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '1d': 86_400_000,
};

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates deterministic high-density OHLCV bars (100,000+ bars) in < 35ms.
 */
export function generateSyntheticOHLCV(
  count = 120_000,
  timeframe: Timeframe = '1m',
  seed = 1337
): OHLCVBar[] {
  const rand = mulberry32(seed);
  const stepMs = TIMEFRAME_MS[timeframe];
  const endTime = Date.UTC(2026, 11, 5, 16, 0, 0);
  const startTime = endTime - count * stepMs;

  const bars = new Array<OHLCVBar>(count);
  let price = 148.5;
  let regimeVol = 0.0018;

  for (let i = 0; i < count; i++) {
    if (i % 1200 === 0) {
      regimeVol = 0.001 + rand() * 0.0028;
    }
    const drift = (rand() - 0.498) * regimeVol * price;
    const open = price;
    const close = Math.max(1.0, open + drift);
    const wickUp = Math.abs(rand() * regimeVol * price * 1.15);
    const wickDown = Math.abs(rand() * regimeVol * price * 1.15);
    const high = Math.max(open, close) + wickUp;
    const low = Math.max(0.5, Math.min(open, close) - wickDown);
    const volSpike = rand() > 0.96 ? 3.5 : 1.0;
    const volume = Math.round((800 + rand() * 4200) * volSpike * (1 + Math.abs(drift) / Math.max(1, open) * 40));

    bars[i] = {
      time: startTime + i * stepMs,
      open,
      high,
      low,
      close,
      volume,
    };
    price = close;
  }

  return bars;
}

/**
 * Parses CSV with columns: time/date/timestamp, open, high, low, close, volume
 */
export function parseOHLCVCSV(csvText: string): { bars: OHLCVBar[]; error?: string } {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { bars: [], error: 'CSV must include a header row and at least one OHLCV bar.' };
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase().replace(/['"]/g, ''));
  const idxTime = headers.findIndex((h) => ['time', 'date', 'timestamp', 'datetime'].includes(h));
  const idxOpen = headers.findIndex((h) => h === 'open' || h === 'o');
  const idxHigh = headers.findIndex((h) => h === 'high' || h === 'h');
  const idxLow = headers.findIndex((h) => h === 'low' || h === 'l');
  const idxClose = headers.findIndex((h) => h === 'close' || h === 'c');
  const idxVol = headers.findIndex((h) => h === 'volume' || h === 'vol' || h === 'v');

  if (idxTime === -1 || idxOpen === -1 || idxHigh === -1 || idxLow === -1 || idxClose === -1) {
    return {
      bars: [],
      error: 'Missing required CSV columns: time/date, open, high, low, close (optional: volume).',
    };
  }

  const bars: OHLCVBar[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim().replace(/['"]/g, ''));
    const rawTime = cols[idxTime];
    let timeMs = Number(rawTime);
    if (!Number.isFinite(timeMs)) {
      timeMs = Date.parse(rawTime);
    } else if (timeMs < 10_000_000_000) {
      // Seconds -> ms
      timeMs *= 1000;
    }

    const open = Number(cols[idxOpen]);
    const high = Number(cols[idxHigh]);
    const low = Number(cols[idxLow]);
    const close = Number(cols[idxClose]);
    const volume = idxVol !== -1 && cols[idxVol] ? Number(cols[idxVol]) : 0;

    if (
      !Number.isFinite(timeMs) ||
      !Number.isFinite(open) ||
      !Number.isFinite(high) ||
      !Number.isFinite(low) ||
      !Number.isFinite(close)
    ) {
      continue;
    }

    bars.push({
      time: timeMs,
      open,
      high,
      low,
      close,
      volume: Number.isFinite(volume) ? volume : 0,
    });
  }

  bars.sort((a, b) => a.time - b.time);
  if (bars.length === 0) {
    return { bars: [], error: 'No valid OHLCV rows could be parsed from the CSV file.' };
  }
  return { bars };
}

export function computeEMA(closes: Float64Array<ArrayBufferLike>, period: number): Float64Array<ArrayBufferLike> {
  const n = closes.length;
  const out = new Float64Array(n);
  out.fill(NaN);
  if (n < period) return out;

  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += closes[i];
  }
  let ema = sum / period;
  out[period - 1] = ema;

  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    ema = closes[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

export function computeBollingerBands(
  closes: Float64Array<ArrayBufferLike>,
  period = 20,
  mult = 2
): {
  upper: Float64Array<ArrayBufferLike>;
  middle: Float64Array<ArrayBufferLike>;
  lower: Float64Array<ArrayBufferLike>;
} {
  const n = closes.length;
  const upper = new Float64Array(n).fill(NaN);
  const middle = new Float64Array(n).fill(NaN);
  const lower = new Float64Array(n).fill(NaN);
  if (n < period) return { upper, middle, lower };

  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    const v = closes[i];
    sum += v;
    sumSq += v * v;
    if (i >= period) {
      const old = closes[i - period];
      sum -= old;
      sumSq -= old * old;
    }
    if (i >= period - 1) {
      const mean = sum / period;
      const variance = Math.max(0, sumSq / period - mean * mean);
      const std = Math.sqrt(variance);
      middle[i] = mean;
      upper[i] = mean + mult * std;
      lower[i] = mean - mult * std;
    }
  }

  return { upper, middle, lower };
}

export function computeRSI(closes: Float64Array<ArrayBufferLike>, period = 14): Float64Array<ArrayBufferLike> {
  const n = closes.length;
  const rsi = new Float64Array(n).fill(NaN);
  if (n <= period) return rsi;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  rsi[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < n; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    rsi[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }

  return rsi;
}

/**
 * Largest-Triangle-Three-Buckets (LTTB) downsampling for continuous indicator series.
 */
export function lttbDownsample(
  series: Float64Array<ArrayBufferLike>,
  startIdx: number,
  endIdx: number,
  threshold: number
): Array<{ index: number; value: number }> {
  const len = endIdx - startIdx + 1;
  if (len <= 0) return [];
  if (threshold >= len || threshold < 3) {
    const pts: Array<{ index: number; value: number }> = [];
    for (let i = startIdx; i <= endIdx; i++) {
      const v = series[i];
      if (!Number.isNaN(v)) pts.push({ index: i, value: v });
    }
    return pts;
  }

  const sampled: Array<{ index: number; value: number }> = [];
  let a = startIdx;
  while (a <= endIdx && Number.isNaN(series[a])) a++;
  if (a > endIdx) return [];

  sampled.push({ index: a, value: series[a] });

  const remaining = endIdx - a;
  const bucketSize = (remaining - 1) / (threshold - 2);

  for (let i = 0; i < threshold - 2; i++) {
    const avgRangeStart = Math.floor((i + 1) * bucketSize) + a + 1;
    const avgRangeEnd = Math.min(endIdx + 1, Math.floor((i + 2) * bucketSize) + a + 1);

    let avgX = 0;
    let avgY = 0;
    let avgCount = 0;
    for (let j = avgRangeStart; j < avgRangeEnd; j++) {
      const v = series[j];
      if (!Number.isNaN(v)) {
        avgX += j;
        avgY += v;
        avgCount++;
      }
    }
    if (avgCount > 0) {
      avgX /= avgCount;
      avgY /= avgCount;
    } else {
      avgX = avgRangeStart;
      avgY = series[a];
    }

    const rangeOffs = Math.floor(i * bucketSize) + a + 1;
    const rangeTo = Math.min(endIdx, Math.floor((i + 1) * bucketSize) + a + 1);

    const pointAX = a;
    const pointAY = series[a];
    let maxArea = -1;
    let nextA = rangeOffs;

    for (let j = rangeOffs; j < rangeTo; j++) {
      const val = series[j];
      if (Number.isNaN(val)) continue;
      const area = Math.abs(
        (pointAX - avgX) * (val - pointAY) - (pointAX - j) * (avgY - pointAY)
      );
      if (area > maxArea) {
        maxArea = area;
        nextA = j;
      }
    }

    if (!Number.isNaN(series[nextA])) {
      sampled.push({ index: nextA, value: series[nextA] });
      a = nextA;
    }
  }

  let last = endIdx;
  while (last > a && Number.isNaN(series[last])) last--;
  if (last > a && !Number.isNaN(series[last])) {
    sampled.push({ index: last, value: series[last] });
  }

  return sampled;
}

interface BucketCandle {
  startIndex: number;
  endIndex: number;
  midIndex: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export class CandlestickChartEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bars: OHLCVBar[] = [];
  private closes: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private ema20: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private ema50: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private bbUpper: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private bbMiddle: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private bbLower: Float64Array<ArrayBufferLike> = new Float64Array(0);
  private rsi14: Float64Array<ArrayBufferLike> = new Float64Array(0);

  private indicators: IndicatorConfig = {
    ema20: true,
    ema50: true,
    bollinger: false,
    rsi: true,
    volume: true,
  };

  private tool: ChartTool = 'pan';
  private trendlines: Trendline[] = [];
  private draftTrendline: { startIndex: number; startPrice: number; endIndex: number; endPrice: number } | null = null;

  // Viewport in bar-index coordinates (float for smooth zoom/pan)
  private viewStart = 0;
  private viewEnd = 200;

  // Canvas logical dimensions
  private width = 800;
  private height = 500;
  private dpr = 1;
  private readonly rightAxisW = 68;
  private readonly bottomAxisH = 26;

  // Interaction state
  private isDragging = false;
  private dragStartX = 0;
  private dragStartViewStart = 0;
  private dragStartViewEnd = 0;
  private mouseX = -1;
  private mouseY = -1;

  // Render loop & telemetry
  private rafId: number | null = null;
  private needsRedraw = true;
  private frameCount = 0;
  private fpsAccumMs = 0;
  private lastLoopTs = performance.now();
  private currentFps = 60;
  private lastFrameTimeMs = 0;

  private resizeObserver: ResizeObserver;
  private onCrosshairMove?: (readout: CrosshairReadout) => void;
  private onTelemetry?: (telemetry: TelemetrySnapshot) => void;
  private onTrendlinesChange?: (count: number) => void;

  constructor(
    canvas: HTMLCanvasElement,
    callbacks?: {
      onCrosshairMove?: (readout: CrosshairReadout) => void;
      onTelemetry?: (telemetry: TelemetrySnapshot) => void;
      onTrendlinesChange?: (count: number) => void;
    }
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas context unavailable');
    this.ctx = ctx;

    this.onCrosshairMove = callbacks?.onCrosshairMove;
    this.onTelemetry = callbacks?.onTelemetry;
    this.onTrendlinesChange = callbacks?.onTrendlinesChange;

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(canvas);
    this.handleResize();

    this.attachEvents();
    this.startLoop();
  }

  public setData(bars: OHLCVBar[]): void {
    this.bars = bars;
    const n = bars.length;
    this.closes = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      this.closes[i] = bars[i].close;
    }

    this.ema20 = computeEMA(this.closes, 20);
    this.ema50 = computeEMA(this.closes, 50);
    const bb = computeBollingerBands(this.closes, 20, 2);
    this.bbUpper = bb.upper;
    this.bbMiddle = bb.middle;
    this.bbLower = bb.lower;
    this.rsi14 = computeRSI(this.closes, 14);

    this.trendlines = [];
    this.draftTrendline = null;
    this.onTrendlinesChange?.(0);

    this.resetZoom();
    this.needsRedraw = true;
  }

  public setIndicators(config: IndicatorConfig): void {
    this.indicators = { ...config };
    this.needsRedraw = true;
  }

  public setTool(tool: ChartTool): void {
    this.tool = tool;
    this.draftTrendline = null;
    this.canvas.style.cursor = tool === 'trendline' ? 'crosshair' : 'grab';
    this.needsRedraw = true;
  }

  public clearTrendlines(): void {
    this.trendlines = [];
    this.draftTrendline = null;
    this.onTrendlinesChange?.(0);
    this.needsRedraw = true;
  }

  public resetZoom(): void {
    const n = this.bars.length;
    if (n === 0) {
      this.viewStart = 0;
      this.viewEnd = 100;
    } else {
      const span = Math.min(n, 240);
      this.viewEnd = n - 1;
      this.viewStart = Math.max(0, this.viewEnd - span + 1);
    }
    this.needsRedraw = true;
  }

  public zoomFullHistory(): void {
    if (this.bars.length === 0) return;
    this.viewStart = 0;
    this.viewEnd = this.bars.length - 1;
    this.needsRedraw = true;
  }

  public destroy(): void {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.detachEvents();
  }

  private handleResize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(200, Math.floor(rect.width));
    this.height = Math.max(200, Math.floor(rect.height));
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.needsRedraw = true;
  }

  private getPlotLayout() {
    const plotW = Math.max(50, this.width - this.rightAxisW);
    const totalPlotH = Math.max(80, this.height - this.bottomAxisH);
    const rsiEnabled = this.indicators.rsi;
    const priceH = rsiEnabled ? Math.floor(totalPlotH * 0.72) : totalPlotH;
    const rsiTop = rsiEnabled ? priceH + 8 : totalPlotH;
    const rsiH = rsiEnabled ? Math.max(40, totalPlotH - rsiTop) : 0;
    return { plotW, totalPlotH, priceH, rsiTop, rsiH };
  }

  private xToIndex(x: number, plotW: number): number {
    const span = Math.max(1, this.viewEnd - this.viewStart);
    return this.viewStart + (x / plotW) * span;
  }

  private indexToX(idx: number, plotW: number): number {
    const span = Math.max(1, this.viewEnd - this.viewStart);
    return ((idx - this.viewStart) / span) * plotW;
  }

  private computePriceRange(startIdx: number, endIdx: number): { minP: number; maxP: number } {
    let minP = Infinity;
    let maxP = -Infinity;

    for (let i = startIdx; i <= endIdx; i++) {
      const b = this.bars[i];
      if (b.low < minP) minP = b.low;
      if (b.high > maxP) maxP = b.high;
      if (this.indicators.bollinger) {
        const u = this.bbUpper[i];
        const l = this.bbLower[i];
        if (!Number.isNaN(u) && u > maxP) maxP = u;
        if (!Number.isNaN(l) && l < minP) minP = l;
      }
    }

    if (!Number.isFinite(minP) || !Number.isFinite(maxP) || minP === maxP) {
      return { minP: 0, maxP: 100 };
    }
    const pad = (maxP - minP) * 0.08;
    return { minP: Math.max(0, minP - pad), maxP: maxP + pad };
  }

  private handleMouseDown = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const { plotW, priceH } = this.getPlotLayout();

    if (x > plotW) return;

    if (this.tool === 'trendline') {
      const startIdx = Math.max(0, Math.min(this.bars.length - 1, Math.floor(this.viewStart)));
      const endIdx = Math.max(0, Math.min(this.bars.length - 1, Math.ceil(this.viewEnd)));
      const { minP, maxP } = this.computePriceRange(startIdx, endIdx);
      const price = maxP - (Math.min(y, priceH) / priceH) * (maxP - minP);
      const barIdx = this.xToIndex(x, plotW);

      if (!this.draftTrendline) {
        this.draftTrendline = {
          startIndex: barIdx,
          startPrice: price,
          endIndex: barIdx,
          endPrice: price,
        };
      } else {
        this.trendlines.push({
          id: `TL-${Date.now()}`,
          startIndex: this.draftTrendline.startIndex,
          startPrice: this.draftTrendline.startPrice,
          endIndex: barIdx,
          endPrice: price,
        });
        this.draftTrendline = null;
        this.onTrendlinesChange?.(this.trendlines.length);
      }
      this.needsRedraw = true;
      return;
    }

    this.isDragging = true;
    this.dragStartX = x;
    this.dragStartViewStart = this.viewStart;
    this.dragStartViewEnd = this.viewEnd;
    this.canvas.style.cursor = 'grabbing';
  };

  private handleMouseMove = (e: MouseEvent) => {
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    this.mouseX = x;
    this.mouseY = y;

    const { plotW, priceH } = this.getPlotLayout();

    if (this.isDragging && this.tool === 'pan') {
      const dx = x - this.dragStartX;
      const span = this.dragStartViewEnd - this.dragStartViewStart;
      const barShift = -(dx / plotW) * span;
      let nextStart = this.dragStartViewStart + barShift;
      let nextEnd = this.dragStartViewEnd + barShift;

      const maxIdx = Math.max(0, this.bars.length - 1);
      if (nextStart < 0) {
        nextEnd -= nextStart;
        nextStart = 0;
      }
      if (nextEnd > maxIdx) {
        const over = nextEnd - maxIdx;
        nextStart = Math.max(0, nextStart - over);
        nextEnd = maxIdx;
      }

      this.viewStart = nextStart;
      this.viewEnd = nextEnd;
    }

    if (this.tool === 'trendline' && this.draftTrendline && this.bars.length > 0) {
      const startIdx = Math.max(0, Math.min(this.bars.length - 1, Math.floor(this.viewStart)));
      const endIdx = Math.max(0, Math.min(this.bars.length - 1, Math.ceil(this.viewEnd)));
      const { minP, maxP } = this.computePriceRange(startIdx, endIdx);
      const price = maxP - (Math.min(Math.max(0, y), priceH) / priceH) * (maxP - minP);
      this.draftTrendline.endIndex = this.xToIndex(Math.min(x, plotW), plotW);
      this.draftTrendline.endPrice = price;
    }

    this.emitCrosshair();
    this.needsRedraw = true;
  };

  private handleMouseUp = () => {
    if (this.isDragging) {
      this.isDragging = false;
      this.canvas.style.cursor = this.tool === 'trendline' ? 'crosshair' : 'grab';
    }
  };

  private handleMouseLeave = () => {
    this.isDragging = false;
    this.mouseX = -1;
    this.mouseY = -1;
    this.canvas.style.cursor = this.tool === 'trendline' ? 'crosshair' : 'grab';
    this.needsRedraw = true;
  };

  private handleWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (this.bars.length === 0) return;

    const rect = this.canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width - this.rightAxisW, e.clientX - rect.left));
    const { plotW } = this.getPlotLayout();

    const anchorRatio = x / plotW;
    const currentSpan = this.viewEnd - this.viewStart;
    const anchorIndex = this.viewStart + anchorRatio * currentSpan;

    const zoomFactor = e.deltaY > 0 ? 1.16 : 0.86;
    const minSpan = 15;
    const maxSpan = Math.max(minSpan, this.bars.length - 1);
    const nextSpan = Math.max(minSpan, Math.min(maxSpan, currentSpan * zoomFactor));

    let nextStart = anchorIndex - anchorRatio * nextSpan;
    let nextEnd = nextStart + nextSpan;

    const maxIdx = this.bars.length - 1;
    if (nextStart < 0) {
      nextEnd -= nextStart;
      nextStart = 0;
    }
    if (nextEnd > maxIdx) {
      const over = nextEnd - maxIdx;
      nextStart = Math.max(0, nextStart - over);
      nextEnd = maxIdx;
    }

    this.viewStart = nextStart;
    this.viewEnd = nextEnd;
    this.emitCrosshair();
    this.needsRedraw = true;
  };

  private attachEvents(): void {
    this.canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    this.canvas.addEventListener('mouseleave', this.handleMouseLeave);
    this.canvas.addEventListener('wheel', this.handleWheel, { passive: false });
  }

  private detachEvents(): void {
    this.canvas.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    this.canvas.removeEventListener('mouseleave', this.handleMouseLeave);
    this.canvas.removeEventListener('wheel', this.handleWheel);
  }

  private emitCrosshair(): void {
    if (!this.onCrosshairMove || this.bars.length === 0) return;
    const { plotW, priceH } = this.getPlotLayout();
    const startIdx = Math.max(0, Math.min(this.bars.length - 1, Math.floor(this.viewStart)));
    const endIdx = Math.max(0, Math.min(this.bars.length - 1, Math.ceil(this.viewEnd)));

    let barIdx = endIdx;
    let cursorPrice = this.bars[endIdx].close;

    if (this.mouseX >= 0 && this.mouseX <= plotW) {
      barIdx = Math.max(
        0,
        Math.min(this.bars.length - 1, Math.round(this.xToIndex(this.mouseX, plotW)))
      );
      const { minP, maxP } = this.computePriceRange(startIdx, endIdx);
      cursorPrice = maxP - (Math.min(Math.max(0, this.mouseY), priceH) / priceH) * (maxP - minP);
    }

    this.onCrosshairMove({
      barIndex: barIdx,
      bar: this.bars[barIdx],
      ema20: Number.isNaN(this.ema20[barIdx]) ? undefined : this.ema20[barIdx],
      ema50: Number.isNaN(this.ema50[barIdx]) ? undefined : this.ema50[barIdx],
      bbUpper: Number.isNaN(this.bbUpper[barIdx]) ? undefined : this.bbUpper[barIdx],
      bbMiddle: Number.isNaN(this.bbMiddle[barIdx]) ? undefined : this.bbMiddle[barIdx],
      bbLower: Number.isNaN(this.bbLower[barIdx]) ? undefined : this.bbLower[barIdx],
      rsi: Number.isNaN(this.rsi14[barIdx]) ? undefined : this.rsi14[barIdx],
      cursorPrice,
    });
  }

  private startLoop(): void {
    const tick = (now: number) => {
      const dt = now - this.lastLoopTs;
      this.lastLoopTs = now;

      this.frameCount++;
      this.fpsAccumMs += dt;
      if (this.fpsAccumMs >= 400) {
        this.currentFps = Math.round((this.frameCount * 1000) / this.fpsAccumMs);
        this.frameCount = 0;
        this.fpsAccumMs = 0;
      }

      if (this.needsRedraw) {
        const t0 = performance.now();
        const stats = this.render();
        this.lastFrameTimeMs = performance.now() - t0;
        this.needsRedraw = false;

        this.onTelemetry?.({
          fps: this.currentFps,
          frameTimeMs: this.lastFrameTimeMs,
          totalBars: this.bars.length,
          visibleBars: stats.visibleBars,
          renderedBars: stats.renderedBars,
          downsampled: stats.downsampled,
        });
      }

      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private render(): { visibleBars: number; renderedBars: number; downsampled: boolean } {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    // Clear canvas
    ctx.fillStyle = '#090c10';
    ctx.fillRect(0, 0, this.width, this.height);

    if (this.bars.length === 0) {
      ctx.fillStyle = '#64748b';
      ctx.font = '13px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('No OHLCV bars loaded', this.width / 2, this.height / 2);
      ctx.restore();
      return { visibleBars: 0, renderedBars: 0, downsampled: false };
    }

    const { plotW, totalPlotH, priceH, rsiTop, rsiH } = this.getPlotLayout();
    const startIdx = Math.max(0, Math.floor(this.viewStart));
    const endIdx = Math.min(this.bars.length - 1, Math.ceil(this.viewEnd));
    const visibleBars = Math.max(1, endIdx - startIdx + 1);

    const { minP, maxP } = this.computePriceRange(startIdx, endIdx);
    const priceToY = (p: number) => priceH - ((p - minP) / Math.max(1e-9, maxP - minP)) * priceH;

    // Grid lines (price)
    ctx.strokeStyle = '#151c27';
    ctx.lineWidth = 1;
    const priceGridSteps = 6;
    ctx.beginPath();
    for (let g = 0; g <= priceGridSteps; g++) {
      const y = Math.round((g / priceGridSteps) * priceH) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(plotW, y);
    }
    // Vertical grid lines
    const timeGridSteps = 6;
    for (let g = 1; g < timeGridSteps; g++) {
      const x = Math.round((g / timeGridSteps) * plotW) + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, totalPlotH);
    }
    ctx.stroke();

    // Clip to main price pane
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, priceH);
    ctx.clip();

    // OHLC Bucket Downsampling when visibleBars exceeds ~75% of pixel width
    const maxBuckets = Math.max(80, Math.floor(plotW * 0.75));
    const downsampled = visibleBars > maxBuckets;
    const buckets: BucketCandle[] = [];

    if (!downsampled) {
      for (let i = startIdx; i <= endIdx; i++) {
        const b = this.bars[i];
        buckets.push({
          startIndex: i,
          endIndex: i,
          midIndex: i,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
          volume: b.volume,
        });
      }
    } else {
      const step = visibleBars / maxBuckets;
      for (let bIdx = 0; bIdx < maxBuckets; bIdx++) {
        const s = startIdx + Math.floor(bIdx * step);
        const e = Math.min(endIdx, startIdx + Math.floor((bIdx + 1) * step) - 1);
        if (s > e) continue;
        const first = this.bars[s];
        const last = this.bars[e];
        let hi = -Infinity;
        let lo = Infinity;
        let vol = 0;
        for (let k = s; k <= e; k++) {
          const bar = this.bars[k];
          if (bar.high > hi) hi = bar.high;
          if (bar.low < lo) lo = bar.low;
          vol += bar.volume;
        }
        buckets.push({
          startIndex: s,
          endIndex: e,
          midIndex: (s + e) * 0.5,
          open: first.open,
          high: hi,
          low: lo,
          close: last.close,
          volume: vol,
        });
      }
    }

    // Volume bars (bottom 18% of price pane)
    if (this.indicators.volume && buckets.length > 0) {
      let maxVol = 1;
      for (const bk of buckets) {
        if (bk.volume > maxVol) maxVol = bk.volume;
      }
      const volMaxH = priceH * 0.18;
      const barPxW = Math.max(1, (plotW / buckets.length) * 0.68);
      for (const bk of buckets) {
        const x = this.indexToX(bk.midIndex, plotW);
        const h = (bk.volume / maxVol) * volMaxH;
        ctx.fillStyle = bk.close >= bk.open ? 'rgba(16, 185, 129, 0.22)' : 'rgba(239, 68, 68, 0.22)';
        ctx.fillRect(x - barPxW * 0.5, priceH - h, barPxW, h);
      }
    }

    // Bollinger Bands fill & lines
    if (this.indicators.bollinger) {
      const upperPts = lttbDownsample(this.bbUpper, startIdx, endIdx, maxBuckets);
      const lowerPts = lttbDownsample(this.bbLower, startIdx, endIdx, maxBuckets);
      const midPts = lttbDownsample(this.bbMiddle, startIdx, endIdx, maxBuckets);

      if (upperPts.length > 1 && lowerPts.length > 1) {
        ctx.fillStyle = 'rgba(139, 92, 246, 0.08)';
        ctx.beginPath();
        ctx.moveTo(this.indexToX(upperPts[0].index, plotW), priceToY(upperPts[0].value));
        for (let i = 1; i < upperPts.length; i++) {
          ctx.lineTo(this.indexToX(upperPts[i].index, plotW), priceToY(upperPts[i].value));
        }
        for (let i = lowerPts.length - 1; i >= 0; i--) {
          ctx.lineTo(this.indexToX(lowerPts[i].index, plotW), priceToY(lowerPts[i].value));
        }
        ctx.closePath();
        ctx.fill();

        this.drawLineSeries(ctx, upperPts, plotW, priceToY, '#8b5cf6', 1);
        this.drawLineSeries(ctx, midPts, plotW, priceToY, 'rgba(139, 92, 246, 0.55)', 1);
        this.drawLineSeries(ctx, lowerPts, plotW, priceToY, '#8b5cf6', 1);
      }
    }

    // Candlesticks
    const candleW = Math.max(1.2, Math.min(14, (plotW / Math.max(1, buckets.length)) * 0.68));
    for (const bk of buckets) {
      const x = this.indexToX(bk.midIndex, plotW);
      const yOpen = priceToY(bk.open);
      const yClose = priceToY(bk.close);
      const yHigh = priceToY(bk.high);
      const yLow = priceToY(bk.low);
      const isBull = bk.close >= bk.open;
      const color = isBull ? '#10b981' : '#ef4444';

      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yHigh);
      ctx.lineTo(Math.round(x) + 0.5, yLow);
      ctx.stroke();

      ctx.fillStyle = color;
      const bodyTop = Math.min(yOpen, yClose);
      const bodyH = Math.max(1, Math.abs(yClose - yOpen));
      ctx.fillRect(x - candleW * 0.5, bodyTop, candleW, bodyH);
    }

    // EMA 20 & EMA 50
    if (this.indicators.ema20) {
      const pts = lttbDownsample(this.ema20, startIdx, endIdx, maxBuckets);
      this.drawLineSeries(ctx, pts, plotW, priceToY, '#38bdf8', 1.5);
    }
    if (this.indicators.ema50) {
      const pts = lttbDownsample(this.ema50, startIdx, endIdx, maxBuckets);
      this.drawLineSeries(ctx, pts, plotW, priceToY, '#f59e0b', 1.5);
    }

    // Committed Trendlines & Draft Trendline
    for (const tl of this.trendlines) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1.75;
      ctx.beginPath();
      ctx.moveTo(this.indexToX(tl.startIndex, plotW), priceToY(tl.startPrice));
      ctx.lineTo(this.indexToX(tl.endIndex, plotW), priceToY(tl.endPrice));
      ctx.stroke();

      // Anchor dots
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(this.indexToX(tl.startIndex, plotW), priceToY(tl.startPrice), 3, 0, Math.PI * 2);
      ctx.arc(this.indexToX(tl.endIndex, plotW), priceToY(tl.endPrice), 3, 0, Math.PI * 2);
      ctx.fill();
    }

    if (this.draftTrendline) {
      ctx.save();
      ctx.strokeStyle = '#7dd3fc';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(
        this.indexToX(this.draftTrendline.startIndex, plotW),
        priceToY(this.draftTrendline.startPrice)
      );
      ctx.lineTo(
        this.indexToX(this.draftTrendline.endIndex, plotW),
        priceToY(this.draftTrendline.endPrice)
      );
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore(); // end price pane clip

    // RSI Sub-pane
    if (this.indicators.rsi && rsiH > 20) {
      ctx.strokeStyle = '#1e2736';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, rsiTop - 4);
      ctx.lineTo(plotW, rsiTop - 4);
      ctx.stroke();

      const rsiToY = (r: number) => rsiTop + rsiH - (r / 100) * rsiH;

      // 70 / 30 reference band
      ctx.fillStyle = 'rgba(6, 182, 212, 0.05)';
      ctx.fillRect(0, rsiToY(70), plotW, rsiToY(30) - rsiToY(70));

      ctx.strokeStyle = '#263144';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(0, rsiToY(70));
      ctx.lineTo(plotW, rsiToY(70));
      ctx.moveTo(0, rsiToY(30));
      ctx.lineTo(plotW, rsiToY(30));
      ctx.stroke();
      ctx.setLineDash([]);

      const rsiPts = lttbDownsample(this.rsi14, startIdx, endIdx, maxBuckets);
      this.drawLineSeries(ctx, rsiPts, plotW, rsiToY, '#06b6d4', 1.4);

      // RSI right axis labels
      ctx.fillStyle = '#64748b';
      ctx.font = '10px JetBrains Mono, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('70', plotW + 8, rsiToY(70) + 3);
      ctx.fillText('30', plotW + 8, rsiToY(30) + 3);
      ctx.fillStyle = '#06b6d4';
      ctx.fillText('RSI(14)', 8, rsiTop + 12);
    }

    // Right Price Axis
    ctx.fillStyle = '#0c1017';
    ctx.fillRect(plotW, 0, this.rightAxisW, totalPlotH);
    ctx.strokeStyle = '#1e2736';
    ctx.beginPath();
    ctx.moveTo(plotW + 0.5, 0);
    ctx.lineTo(plotW + 0.5, totalPlotH);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '11px JetBrains Mono, monospace';
    ctx.textAlign = 'left';
    for (let g = 0; g <= priceGridSteps; g++) {
      const y = (g / priceGridSteps) * priceH;
      const p = maxP - (g / priceGridSteps) * (maxP - minP);
      if (y > 8 && y < priceH - 6) {
        ctx.fillText(p.toFixed(2), plotW + 8, y + 3);
      }
    }

    // Bottom Time Axis
    ctx.fillStyle = '#0c1017';
    ctx.fillRect(0, totalPlotH, this.width, this.bottomAxisH);
    ctx.strokeStyle = '#1e2736';
    ctx.beginPath();
    ctx.moveTo(0, totalPlotH + 0.5);
    ctx.lineTo(this.width, totalPlotH + 0.5);
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.textAlign = 'center';
    for (let g = 1; g < timeGridSteps; g++) {
      const x = (g / timeGridSteps) * plotW;
      const idx = Math.max(0, Math.min(this.bars.length - 1, Math.round(this.xToIndex(x, plotW))));
      const d = new Date(this.bars[idx].time);
      const label = `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
      ctx.fillText(label, x, totalPlotH + 16);
    }

    // Crosshair Overlay
    if (this.mouseX >= 0 && this.mouseX <= plotW && this.mouseY >= 0 && this.mouseY <= totalPlotH) {
      ctx.save();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(this.mouseX) + 0.5, 0);
      ctx.lineTo(Math.round(this.mouseX) + 0.5, totalPlotH);
      ctx.moveTo(0, Math.round(this.mouseY) + 0.5);
      ctx.lineTo(plotW, Math.round(this.mouseY) + 0.5);
      ctx.stroke();
      ctx.restore();

      // Price tag on right axis if in price pane
      if (this.mouseY <= priceH) {
        const cursorP = maxP - (this.mouseY / priceH) * (maxP - minP);
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(plotW + 2, this.mouseY - 9, this.rightAxisW - 4, 18);
        ctx.fillStyle = '#f8fafc';
        ctx.font = '11px JetBrains Mono, monospace';
        ctx.textAlign = 'left';
        ctx.fillText(cursorP.toFixed(2), plotW + 8, this.mouseY + 4);
      }
    }

    ctx.restore();
    return {
      visibleBars,
      renderedBars: buckets.length,
      downsampled,
    };
  }

  private drawLineSeries(
    ctx: CanvasRenderingContext2D,
    pts: Array<{ index: number; value: number }>,
    plotW: number,
    yFn: (v: number) => number,
    color: string,
    lineWidth: number
  ): void {
    if (pts.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(this.indexToX(pts[0].index, plotW), yFn(pts[0].value));
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(this.indexToX(pts[i].index, plotW), yFn(pts[i].value));
    }
    ctx.stroke();
  }
}
