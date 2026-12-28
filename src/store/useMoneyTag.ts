'use client';
// 頁首右上角的「這頁是哪種錢」標示。每頁只標一次：頁面用 useMoneyTag(kind) 自己決定；null＝這頁不標（例如區塊自己有標）。
import { useEffect } from 'react';
import { create } from 'zustand';
import type { MoneyKind } from '@/components/paper/ui';

export const useMoneyStore = create<{ kind: MoneyKind | null; set: (k: MoneyKind | null) => void }>()((set) => ({ kind: null, set: (kind) => set({ kind }) }));

export function useMoneyTag(kind: MoneyKind | null) {
  const set = useMoneyStore(s => s.set);
  useEffect(() => { set(kind); return () => set(null); }, [kind, set]);
}
