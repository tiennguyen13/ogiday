import type { ApiError, HostSession } from '../../shared/auth.ts';

const OFFLINE = 'Không kết nối được server. Hãy kiểm tra server còn chạy không.';

export type Result<T> = { ok: true; data: T } | { ok: false; error: string };

async function call<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/host${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ApiError | null;
      return { ok: false, error: body?.error ?? OFFLINE };
    }
    return { ok: true, data: (res.status === 204 ? undefined : await res.json()) as T };
  } catch {
    return { ok: false, error: OFFLINE };
  }
}

const post = <T>(path: string, body?: unknown) =>
  call<T>(path, {
    method: 'POST',
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

export const api = {
  session: () => call<HostSession>('/session'),
  setup: (password: string) => post<HostSession>('/setup', { password }),
  login: (password: string) => post<HostSession>('/login', { password }),
  logout: () => post<undefined>('/logout'),
};
