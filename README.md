# High-Density Canvas Candlestick & Indicator Engine

60fps HTML5 `<canvas>` OHLCV charting engine capable of rendering 100,000+ bars with viewport culling, OHLC bucket & LTTB downsampling, technical indicators, and interactive drawing tools.

## Features

- **100k–250k+ Bar Canvas Engine (`src/engine/chartEngine.ts`)**: Deterministic OHLCV generator and `requestAnimationFrame` renderer with high-DPI scaling.
- **Viewport Culling & Downsampling**: Renders only the visible bar range; automatically applies OHLC bucket aggregation (preserving exact open/high/low/close) and LTTB downsampling for continuous indicator series when zoomed out.
- **Technical Indicators**: Precomputed `Float64Array` **EMA 20**, **EMA 50**, **Bollinger Bands (20, 2)**, **RSI (14)** sub-pane, and **Volume** histogram.
- **Interactive Tools & Telemetry**: Cursor-centered wheel zoom, click-drag pan, live crosshair OHLCV readout (`tabular-nums`), 2-point trendline drawing tool, CSV OHLCV import, and real-time FPS / frame-time / bar-count telemetry.

## Development & Build

```bash
npm install
npm run dev
npm run build
```
