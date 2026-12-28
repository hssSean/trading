'use client';
import { useEffect } from 'react';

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
    <div className="min-h-dvh bg-page flex flex-col items-center justify-center px-8 text-center gap-6">
      <div className="text-dim text-2xl num">[ ! ]</div>
      <div>
        <h2 className="text-t1 text-lg font-medium mb-2">發生錯誤</h2>
        <p className="text-faint text-sm">{error.message || '頁面載入失敗，請重試'}</p>
      </div>
      <button
        onClick={reset}
        className="btn-primary px-8 py-3 rounded"
      >
        重新載入
      </button>
    </div>
  );
}
