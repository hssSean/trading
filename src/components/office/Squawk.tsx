'use client';
// SQUAWK 跑馬燈：最近的訊號（開倉綠、擋單灰附理由），新到舊。
import { fmtHm, type SquawkLine } from '@/lib/office/seats';

export function Squawk({ lines }: { lines: SquawkLine[] }) {
  return (
    <div className="rounded-card bg-card font-mono text-fs-note leading-5 overflow-hidden">
      <div className="flex justify-between px-3 py-1.5 bg-page text-t1 font-bold tracking-widest">
        <span>SQUAWK</span><span className="text-text-s">{lines.length}</span>
      </div>
      <div className="max-h-64 overflow-y-auto px-3 py-2 space-y-0.5">
        {lines.length === 0 && <p className="text-text-s">沒有訊號紀錄</p>}
        {lines.map(l => (
          <p key={l.key} className="flex gap-2 min-w-0">
            <span className="text-text-s shrink-0">{fmtHm(l.at)}</span>
            <span className={`shrink-0 w-12 ${l.tone === 'open' ? 'text-up font-bold' : 'text-t1'}`}>{l.tag}</span>
            <span className={`truncate ${l.tone === 'open' ? 'text-up font-bold' : 'text-text-s'}`}>{l.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
