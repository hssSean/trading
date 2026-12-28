'use client';

import { useEffect, useRef, useState } from 'react';
import { chartColors, isDarkMode } from '@/lib/chartTheme';
import { Candle, TradingSignal, SRLevel, OrderBlock } from '@/types';
import { ema as emaCalc } from '@/analysis/indicators';

interface Props {
  candles:      Candle[];
  signals?:     TradingSignal[];
  srLevels?:    SRLevel[];
  orderBlocks?: OrderBlock[];
  height?:      number;
}

export function CandlestickChart({
  candles,
  signals      = [],
  srLevels     = [],
  orderBlocks  = [],
  height       = 320,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef     = useRef<unknown>(null);
  const [dark, setDark] = useState(false);   // 跟著系統淺色／深色重畫
  useEffect(() => {
    setDark(isDarkMode());
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const on = () => setDark(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);

  useEffect(() => {
    if (!containerRef.current || candles.length < 10) return;
    let unmounted = false;
    let roDisconnect: (() => void) | undefined;

    (async () => {
      const {
        createChart, ColorType, CrosshairMode, LineStyle,
      } = await import('lightweight-charts');
      if (unmounted || !containerRef.current) return;

      // Destroy previous instance
      (chartRef.current as any)?.remove();
      chartRef.current = null;

      const el    = containerRef.current;
      const C     = chartColors();
      const chart = createChart(el, {
        width:  el.clientWidth,
        height,
        layout: {
          background: { type: ColorType.Solid, color: C.bg },
          textColor:  C.textS,
          fontSize:   13,
        },
        grid: {
          vertLines: { color: C.grid },
          horzLines: { color: C.grid },
        },
        crosshair:       { mode: CrosshairMode.Normal },
        rightPriceScale: { borderColor: C.line, minimumWidth: 72 },
        timeScale: {
          borderColor:    C.line,
          timeVisible:    true,
          secondsVisible: false,
        },
        handleScale:  { pinch: true, mouseWheel: true, axisPressedMouseMove: true },
        handleScroll: { vertTouchDrag: true, pressedMouseMove: true, horzTouchDrag: true },
      });
      chartRef.current = chart;

      // ── Candlestick series ────────────────────────────────────
      const cs = chart.addCandlestickSeries({
        upColor:      C.up,
        downColor:    C.down,
        borderVisible: false,
        wickUpColor:   C.up,
        wickDownColor: C.down,
      });
      cs.setData(candles.map(c => ({
        time:  Math.floor(c.openTime / 1000) as any,
        open:  c.open,
        high:  c.high,
        low:   c.low,
        close: c.close,
      })));

      // ── EMA overlay lines ─────────────────────────────────────
      const closes = candles.map(c => c.close);
      const e20    = emaCalc(closes, 20);
      const e50    = emaCalc(closes, 50);
      const e200   = emaCalc(closes, 200);

      const toLine = (vals: number[]) =>
        candles
          .map((c, i) => isNaN(vals[i]) ? null : { time: Math.floor(c.openTime / 1000) as any, value: vals[i] })
          .filter(Boolean) as any[];

      chart.addLineSeries({ color: C.ema20, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }).setData(toLine(e20));
      chart.addLineSeries({ color: C.ema50, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }).setData(toLine(e50));
      chart.addLineSeries({ color: C.ema200, lineWidth: 2, priceLineVisible: false, lastValueVisible: true,  crosshairMarkerVisible: false }).setData(toLine(e200));

      // ── S/R price lines ───────────────────────────────────────
      srLevels.slice(0, 8).forEach(l => {
        cs.createPriceLine({
          price:            l.price,
          color:            l.type === 'support' ? `${C.up}aa` : `${C.down}aa`,
          lineWidth:        1,
          lineStyle:        LineStyle.Dotted,
          axisLabelVisible: true,
          title:            `${l.type === 'support' ? 'S' : 'R'}×${l.touchCount}`,
        });
      });

      // ── Order block zone boundaries ───────────────────────────
      orderBlocks.slice(0, 4).forEach(ob => {
        const col = ob.type === 'bullish' ? C.up : C.down;
        cs.createPriceLine({ price: ob.high, color: `${col}55`, lineWidth: 1, lineStyle: LineStyle.Solid,  axisLabelVisible: false, title: ob.type === 'bullish' ? 'OB▲' : '' });
        cs.createPriceLine({ price: ob.low,  color: `${col}33`, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false, title: ob.type === 'bearish' ? 'OB▼' : '' });
      });

      // ── Best signal lines & arrow marker ─────────────────────
      if (signals.length > 0) {
        const sig = signals.reduce((a, b) => b.score > a.score ? b : a);
        const col = sig.direction === 'LONG' ? C.long : C.short;

        cs.createPriceLine({ price: sig.entry,   color: col,       lineWidth: 2, lineStyle: LineStyle.Solid,  axisLabelVisible: true, title: '入場' });
        cs.createPriceLine({ price: sig.stopLoss, color: C.down, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'SL'  });
        if (sig.takeProfits[0]) cs.createPriceLine({ price: sig.takeProfits[0], color: C.up, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'TP1' });
        if (sig.takeProfits[1]) cs.createPriceLine({ price: sig.takeProfits[1], color: C.up, lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: 'TP2' });

        cs.setMarkers([{
          time:     Math.floor(candles[candles.length - 1].openTime / 1000) as any,
          position: sig.direction === 'LONG' ? 'belowBar' : 'aboveBar',
          color:    col,
          shape:    sig.direction === 'LONG' ? 'arrowUp' : 'arrowDown',
          text:     `${sig.direction === 'LONG' ? '▲' : '▼'} ${sig.score}pt`,
          size:     2,
        }]);
      }

      chart.timeScale().fitContent();

      // ── Responsive resize ─────────────────────────────────────
      const ro = new ResizeObserver(entries => {
        const w = entries[0]?.contentRect.width;
        if (w) chart.applyOptions({ width: w });
      });
      ro.observe(el);
      roDisconnect = () => ro.disconnect();
    })();

    return () => {
      unmounted = true;
      roDisconnect?.();
      (chartRef.current as any)?.remove();
      chartRef.current = null;
    };
  }, [candles, signals, srLevels, orderBlocks, height, dark]);

  if (candles.length === 0) return null;
  const L = typeof window === 'undefined' ? null : chartColors();

  return (
    <div className="w-full">
      <div ref={containerRef} style={{ height }} className="w-full" />
      {/* Legend */}
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 pt-2 pb-1 px-3">
        {[
          { color: L?.ema20 ?? '#0E7C7B', label: 'EMA20' },
          { color: L?.ema50 ?? '#1D4ED8', label: 'EMA50' },
          { color: L?.ema200 ?? '#7E22CE', label: 'EMA200' },
          { color: 'var(--up)', label: '支撐', dot: true },
          { color: 'var(--down)', label: '阻力', dot: true },
          { color: 'var(--up)', label: 'OB▲',  dot: true },
          { color: 'var(--down)', label: 'OB▼',  dot: true },
        ].map(({ color, label, dot }) => (
          <span key={label} className="flex items-center gap-1.5 text-fs-note text-text-s">
            {dot
              ? <span className="w-2.5 h-2.5 rounded-full" style={{ background: color }} />
              : <span className="w-5 h-[3px]"              style={{ background: color }} />
            }
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}
