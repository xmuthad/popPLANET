import { describe, expect, it } from 'vitest';
import { hasMove } from '../assets/scripts/core/board';
import { DEFAULT_CONFIG, GameConfig, timedActAt } from '../assets/scripts/core/config';
import { PopEngine } from '../assets/scripts/core/engine';

/** 3×3 精确局面的测试配置：关闭补充和暴走，保持结果可断言 */
const small: GameConfig = {
  ...DEFAULT_CONFIG,
  rows: 3,
  cols: 3,
  refill: false,
  energyMax: 1e9,
};

const blastCfg: GameConfig = {
  ...DEFAULT_CONFIG,
  rows: 3,
  cols: 3,
  refill: true,
  energyMax: 20,
  energyPerBubble: 10,
  energyPerChain: 0,
};

function makeEngine(cells: number[], cfg: GameConfig = small, seed = 1): PopEngine {
  const engine = new PopEngine(cfg, seed);
  engine.load(cells);
  return engine;
}

const colorsOf = (cells: ArrayLike<number>) => Array.from(cells);

describe('PopEngine.tap', () => {
  it('群太小时不消除，也不改变状态', () => {
    const engine = makeEngine([1, 2, 2, 3, 4, 5, 1, 3, 4]);
    expect(engine.tap(0, 0)).toBeNull();
    expect(engine.score).toBe(0);
    expect(engine.moves).toBe(0);
    expect(engine.state).toBe('playing');
  });

  it('点击空白格返回 null', () => {
    const engine = makeEngine([0, 2, 1, 2, 1, 2, 1, 2, 1]);
    expect(engine.tap(0, 0)).toBeNull();
  });

  it('消除两个泡泡得 20 分，不触发连锁', () => {
    //     3 4 5        3 · ·
    //     1 2 2   →    1 4 5
    //     6 7 8        6 7 8
    const engine = makeEngine([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    const result = engine.tap(1, 1);
    expect(result).not.toBeNull();
    expect(result!.score).toBe(20);
    expect(result!.maxChain).toBe(1);
    expect(result!.popped).toBe(2);
    expect(result!.overdrive).toBe(false);
    expect(result!.events).toEqual([
      { kind: 'pop', cells: [4, 5], chain: 1, score: 20, isAuto: false, isSuper: false },
      {
        kind: 'fall',
        moves: [
          { from: 1, to: 4, color: 4 },
          { from: 2, to: 5, color: 5 },
        ],
      },
    ]);
    expect(colorsOf(engine.board.cells)).toEqual([3, 0, 0, 1, 4, 5, 6, 7, 8]);
    expect(engine.score).toBe(20);
  });

  it('只消掉顶行时没有下落事件', () => {
    const engine = makeEngine([1, 2, 2, 3, 4, 5, 6, 7, 8]);
    const result = engine.tap(0, 1);
    expect(result!.events).toHaveLength(1);
    expect(colorsOf(engine.board.cells)).toEqual([1, 0, 0, 3, 4, 5, 6, 7, 8]);
  });

  it('下落后新形成的三个同色泡泡自动消除，并按连锁倍率计分', () => {
    //     2 1 3        2 · 3        2 · 1        · · ·
    //     3 5 2   →    3 · 2   →    3 · 1   →    · · 3
    //     1 5 1        1 · 1        1 1 1        2 3 ·
    const engine = makeEngine([2, 1, 3, 3, 5, 2, 1, 5, 1]);
    const result = engine.tap(1, 1);
    expect(result).not.toBeNull();
    expect(result!.events).toEqual([
      expect.objectContaining({ kind: 'pop', chain: 1, score: 20, isAuto: false, cells: [4, 7] }),
      { kind: 'fall', moves: [{ from: 1, to: 7, color: 1 }] },
      expect.objectContaining({ kind: 'pop', chain: 2, score: 60, isAuto: true, cells: [6, 7, 8] }),
      {
        kind: 'fall',
        moves: [
          { from: 3, to: 6, color: 3 },
          { from: 0, to: 3, color: 2 },
          { from: 5, to: 8, color: 2 },
          { from: 2, to: 5, color: 3 },
        ],
      },
    ]);
    expect(result!.maxChain).toBe(2);
    expect(result!.popped).toBe(5);
    expect(result!.score).toBe(80);
    expect(engine.score).toBe(80);
    expect(colorsOf(engine.board.cells)).toEqual([0, 0, 0, 2, 0, 3, 3, 0, 2]);
  });

  it('连锁达到阈值时标记超级消除', () => {
    const cells = [2, 1, 3, 3, 5, 2, 1, 5, 1];
    const superFlags = (engine: PopEngine): boolean[] =>
      engine.tap(1, 1)!.events.flatMap((e) => (e.kind === 'pop' ? [e.isSuper] : []));

    expect(superFlags(makeEngine(cells, { ...small, superChain: 4 }))).toEqual([false, false]);
    expect(superFlags(makeEngine(cells, { ...small, superChain: 2 }))).toEqual([false, true]);
  });

  it('连锁倍率受上限约束', () => {
    const engine = makeEngine([2, 1, 3, 3, 5, 2, 1, 5, 1], { ...small, chainMultiplierCap: 1 });
    expect(engine.tap(1, 1)!.score).toBe(50);
  });
});

describe('PopEngine 死局', () => {
  it('关闭补充后没有可点群时进入结束状态', () => {
    const engine = makeEngine([2, 1, 3, 3, 5, 2, 1, 5, 1]);
    const result = engine.tap(1, 1);
    expect(result).not.toBeNull();
    expect(hasMove(engine.board, 2)).toBe(false);
    expect(engine.state).toBe('over');
    expect(engine.endReason).toBe('dead');
    expect(engine.tap(0, 0)).toBeNull();
  });

  it('关闭补充后清空棋盘也会结束', () => {
    const engine = makeEngine([1, 1, 0, 0, 0, 0, 0, 0, 0]);
    engine.tap(0, 0);
    expect(colorsOf(engine.board.cells).every((color) => color === 0)).toBe(true);
    expect(engine.state).toBe('over');
    expect(engine.endReason).toBe('dead');
  });
});

describe('PopEngine 结束原因', () => {
  it('限时结束记录 time，且不会覆盖已经发生的死局结束', () => {
    const engine = makeEngine([1, 1, 0, 0, 0, 0, 0, 0, 0]);
    engine.endRun('time');
    expect(engine.state).toBe('over');
    expect(engine.endReason).toBe('time');
    expect(engine.tap(0, 0)).toBeNull();

    const dead = makeEngine([1, 1, 0, 0, 0, 0, 0, 0, 0]);
    dead.tap(0, 0);
    expect(dead.endReason).toBe('dead');
    dead.endRun('time');
    expect(dead.endReason).toBe('dead');
  });

  it('restart 会清空结束原因', () => {
    const engine = makeEngine([1, 1, 0, 0, 0, 0, 0, 0, 0]);
    engine.endRun('time');
    engine.restart(2);
    expect(engine.state).toBe('playing');
    expect(engine.endReason).toBeNull();
  });
});

describe('PopEngine 能量与暴走', () => {
  it('消除泡泡会累积能量', () => {
    const cfg = { ...small, energyMax: 1000, energyPerBubble: 10, energyPerChain: 0 };
    const engine = makeEngine([3, 4, 5, 1, 2, 2, 6, 7, 8], cfg);
    const result = engine.tap(1, 1)!;
    expect(result.energy).toBe(20);
    expect(engine.energy).toBe(20);
  });

  it('能量满时清空棋盘并获得暴走奖励分', () => {
    const engine = makeEngine([1, 1, 2, 3, 4, 5, 6, 7, 8], blastCfg);
    const result = engine.tap(0, 0)!;

    expect(result.overdrive).toBe(true);
    expect(result.energy).toBe(0);
    expect(engine.energy).toBe(0);
    expect(engine.overdriveCount).toBe(1);

    const blast = result.events.find((e) => e.kind === 'overdrive');
    expect(blast).toBeDefined();
    expect(result.blastScore).toBe(9 * blastCfg.scorePerBubble);
    expect((blast as { score: number }).score).toBe(result.blastScore);

    // 清空后立即补满，棋盘不再有空格
    expect(colorsOf(engine.board.cells).every((c) => c !== 0)).toBe(true);

    // 暴走事件后面一定跟着补满的下落
    const index = result.events.indexOf(blast!);
    expect(result.events[index + 1].kind).toBe('fall');
  });

  it('同一幕内最多触发一次大招', () => {
    const engine = makeEngine([1, 1, 2, 3, 4, 5, 6, 7, 8], blastCfg);
    engine.tap(0, 0);
    expect(engine.overdriveCount).toBe(1);
    expect(engine.actOverdrives).toEqual([1, 0, 0]);

    // 同一幕内即使能量再次充满，也不会触发第二发
    engine.update(engine.cfg.overdriveCooldown);
    engine.energy = engine.cfg.energyMax;
    engine.cooldownLeft = 0;
    let best: number[] = [];
    for (let i = 0; i < engine.board.cells.length; i++) {
      const group = engine.groupAt((i / 3) | 0, i % 3);
      if (group.length > best.length) best = group;
    }
    const second = engine.tap((best[0] / 3) | 0, best[0] % 3)!;
    expect(second.overdrive).toBe(false);
    expect(engine.overdriveCount).toBe(1);
    expect(engine.energy).toBe(0);
  });

  it('换幕重置能量后可以再打一发大招', () => {
    const engine = makeEngine([1, 1, 2, 3, 4, 5, 6, 7, 8], blastCfg);
    engine.setAct(timedActAt(40));
    expect(engine.energy).toBe(0);
    expect(engine.act.index).toBe(2);
    engine.energy = engine.cfg.energyMax;
    engine.cooldownLeft = 0;
    const result = engine.tap(0, 0)!;
    expect(result.overdrive).toBe(true);
    expect(engine.actOverdrives).toEqual([0, 1, 0]);
    expect(engine.energy).toBe(0);
  });

  it('暴走冷却期间能量获取减半且不会立刻再次暴走', () => {
    const engine = makeEngine([1, 1, 2, 3, 4, 5, 6, 7, 8], blastCfg);
    engine.tap(0, 0);
    expect(engine.cooldownLeft).toBe(blastCfg.overdriveCooldown);

    let best: number[] = [];
    for (let i = 0; i < engine.board.cells.length; i++) {
      const group = engine.groupAt((i / 3) | 0, i % 3);
      if (group.length > best.length) best = group;
    }
    const second = engine.tap((best[0] / 3) | 0, best[0] % 3)!;
    expect(second.overdrive).toBe(false);
    expect(engine.overdriveCount).toBe(1);
    expect(second.energy).toBeLessThanOrEqual(blastCfg.energyMax);
  });

  it('单回合能量获取受上限约束', () => {
    const cfg: GameConfig = {
      ...small,
      energyMax: 1000,
      energyPerBubble: 100,
      energyGroupBonus: 0,
      energyPerChain: 0,
      energyGainCap: 30,
    };
    const engine = makeEngine([3, 4, 5, 1, 2, 2, 6, 7, 8], cfg);
    const result = engine.tap(1, 1)!;
    expect(result.energy).toBe(30);
    expect(engine.energy).toBe(30);
  });

  it('统计本局累计消除数和最大连锁', () => {
    const engine = makeEngine([2, 1, 3, 3, 5, 2, 1, 5, 1]);
    const result = engine.tap(1, 1)!;
    expect(engine.totalPopped).toBe(result.popped);
    expect(engine.bestChain).toBe(2);
  });
});

describe('PopEngine 持续补充', () => {
  it('每回合结束后棋盘保持满格', () => {
    const cfg = { ...DEFAULT_CONFIG, rows: 3, cols: 3, energyMax: 1e9 };
    const engine = new PopEngine(cfg, 3);
    for (let i = 0; i < 8 && engine.state === 'playing'; i++) {
      let best: number[] = [];
      for (let j = 0; j < engine.board.cells.length; j++) {
        const group = engine.groupAt((j / 3) | 0, j % 3);
        if (group.length > best.length) best = group;
      }
      engine.tap((best[0] / 3) | 0, best[0] % 3);
      expect(colorsOf(engine.board.cells).every((c) => c !== 0)).toBe(true);
    }
  });
});

describe('PopEngine 连锁上限', () => {
  it('达到 maxChain 后停止连锁', () => {
    const cfg = { ...small, maxChain: 1 };
    const engine = makeEngine([2, 1, 3, 3, 5, 2, 1, 5, 1], cfg);
    const result = engine.tap(1, 1)!;
    expect(result.maxChain).toBe(1);
    const pops = result.events.filter((e) => e.kind === 'pop');
    expect(pops).toHaveLength(1);
  });
});

describe('PopEngine 时间结束', () => {
  it('endRun 后进入结束状态且不能再操作', () => {
    const engine = makeEngine([1, 1, 2, 3, 4, 5, 6, 7, 8]);
    engine.endRun();
    expect(engine.state).toBe('over');
    expect(engine.tap(0, 0)).toBeNull();
  });

  it('restart 重置分数、能量和暴走次数', () => {
    const engine = new PopEngine(DEFAULT_CONFIG, 9);
    engine.score = 999;
    engine.energy = 80;
    engine.overdriveCount = 3;
    engine.endRun();
    engine.restart(77);
    expect(engine.score).toBe(0);
    expect(engine.moves).toBe(0);
    expect(engine.state).toBe('playing');
    expect(engine.energy).toBe(0);
    expect(engine.overdriveCount).toBe(0);
    expect(hasMove(engine.board, 2)).toBe(true);
    const first = colorsOf(engine.board.cells);
    engine.restart(77);
    expect(colorsOf(engine.board.cells)).toEqual(first);
  });

  it('load 重置能量', () => {
    const engine = new PopEngine(DEFAULT_CONFIG, 9);
    engine.energy = 80;
    engine.overdriveCount = 2;
    engine.endRun();
    engine.load(new Array(81).fill(1));
    expect(engine.energy).toBe(0);
    expect(engine.overdriveCount).toBe(0);
    expect(engine.state).toBe('playing');
  });
});

describe('PopEngine 可复现性', () => {
  const cfg: GameConfig = { ...DEFAULT_CONFIG, energyMax: 1e9 };

  function playGreedy(engine: PopEngine, taps: number): unknown[] {
    const log: unknown[] = [];
    for (let step = 0; step < taps; step++) {
      let best: number[] = [];
      for (let i = 0; i < engine.board.cells.length; i++) {
        const group = engine.groupAt((i / engine.cfg.cols) | 0, i % engine.cfg.cols);
        if (group.length > best.length) best = group;
      }
      const target = best[0];
      log.push(engine.tap((target / engine.cfg.cols) | 0, target % engine.cfg.cols));
    }
    log.push(engine.score, colorsOf(engine.board.cells));
    return log;
  }

  it('相同种子和操作得到完全相同的结果', () => {
    const a = playGreedy(new PopEngine(cfg, 123), 40);
    const b = playGreedy(new PopEngine(cfg, 123), 40);
    expect(a).toEqual(b);
  });

  it('普通回合的 消除 → 下落 严格交替', () => {
    const engine = new PopEngine(cfg, 5);
    for (let step = 0; step < 20; step++) {
      let best: number[] = [];
      for (let i = 0; i < 81; i++) {
        const group = engine.groupAt((i / 9) | 0, i % 9);
        if (group.length > best.length) best = group;
      }
      const target = best[0];
      const result = engine.tap((target / 9) | 0, target % 9);
      expect(result).not.toBeNull();
      const kinds = result!.events.map((e) => e.kind);
      for (let k = 0; k < kinds.length; k++) {
        expect(kinds[k]).toBe(k % 2 === 0 ? 'pop' : 'fall');
      }
      // 暴走关闭时不应出现额外事件
      expect(kinds).not.toContain('overdrive');
    }
  });
});
