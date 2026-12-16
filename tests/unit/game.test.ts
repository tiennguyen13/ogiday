import { beforeEach, describe, expect, it } from 'vitest';
import { Game, GRACE_MS } from '../../src/server/game/game.ts';
import { pointsFor } from '../../src/server/game/scoring.ts';
import type { Question, Quiz } from '../../src/shared/game.ts';

const question = (id: string, correct = 'a', timeLimit: number | null = 20): Question => ({
  id,
  kind: 'choice',
  text: `Câu ${id}`,
  options: ['a', 'b', 'c'].map((o) => ({ id: o, text: `Đáp án ${o}` })),
  correctId: correct,
  timeLimit,
});
const quiz = (...questions: Question[]): Quiz => ({ title: 'Thử', questions });

let now: number;
beforeEach(() => {
  now = 1_000_000;
});

function create(q: Quiz = quiz(question('1'), question('2'))) {
  const game = new Game(q, { now: () => now, introMs: 3000 });
  const wait = (ms: number) => {
    now += ms;
    game.tick();
  };
  const next = () => game.advance(game.hostView().step);
  const view = (id: string) => {
    const v = game.playerView(id);
    if (!v) throw new Error(`Không có ${id}`);
    return v;
  };
  /** Thêm người chơi và đi tới lúc trả lời câu đầu. */
  const begin = (...ids: string[]) => {
    ids.forEach((id) => game.addPlayer(id, `Tên ${id}`));
    next();
    wait(3000);
  };
  return { game, wait, next, view, begin };
}

describe('tính điểm', () => {
  it.each([
    [0, 1000],
    [10_000, 750],
    [20_000, 500],
    [20_200, 500],
    [-5, 1000],
  ])('%i ms trên 20 giây được %i điểm', (ms, points) => {
    expect(pointsFor(ms, 20)).toBe(points);
  });

  it('không giới hạn giờ thì luôn 1000 điểm', () => {
    expect(pointsFor(999_999, null)).toBe(1000);
  });
});

describe('tiến trình', () => {
  it('đi hết một trận, câu cuối vào thẳng podium', () => {
    const { game, wait, next, begin } = create();
    begin('x', 'y');
    const seen = [game.phase];
    wait(20_000 + GRACE_MS);
    seen.push(game.phase);
    next();
    seen.push(game.phase);
    next();
    seen.push(game.phase);
    wait(3000);
    next();
    seen.push(game.phase);
    next();
    seen.push(game.phase);
    next();
    seen.push(game.phase);
    expect(seen).toEqual(['answering', 'reveal', 'leaderboard', 'intro', 'reveal', 'podium', 'ended']);
  });

  it('không bắt đầu khi chưa có ai', () => {
    const { game, next } = create();
    expect(next).toThrow('ít nhất một người');
    expect(game.phase).toBe('lobby');
  });

  it('bấm đúp không nhảy hai bước', () => {
    const { game, begin } = create();
    begin('x');
    const { step } = game.hostView();
    game.advance(step);
    game.advance(step);
    expect(game.phase).toBe('reveal');
  });

  it('không giới hạn giờ thì chờ host', () => {
    const { game, wait, next, begin } = create(quiz(question('1', 'a', null)));
    begin('x');
    expect(game.timerAt).toBeNull();
    wait(3_600_000);
    expect(game.phase).toBe('answering');
    next();
    expect(game.phase).toBe('reveal');
  });

  it('từ chối bộ câu hỏi rỗng', () => {
    expect(() => create(quiz())).toThrow('chưa có câu nào');
  });
});

describe('trả lời', () => {
  it('đóng câu khi mọi người đã trả lời', () => {
    const { game, view, wait, begin } = create();
    begin('x', 'y');
    wait(10_000);
    game.answer('x', '1', 'a');
    expect(game.phase).toBe('answering');
    game.answer('y', '1', 'b');
    expect(game.phase).toBe('reveal');
    expect(view('x')).toMatchObject({ score: 750, rank: 1, result: { correct: true, points: 750 } });
    expect(view('y')).toMatchObject({ score: 0, rank: 2, result: { correct: false, points: 0 } });
    expect(game.hostView().reveal).toEqual({ correctId: 'a', counts: { a: 1, b: 1, c: 0 } });
  });

  it('gửi lại cùng đáp án thì bỏ qua, đổi đáp án thì từ chối', () => {
    const { game, view, wait, begin } = create();
    begin('x', 'y');
    game.answer('x', '1', 'a');
    wait(15_000);
    game.answer('x', '1', 'a');
    expect(() => game.answer('x', '1', 'b')).toThrow('đã chốt');
    game.answer('y', '1', 'b');
    expect(view('x').score).toBe(1000);
  });

  it('nhận đáp án trong thời gian bù trễ, từ chối sau đó', () => {
    const { game, view, wait, begin } = create();
    begin('x', 'y');
    wait(20_000 + GRACE_MS - 1);
    game.answer('x', '1', 'a');
    now += 1; // Timer chưa kịp chạy.
    expect(() => game.answer('y', '1', 'a')).toThrow('hết giờ');
    expect(game.phase).toBe('reveal');
    expect(view('x').score).toBe(500);
  });

  it('từ chối sai câu, sai đáp án, sai giai đoạn và người lạ', () => {
    const { game, wait, next } = create();
    game.addPlayer('x', 'X');
    expect(() => game.answer('x', '1', 'a')).toThrow('hết giờ');
    next();
    expect(() => game.answer('x', '1', 'a')).toThrow('hết giờ');
    wait(3000);
    expect(() => game.answer('x', '2', 'a')).toThrow('hết giờ');
    expect(() => game.answer('x', '1', 'zzz')).toThrow('không hợp lệ');
    expect(() => game.answer('lạ', '1', 'a')).toThrow('không còn trong phòng');
  });

  it('không chờ người đã mất kết nối, nhưng chớp mạng không đóng câu', () => {
    const { game, begin } = create();
    begin('x', 'y');
    game.answer('x', '1', 'a');
    game.setConnected('y', false);
    expect(game.phase).toBe('answering');
    game.setConnected('y', true);
    game.answer('y', '1', 'a');
    expect(game.phase).toBe('reveal');

    const second = create();
    second.begin('x', 'y');
    second.game.setConnected('y', false);
    second.game.answer('x', '1', 'a');
    expect(second.game.phase).toBe('reveal');
  });

  it('mời người cuối cùng chưa trả lời ra thì đóng câu', () => {
    const { game, begin } = create();
    begin('x', 'y');
    game.answer('x', '1', 'a');
    game.removePlayer('y');
    expect(game.phase).toBe('reveal');
  });
});

describe('người chơi', () => {
  it('từ chối tên trùng, phòng khóa và trận đã xong', () => {
    const { game } = create();
    game.addPlayer('x', 'Hương');
    expect(() => game.addPlayer('y', 'HƯƠNG')).toThrow('đã có người dùng');
    game.setLocked(true);
    expect(() => game.addPlayer('y', 'Nam')).toThrow('khóa');
    game.setLocked(false);
    game.addPlayer('y', 'Nam');
    game.end();
    expect(() => game.addPlayer('z', 'An')).toThrow('kết thúc');
  });

  it('vào giữa trận được và bắt đầu từ 0 điểm', () => {
    const { game, view, begin } = create();
    begin('x');
    game.addPlayer('y', 'Y');
    game.answer('y', '1', 'a');
    game.answer('x', '1', 'a');
    expect(view('y').score).toBe(1000);
  });

  it('đồng điểm thì nhanh hơn xếp trên, y hệt nhau thì cùng hạng', () => {
    const { game, view, wait, begin } = create(quiz(question('1', 'a', null)));
    begin('x', 'y', 'z', 'w');
    wait(1000);
    game.answer('y', '1', 'a');
    wait(1000);
    game.answer('x', '1', 'a');
    game.answer('z', '1', 'a');
    game.answer('w', '1', 'b');
    expect(['y', 'x', 'z', 'w'].map((id) => view(id).rank)).toEqual([1, 2, 2, 4]);
  });
});

describe('không lộ đáp án', () => {
  // Hai trận giống hệt, chỉ khác đáp án đúng, phải cho ra dữ liệu giống hệt trước `reveal`.
  it('mọi dữ liệu trước reveal không phụ thuộc vào đáp án đúng', () => {
    const games = ['a', 'b'].map((correct) => create(quiz(question('1', correct), question('2', correct))));
    const snapshot = () =>
      games.map(({ game }) => ({ host: game.hostView(), players: [...game.playerViews()] }));
    const expectSame = () => {
      const [first, second] = snapshot();
      expect(first).toEqual(second);
      expect(JSON.stringify(first)).not.toContain('correctId');
    };

    games.forEach(({ game }) => ['x', 'y'].forEach((id) => game.addPlayer(id, id)));
    expectSame();
    games.forEach(({ next }) => next());
    expect(games[0]?.game.playerView('x')?.question?.options).toEqual([]);
    expectSame();
    now += 3000;
    games.forEach(({ game }) => game.tick());
    expect(games[0]?.game.phase).toBe('answering');
    expectSame();
    games.forEach(({ game }) => game.answer('x', '1', 'a'));
    expectSame();
    games.forEach(({ game }) => game.answer('y', '1', 'b'));
    const [first, second] = snapshot();
    expect(first).not.toEqual(second);
  });
});
