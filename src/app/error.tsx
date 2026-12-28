'use client';
import { useEffect } from 'react';
import { Btn } from '@/components/paper/ui';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('[App Error]', error);
  }, [error]);

  return (
    <div className="min-h-dvh mx-auto w-full max-w-[520px] px-4 flex flex-col justify-center py-10">
      <p className="text-fs-h1 font-black leading-[1.2]">頁面出了一點問題</p>
      <p className="text-fs-body text-text-s mt-3 leading-[1.7] break-words">{error.message || '頁面載入失敗，請重試'}</p>
      <div className="mt-6"><Btn onClick={reset}>重新載入</Btn></div>
    </div>
  );
}
