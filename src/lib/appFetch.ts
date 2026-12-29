// 前端打自己的 API 都用這支：帶上登入的 Supabase JWT，伺服器才認得出是本人。
import { supabase } from './supabase';

export async function appFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession();
  const headers = new Headers(init.headers);
  if (session?.access_token) headers.set('Authorization', `Bearer ${session.access_token}`);
  return fetch(path, { ...init, headers });
}
