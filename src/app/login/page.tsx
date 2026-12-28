'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { FormField } from '@/components/ui/FormField';
import { ToggleChip } from '@/components/ui/ToggleChip';
import { MoneyTag } from '@/components/paper/ui';

export default function LoginPage() {
  const router = useRouter();
  const [mode,  setMode]  = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [pass,  setPass]  = useState('');
  const [err,   setErr]   = useState('');
  const [loading, setLoading] = useState(false);

  const handle = async () => {
    setErr(''); setLoading(true);
    try {
      const { error } = mode === 'login'
        ? await supabase.auth.signInWithPassword({ email, password: pass })
        : await supabase.auth.signUp({ email, password: pass });
      if (error) { setErr(error.message); return; }
      if (mode === 'signup') {
        setErr(''); setMode('login');
        alert('帳號建立成功！請用 Email 和密碼登入。');
        return;
      }
      router.replace('/');
    } catch {
      setErr('網路錯誤，請重試');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full py-10">
      <p className="text-fs-body text-text-s">交易日報</p>
      <h1 className="text-fs-h1 font-black leading-[1.2] mt-1">登入後看今天的帳</h1>
      <p className="text-text-s text-fs-body mt-2">加密貨幣交易信號與紙上帳本。資料儲存於個人帳號，換裝置登入即可同步。</p>
      <div className="mt-3"><MoneyTag kind="paper" /></div>

      <div className="border-t-2 border-t1 mt-6 pt-4">
        <div className="flex gap-4 mb-4">
          {(['login', 'signup'] as const).map(m => (
            <ToggleChip key={m} label={m === 'login' ? '登入' : '註冊'} active={mode === m} onClick={() => { setMode(m); setErr(''); }} />
          ))}
        </div>

        <div onKeyDown={e => e.key === 'Enter' && handle()} className="mb-1">
          <FormField label="Email" type="email" value={email} onChange={setEmail} placeholder="your@email.com" />
        </div>
        <div onKeyDown={e => e.key === 'Enter' && handle()} className="mt-4 mb-1">
          <FormField label={`密碼${mode === 'signup' ? '（至少 6 位）' : ''}`} type="password" value={pass} onChange={setPass} placeholder="••••••••" />
        </div>

        {err && <p role="alert" className="text-down font-bold text-fs-body mt-4 border-2 border-down px-3 py-2">⚠ {err}</p>}

        <button onClick={handle} disabled={!email || !pass || loading}
          className="w-full mt-6 min-h-[48px] border-2 border-t1 font-black text-fs-body-lg disabled:opacity-40">
          {loading ? (mode === 'login' ? '登入中…' : '建立帳號…') : mode === 'login' ? '登入' : '建立帳號'}
        </button>
      </div>

      <p className="text-text-s text-fs-note text-center mt-8 leading-[1.7]">本 App 僅供參考，不構成投資建議。</p>
    </div>
  );
}
