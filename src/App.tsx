import {
  Activity,
  CandlestickChart,
  Crosshair,
  Maximize2,
  RotateCcw,
  Slash,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  CandlestickChartEngine,
  generateSyntheticOHLCV,
  parseOHLCVCSV,
  type ChartTool,
  type CrosshairReadout,
  type IndicatorConfig,
  type TelemetrySnapshot,
  type Timeframe,
} from './engine/chartEngine';

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '1h', '1d'];

export function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<CandlestickChartEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [datasetLabel, setDatasetLabel] = useState<string>('SYNTH-NQ1!');
  const [barCount, setBarCount] = useState<number>(120_000);
  const [timeframe, setTimeframe] = useState<Timeframe>('1m');
  const [tool, setTool] = useState<ChartTool>('pan');
  const [trendlineCount, setTrendlineCount] = useState<number>(0);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [indicators, setIndicators] = useState<IndicatorConfig>({
    ema20: true,
    ema50: true,
    bollinger: false,
    rsi: true,
    volume: true,
  });

  const [readout, setReadout] = useState<CrosshairReadout | null>(null);
  const [telemetry, setTelemetry] = useState<TelemetrySnapshot>({
    fps: 60,
    frameTimeMs: 0,
    totalBars: 120_000,
    visibleBars: 240,
    renderedBars: 240,
    downsampled: false,
  });

  // Initialize Canvas Engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new CandlestickChartEngine(canvas, {
      onCrosshairMove: (r) => setReadout(r),
      onTelemetry: (t) => setTelemetry(t),
      onTrendlinesChange: (c) => setTrendlineCount(c),
    });
    engineRef.current = engine;

    const initialBars = generateSyntheticOHLCV(barCount, timeframe);
    engine.setData(initialBars);

    return () => {
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync indicators
  useEffect(() => {
    engineRef.current?.setIndicators(indicators);
  }, [indicators]);

  // Sync tool
  useEffect(() => {
    engineRef.current?.setTool(tool);
  }, [tool]);

  const loadSynthetic = (nextCount: number, nextTf: Timeframe) => {
    setCsvError(null);
    setDatasetLabel('SYNTH-NQ1!');
    setBarCount(nextCount);
    setTimeframe(nextTf);
    const bars = generateSyntheticOHLCV(nextCount, nextTf);
    engineRef.current?.setData(bars);
  };

  const handleCSVUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    const { bars, error } = parseOHLCVCSV(text);
    if (error || bars.length === 0) {
      setCsvError(error ?? 'Failed to parse CSV');
    } else {
      setCsvError(null);
      setDatasetLabel(file.name.replace(/\.csv$/i, '').toUpperCase());
      setBarCount(bars.length);
      engineRef.current?.setData(bars);
    }
    e.target.value = '';
  };

  const toggleIndicator = (key: keyof IndicatorConfig) => {
    setIndicators((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const bar = readout?.bar ?? null;
  const isBull = bar ? bar.close >= bar.open : true;
  const pctChange = bar && bar.open > 0 ? ((bar.close - bar.open) / bar.open) * 100 : 0;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090c10] text-[#e8edf5]">
      {/* Top Toolbar */}
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e2736] bg-[#10151d] px-3 py-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 pr-2">
            <CandlestickChart className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <span className="text-xs font-semibold tracking-tight text-slate-100">
              {datasetLabel}
            </span>
          </div>

          {/* Timeframe Selector */}
          <div className="flex items-center rounded border border-[#1e2736] bg-[#090c10] p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => loadSynthetic(barCount, tf)}
                className={`rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  timeframe === tf
                    ? 'bg-sky-500/20 text-sky-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>

          {/* Bar Density Presets */}
          <div className="flex items-center rounded border border-[#1e2736] bg-[#090c10] p-0.5">
            {[120_000, 250_000].map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => loadSynthetic(cnt, timeframe)}
                className={`font-mono-num rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                  barCount === cnt && datasetLabel === 'SYNTH-NQ1!'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {cnt / 1000}k bars
              </button>
            ))}
          </div>

          {/* Indicator Toggles */}
          <div className="flex flex-wrap items-center gap-1 border-l border-[#1e2736] pl-2.5">
            {(
              [
                { key: 'ema20', label: 'EMA 20', activeClass: 'border-sky-500/50 bg-sky-500/15 text-sky-300' },
                { key: 'ema50', label: 'EMA 50', activeClass: 'border-amber-500/50 bg-amber-500/15 text-amber-300' },
                { key: 'bollinger', label: 'BB(20,2)', activeClass: 'border-violet-500/50 bg-violet-500/15 text-violet-300' },
                { key: 'rsi', label: 'RSI(14)', activeClass: 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300' },
                { key: 'volume', label: 'Vol', activeClass: 'border-emerald-500/50 bg-emerald-500/15 text-emerald-300' },
              ] as const
            ).map((ind) => {
              const active = indicators[ind.key];
              return (
                <button
                  key={ind.key}
                  type="button"
                  onClick={() => toggleIndicator(ind.key)}
                  className={`rounded border px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-[0.97] ${
                    active
                      ? ind.activeClass
                      : 'border-[#1e2736] bg-[#090c10] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {ind.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Controls: Drawing Tools, Zoom, CSV */}
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded border border-[#1e2736] bg-[#090c10] p-0.5">
            <button
              type="button"
              onClick={() => setTool('pan')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                tool === 'pan' ? 'bg-[#1b2434] text-slate-100' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Crosshair className="h-3 w-3" aria-hidden="true" />
              Pan
            </button>
            <button
              type="button"
              onClick={() => setTool('trendline')}
              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                tool === 'trendline' ? 'bg-sky-500/20 text-sky-300' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Slash className="h-3 w-3" aria-hidden="true" />
              Trendline
            </button>
          </div>

          {trendlineCount > 0 && (
            <button
              type="button"
              onClick={() => engineRef.current?.clearTrendlines()}
              className="inline-flex items-center gap-1 rounded border border-[#1e2736] bg-[#090c10] px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
              Clear ({trendlineCount})
            </button>
          )}

          <button
            type="button"
            onClick={() => engineRef.current?.resetZoom()}
            title="Reset to latest 240 bars"
            className="inline-flex items-center gap-1 rounded border border-[#1e2736] bg-[#090c10] px-2 py-1 text-[11px] text-slate-300 hover:border-[#2e3b52] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-[0.97]"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset
          </button>

          <button
            type="button"
            onClick={() => engineRef.current?.zoomFullHistory()}
            title="Fit all bars in viewport"
            className="inline-flex items-center gap-1 rounded border border-[#1e2736] bg-[#090c10] px-2 py-1 text-[11px] text-slate-300 hover:border-[#2e3b52] hover:text-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 active:scale-[0.97]"
          >
            <Maximize2 className="h-3 w-3" aria-hidden="true" />
            Fit All
          </button>

          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            onChange={handleCSVUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 transition-colors hover:bg-sky-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 active:scale-[0.97]"
          >
            <Upload className="h-3 w-3" aria-hidden="true" />
            Import CSV
          </button>
        </div>
      </header>

      {/* Live OHLCV Crosshair Readout + Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1e2736] bg-[#0c1017] px-3 py-1.5 text-[11px]">
        <div className="font-mono-num flex flex-wrap items-center gap-3">
          {bar ? (
            <>
              <span className="text-slate-400">
                {new Date(bar.time).toISOString().replace('T', ' ').slice(0, 16)} UTC
              </span>
              <span>
                O <span className={isBull ? 'text-emerald-400' : 'text-rose-400'}>{bar.open.toFixed(2)}</span>
              </span>
              <span>
                H <span className={isBull ? 'text-emerald-400' : 'text-rose-400'}>{bar.high.toFixed(2)}</span>
              </span>
              <span>
                L <span className={isBull ? 'text-emerald-400' : 'text-rose-400'}>{bar.low.toFixed(2)}</span>
              </span>
              <span>
                C <span className={isBull ? 'text-emerald-400' : 'text-rose-400'}>{bar.close.toFixed(2)}</span>
              </span>
              <span className={pctChange >= 0 ? 'text-emerald-400' : 'text-rose-400'}>
                ({pctChange >= 0 ? '+' : ''}
                {pctChange.toFixed(2)}%)
              </span>
              <span className="text-slate-400">
                Vol <span className="text-slate-200">{bar.volume.toLocaleString('en-US')}</span>
              </span>
              {indicators.ema20 && readout?.ema20 !== undefined && (
                <span className="text-sky-300">EMA20 {readout.ema20.toFixed(2)}</span>
              )}
              {indicators.ema50 && readout?.ema50 !== undefined && (
                <span className="text-amber-300">EMA50 {readout.ema50.toFixed(2)}</span>
              )}
              {indicators.bollinger && readout?.bbUpper !== undefined && readout?.bbLower !== undefined && (
                <span className="text-violet-300">
                  BB {readout.bbUpper.toFixed(2)} / {readout.bbLower.toFixed(2)}
                </span>
              )}
              {indicators.rsi && readout?.rsi !== undefined && (
                <span className="text-cyan-300">RSI {readout.rsi.toFixed(1)}</span>
              )}
            </>
          ) : (
            <span className="text-slate-500">Move cursor over chart for OHLCV readout</span>
          )}
        </div>

        {/* Telemetry */}
        <div className="font-mono-num flex items-center gap-3 text-slate-400">
          <span className="inline-flex items-center gap-1">
            <Activity className="h-3 w-3 text-emerald-400" aria-hidden="true" />
            <span className="text-slate-200">{telemetry.fps}</span> FPS
          </span>
          <span>
            Frame <span className="text-slate-200">{telemetry.frameTimeMs.toFixed(1)}ms</span>
          </span>
          <span>
            Bars <span className="text-slate-200">{telemetry.totalBars.toLocaleString('en-US')}</span>
          </span>
          <span>
            Visible{' '}
            <span className="text-slate-200">{telemetry.visibleBars.toLocaleString('en-US')}</span>
            {telemetry.downsampled && (
              <span className="ml-1 rounded bg-sky-500/15 px-1 py-0.5 text-[10px] text-sky-300">
                {telemetry.renderedBars} buckets
              </span>
            )}
          </span>
        </div>
      </div>

      {csvError && (
        <div className="border-b border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-200">
          {csvError}
        </div>
      )}

      {/* Full-Bleed Canvas Viewport */}
      <div className="relative min-h-0 flex-1">
        <canvas ref={canvasRef} className="block h-full w-full" />
        <div className="pointer-events-none absolute bottom-8 left-3 rounded border border-[#1e2736] bg-[#0c1017]/85 px-2.5 py-1 text-[10px] text-slate-400 backdrop-blur">
          Scroll: Zoom · Drag: Pan ·{' '}
          {tool === 'trendline'
            ? 'Trendline Mode: Click start & end points'
            : 'Switch to Trendline to draw'}
        </div>
      </div>
    </div>
  );
}

export default App;
