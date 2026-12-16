export type Route =
  | { page: 'library' }
  | { page: 'quiz'; id: string }
  | { page: 'history' }
  | { page: 'game'; id: string };

function parse(hash: string): Route {
  const [, page, id] = hash.replace(/^#/, '').split('/');
  if (page === 'bo' && id) return { page: 'quiz', id };
  if (page === 'lich-su') return id ? { page: 'game', id } : { page: 'history' };
  return { page: 'library' };
}

/** Điều hướng bằng hash để nút Back của trình duyệt hoạt động. */
class Router {
  route = $state.raw<Route>(parse(location.hash));

  constructor() {
    addEventListener('hashchange', () => (this.route = parse(location.hash)));
  }

  openQuiz(id: string): void {
    location.hash = `/bo/${id}`;
  }
}

export const router = new Router();
