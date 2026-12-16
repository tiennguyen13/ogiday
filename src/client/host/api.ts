import type { ApiError, HostSession } from '../../shared/auth.ts';
import type { Quiz } from '../../shared/game.ts';
import type { GameDetail, GameSummary } from '../../shared/history.ts';
import type { QuizSummary, StoredQuiz } from '../../shared/quiz.ts';

const OFFLINE = 'Không kết nối được server. Hãy kiểm tra server còn chạy không.';

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; error: string };

async function call<T>(path: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const res = await fetch(`/api/host${path}`, { ...init, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ApiError | null;
      return { ok: false, status: res.status, error: body?.error ?? OFFLINE };
    }
    return { ok: true, data: (res.status === 204 ? undefined : await res.json()) as T };
  } catch {
    return { ok: false, status: 0, error: OFFLINE };
  }
}

const send = <T>(method: string, path: string, body?: unknown) =>
  call<T>(path, {
    method,
    ...(body !== undefined && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

const post = <T>(path: string, body?: unknown) => send<T>('POST', path, body);

export const api = {
  session: () => call<HostSession>('/session'),
  setup: (password: string) => post<HostSession>('/setup', { password }),
  login: (password: string) => post<HostSession>('/login', { password }),
  logout: () => post<undefined>('/logout'),

  quizzes: () => call<QuizSummary[]>('/quizzes'),
  quiz: (id: string) => call<StoredQuiz>(`/quizzes/${id}`),
  createQuiz: (quiz: Quiz) => post<StoredQuiz>('/quizzes', quiz),
  addSample: () => post<StoredQuiz>('/quizzes/sample'),
  copyQuiz: (id: string) => post<StoredQuiz>(`/quizzes/${id}/copy`),
  saveQuiz: ({ id, ...quiz }: StoredQuiz) =>
    send<{ revision: number }>('PUT', `/quizzes/${id}`, quiz),
  deleteQuiz: (id: string) => send<undefined>('DELETE', `/quizzes/${id}`),
  uploadImage: (file: Blob) => call<{ id: string }>('/media', { method: 'POST', body: file }),

  games: () => call<GameSummary[]>('/games'),
  game: (id: string) => call<GameDetail>(`/games/${id}`),
  deleteGame: (id: string) => send<undefined>('DELETE', `/games/${id}`),
};
