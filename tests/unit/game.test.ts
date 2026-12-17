import { beforeEach, describe, expect, it } from 'vitest';
import { Game, GRACE_MS } from '../../src/server/game/game.ts';
import { pointsFor } from '../../src/server/game/scoring.ts';
import type { GameSettings, Question, Quiz } from '../../src/shared/game.ts';

const question = (id: string, correct = 'a', timeLimit: number | null = 20): Question => ({
  id,
  kind: 'choice',
  text: `Câu ${id}`,
  options: ['a', 'b', 'c'].map((o) => ({ id: o, text: `Đáp án ${o}` })),
  correctId: correct,
  timeLimit,
  multiplier: 1,
  image: null,
});
const quiz = (...questions: Question[]): Quiz => ({ title: 'Thử', questions });

let now: number;
beforeEach(() => {
  now = 1_000_000;
});

function create(
  q: Quiz = quiz(question('1'), question('2')),
  settings: Partial<GameSettings> = {},
  random?: () => number,
) {
  const game = new Game(q, {
    now: () => now,
    settings: { autoAdvance: false, ...settings },
    ...(random && { random }),
  });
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

describe('câu nhân điểm', () => {
  it('nhân điểm câu đúng, câu sai vẫn 0, và báo hệ số từ lúc đếm ngược', () => {
    const { game, view, next, wait } = create(quiz({ ...question('1'), multiplier: 3 }));
    ['x', 'y'].forEach((id) => game.addPlayer(id, id));
    next();
    expect(view('x').question?.multiplier).toBe(3);
    wait(3000);
    wait(10_000);
    game.answer('x', '1', 'a');
    game.answer('y', '1', 'b');
    expect([view('x').score, view('y').score]).toEqual([2250, 0]);
  });

  it('vẫn nhân khi không giới hạn giờ', () => {
    expect(pointsFor(99_999, null, 2)).toBe(2000);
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

  it('bảng xếp hạng ghi điểm vừa cộng và hạng trước đó', () => {
    const { game, next, wait, begin } = create(quiz(question('1'), question('2'), question('3')));
    begin('x', 'y');
    game.answer('x', '1', 'a');
    game.answer('y', '1', 'b');
    next();
    expect(game.hostView().ranking).toMatchObject([
      { id: 'x', gained: 1000, previousRank: null },
      { id: 'y', gained: 0, previousRank: null },
    ]);
    next();
    wait(3000);
    game.answer('y', '2', 'a');
    wait(5000);
    game.answer('x', '2', 'b');
    next();
    // Bằng điểm và bằng thời gian nên cùng hạng 1.
    expect(game.hostView().ranking).toMatchObject([
      { id: 'x', rank: 1, gained: 0, previousRank: 1 },
      { id: 'y', rank: 1, gained: 1000, previousRank: 2 },
    ]);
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

describe('cài đặt', () => {
  it('tự chuyển qua đáp án và bảng xếp hạng, dừng ở podium', () => {
    const { game, wait, begin } = create(undefined, { autoAdvance: true });
    begin('x');
    game.answer('x', '1', 'a');
    expect(game.hostView()).toMatchObject({ phase: 'reveal', duration: 6 });
    wait(5999);
    expect(game.phase).toBe('reveal');
    wait(1);
    expect(game.hostView()).toMatchObject({ phase: 'leaderboard', duration: 5 });
    wait(5000);
    expect(game.phase).toBe('intro');
    wait(3000);
    game.answer('x', '2', 'a');
    wait(6000);
    expect(game.phase).toBe('podium');
    expect(game.timerAt).toBeNull();
  });

  it('tắt bảng xếp hạng thì sang thẳng câu sau', () => {
    const { game, next, begin } = create(undefined, { showLeaderboard: false });
    begin('x');
    game.answer('x', '1', 'a');
    next();
    expect(game.hostView()).toMatchObject({ phase: 'intro', questionNumber: 2 });
  });

  it('tạm dừng giữ nguyên màn hình, tiếp tục thì đếm lại từ đầu', () => {
    const { game, wait, begin } = create(undefined, { autoAdvance: true });
    begin('x');
    game.setPaused(game.hostView().step, true); // Không có tác dụng khi đang trả lời.
    expect(game.timerAt).not.toBeNull();
    game.answer('x', '1', 'a');
    const { step } = game.hostView();
    wait(4000);
    game.setPaused(step - 1, true); // Lệnh cũ.
    expect(game.timerAt).not.toBeNull();
    game.setPaused(step, true);
    wait(60_000);
    expect(game.phase).toBe('reveal');
    game.setPaused(step, false);
    wait(5999);
    expect(game.phase).toBe('reveal');
    wait(1);
    expect(game.phase).toBe('leaderboard');
  });

  it('không tự chuyển khi host vắng mặt, và đếm lại khi host quay về', () => {
    const { game, wait, begin } = create(undefined, { autoAdvance: true });
    begin('x');
    game.setHostConnected(false);
    wait(20_000 + GRACE_MS);
    expect(game.phase).toBe('reveal');
    wait(60_000);
    expect(game.phase).toBe('reveal');
    game.setHostConnected(true);
    game.tick();
    expect(game.phase).toBe('reveal');
    wait(6000);
    expect(game.phase).toBe('leaderboard');
  });

  it.each([
    [10, 10],
    ['none', null],
    ['quiz', 20],
  ] as const)('thời gian trả lời %s cho ra %s giây', (timeLimit, duration) => {
    const { game, begin } = create(undefined, { timeLimit });
    begin('x');
    expect(game.hostView()).toMatchObject({ phase: 'answering', duration });
  });

  it('đổi thời gian trả lời thì điểm tính theo thời gian mới', () => {
    const { game, view, wait, begin } = create(undefined, { timeLimit: 10 });
    begin('x');
    wait(5000);
    game.answer('x', '1', 'a');
    expect(view('x').score).toBe(750);
  });

  it('trộn câu và đáp án nhưng vẫn chấm đúng, không trộn câu đúng/sai', () => {
    const yesNo: Question = { ...question('2'), kind: 'boolean' };
    const settings = { shuffleQuestions: true, shuffleOptions: true };
    const { game, view, next, wait, begin } = create(quiz(question('1'), yesNo), settings, () => 0);
    begin('x');
    const ids = () => view('x').question?.options.map((o) => o.id);
    expect(view('x').question?.id).toBe('2');
    expect(ids()).toEqual(['a', 'b', 'c']);
    game.answer('x', '2', 'a');
    next();
    next();
    wait(3000);
    expect(view('x').question?.id).toBe('1');
    expect(ids()).toEqual(['b', 'c', 'a']);
    game.answer('x', '1', 'a');
    expect(view('x').result?.correct).toBe(true);
  });

  it('không đổi được sau khi bắt đầu', () => {
    const { game, begin } = create();
    begin('x');
    expect(() => game.setSettings(game.settings)).toThrow('trước khi bắt đầu');
  });
});

describe('podium', () => {
  const places = (game: Game) => game.hostView().ranking.map((p) => [p.id, p.podiumPlace]);

  it('người đồng hạng cùng lên bục, và host với điện thoại luôn khớp nhau', () => {
    const { game, view, next, begin } = create(quiz(question('1', 'a', null)));
    begin('a', 'b', 'c', 'd', 'e');
    ['a', 'b', 'c', 'd'].forEach((id) => game.answer(id, '1', 'a'));
    game.answer('e', '1', 'b');
    next();
    expect(game.phase).toBe('podium');
    expect(places(game)).toEqual([['a', 1], ['b', 1], ['c', 1], ['d', 1], ['e', null]]);
    for (const [id, place] of places(game)) expect(view(String(id)).podiumPlace).toBe(place);
  });

  it('không ai ghi điểm thì không ai lên bục', () => {
    const { game, next, begin } = create(quiz(question('1')));
    begin('x', 'y');
    next();
    next();
    expect(places(game)).toEqual([['x', null], ['y', null]]);
  });

  it('gửi kèm giờ server và lúc bắt đầu để tính phần còn lại khi vào lại', () => {
    const { game, view, next, begin } = create(quiz(question('1')));
    begin('x');
    game.answer('x', '1', 'a');
    next();
    const started = now;
    now += 5000;
    expect(game.hostView()).toMatchObject({ startedAt: started, now: started + 5000 });
    expect(view('x')).toMatchObject({ startedAt: started, now: started + 5000 });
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
