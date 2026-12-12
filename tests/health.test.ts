import { describe, expect, it } from 'vitest';
import { healthFindings, healthToPush, droughtDays, LEDGERS, type HealthInput, type SignalRow } from '../src/lib/health/health';

const H = 3_600_000, DAY = 24 * H;
const NOW = Date.UTC(2026, 11, 12, 12);
const okMeta = {
  's3.lastDay': String(NOW - DAY - 11 * H), 'trackStart.s3a': String(NOW - 60 * DAY),
  's1.lastT': String(NOW - 12 * H), 'br.lastT': String(NOW - 12 * H), 'sq.lastT': String(NOW - 12 * H), 'ds.lastT': String(NOW - 2 * H),
  'trackStart.s1': String(NOW - 60 * DAY), 'trackStart.br': String(NOW - 40 * DAY), 'trackStart.sq': String(NOW - 20 * DAY), 'trackStart.ds': String(NOW - 11 * DAY),
};
const sig = (acct: string, n: number, decision: string, reason: string | undefined, at = NOW - H): SignalRow[] =>
  Array.from({ length: n }, (_, i) => ({ acct, signalT: at - i * H, decision, reason, at: at - i * 60_000 }));
const healthy = (): HealthInput => ({
  now: NOW, meta: { ...okMeta },
  signals: [...sig('s3a', 2, 'skip', 'BTC 條件不成立'), ...sig('s1', 5, 'open', undefined), ...sig('br', 5, 'skip', '持倉中'),
    ...sig('sq', 2, 'skip', 'BTC 條件不成立'), ...sig('ds', 30, 'open', undefined)],
  uniToday: 100, fresh: { at: NOW - 3 * DAY, ok: true, dataEnd: NOW - 12 * DAY }, pipeline: { at: NOW - 3 * DAY, weeklyAt: NOW - 3 * DAY },
});
const keys = (i: HealthInput) => healthFindings(i).filter(f => f.level === 'bad').map(f => f.key);

describe('healthFindings', () => {
  it('正常狀態沒有 bad', () => expect(keys(healthy())).toEqual([]));

  it('DS 事故重現：候選全被「缺進場那根 1H」擋掉 → bad', () => {
    const i = healthy();
    i.signals = i.signals.filter(s => s.acct !== 'ds').concat(sig('ds', 229, 'skip', '缺進場那根 1H'));
    const f = healthFindings(i).find(x => x.key === 'ds.tech');
    expect(f?.level).toBe('bad');
    expect(f?.msg).toMatch(/缺進場那根 1H.*229/);
  });

  it('同一候選被重播過：只看最新的決定（舊的技術跳過不再算）', () => {
    const i = healthy();
    const old = sig('ds', 40, 'skip', '缺進場那根 1H', NOW - 3 * DAY).map(s => ({ ...s, symbol: 'X' }));
    const replay = old.map(s => ({ ...s, decision: 'skip', reason: '持倉中', at: NOW - H }));
    i.signals = i.signals.filter(s => s.acct !== 'ds').concat(old, replay, sig('ds', 5, 'open', undefined));
    expect(keys(i)).not.toContain('ds.tech');
  });

  it('設計上的跳過（BTC 條件、持倉上限）不算技術原因', () => {
    const i = healthy();
    i.signals = i.signals.filter(s => s.acct !== 'br').concat(sig('br', 50, 'skip', 'BTC 條件不成立'), sig('br', 20, 'skip', '持倉上限 20 筆'));
    expect(keys(i)).toEqual([]);
  });

  it('S1 空幣池事故重現：今天的幣池是空的 → bad；快照不存在也是', () => {
    expect(keys({ ...healthy(), uniToday: 0 })).toContain('prep.uni');
    expect(keys({ ...healthy(), uniToday: null })).toContain('prep.missing');
    // UTC 00:05 之前還沒有今天的快照，不吵
    const early = { ...healthy(), now: Date.UTC(2026, 11, 12, 0, 30), uniToday: null };
    expect(keys(early)).not.toContain('prep.missing');
  });

  it('排程卡住：決策時點落後超過兩個週期＋寬限 → bad', () => {
    const i = healthy();
    i.meta['ds.lastT'] = String(NOW - 5 * H);
    i.meta['s1.lastT'] = String(NOW - 28 * H);
    expect(keys(i)).toEqual(expect.arrayContaining(['ds.lag', 's1.lag']));
    i.meta['ds.lastT'] = String(NOW - 3 * H);
    expect(keys(i)).not.toContain('ds.lag');
  });

  it('訊號乾旱：超過回測候選率下 0.1% 的天數沒有任何候選 → bad', () => {
    const d = droughtDays(LEDGERS.ds.ratePerDay);
    const i = healthy();
    i.signals = i.signals.filter(s => s.acct !== 'ds').concat(sig('ds', 1, 'open', undefined, NOW - (d + 0.5) * DAY));
    expect(keys(i)).toContain('ds.drought');
    i.signals = i.signals.filter(s => s.acct !== 'ds').concat(sig('ds', 1, 'open', undefined, NOW - (d - 0.5) * DAY));
    expect(keys(i)).not.toContain('ds.drought');
  });

  it('從沒有訊號：從追蹤起點算乾旱', () => {
    const i = healthy();
    i.signals = i.signals.filter(s => s.acct !== 'sq');
    i.meta['trackStart.sq'] = String(NOW - 40 * DAY);
    expect(keys(i)).toContain('sq.drought');
  });

  it('月更新兩次失敗事故重現：失敗或超過 9 天沒跑 → bad', () => {
    expect(keys({ ...healthy(), fresh: { at: NOW - DAY, ok: false } })).toContain('fresh.failed');
    expect(keys({ ...healthy(), fresh: { at: NOW - 12 * DAY, ok: true } })).toContain('fresh.stale');
    expect(keys({ ...healthy(), pipeline: { at: NOW - 10 * DAY } })).toContain('pipeline.stale');
  });
});

describe('XS 影子追蹤', () => {
  it('超過 3 天沒更新 → bad；沒給（undefined）不檢查；沒跑過 → warn', () => {
    expect(keys({ ...healthy(), shadow: { at: NOW - 4 * DAY } })).toContain('shadow.stale');
    expect(keys({ ...healthy(), shadow: { at: NOW - DAY } })).not.toContain('shadow.stale');
    expect(healthFindings({ ...healthy(), shadow: null }).find(f => f.key === 'shadow.never')?.level).toBe('warn');
    expect(healthFindings(healthy()).some(f => f.key.startsWith('shadow'))).toBe(false);
  });
});

describe('healthToPush', () => {
  it('同一個問題 24 小時內只推一次', () => {
    const f = healthFindings({ ...healthy(), uniToday: 0 });
    expect(healthToPush(f, {}, NOW).map(x => x.key)).toEqual(['prep.uni']);
    expect(healthToPush(f, { 'prep.uni': String(NOW - H) }, NOW)).toEqual([]);
    expect(healthToPush(f, { 'prep.uni': String(NOW - 25 * H) }, NOW)).toHaveLength(1);
  });
});
