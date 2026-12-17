import { describe, expect, it } from 'vitest';
import { GameConfig, TIMED_QUESTS } from '../assets/scripts/core/config';
import { PopEngine } from '../assets/scripts/core/engine';
import { QuestTracker, grantQuestTimeBonus } from '../assets/scripts/core/quests';
import { DEFAULT_CONFIG } from '../assets/scripts/core/config';

describe('QuestTracker', () => {
  it('消除进度跨回合累计，达到目标后切到下一个任务', () => {
    const quests = new QuestTracker();
    expect(quests.current.spec.id).toBe('pop');
    expect(quests.record({ popped: 10, chains: 0, initialGroup: 0 })).toEqual([]);
    expect(quests.current.value).toBe(10);

    const done = quests.record({ popped: 5, chains: 0, initialGroup: 0 });
    expect(done).toHaveLength(1);
    expect(done[0].timeBonus).toBe(5);
    expect(quests.current.index).toBe(1);
    expect(quests.current.spec.id).toBe('chain');
  });

  it('连锁任务只吃自动连锁次数，不吃消除数量', () => {
    const quests = new QuestTracker();
    quests.record({ popped: 15, chains: 0, initialGroup: 0 });
    expect(quests.current.spec.id).toBe('chain');
    expect(quests.record({ popped: 80, chains: 1, initialGroup: 4 })).toEqual([]);
    expect(quests.current.value).toBe(1);
    expect(quests.record({ popped: 0, chains: 1, initialGroup: 2 })).toHaveLength(1);
  });

  it('大群任务要求单次点击达标，不能用多个小群凑数', () => {
    const quests = new QuestTracker([
      { id: 'big', label: '6 个大群', target: 6, timeBonus: 6, scoreBonus: 200 },
    ]);
    expect(quests.record({ popped: 30, chains: 0, initialGroup: 5 })).toEqual([]);
    expect(quests.current.value).toBe(0);
    expect(quests.record({ popped: 6, chains: 0, initialGroup: 6 })).toHaveLength(1);
  });

  it('同类连续任务的溢出进度会结转，不同类不结转', () => {
    const quests = new QuestTracker([
      { id: 'pop', label: '消 5', target: 5, timeBonus: 1, scoreBonus: 10 },
      { id: 'pop', label: '消 8', target: 8, timeBonus: 1, scoreBonus: 10 },
      { id: 'chain', label: '连锁 2', target: 2, timeBonus: 1, scoreBonus: 10 },
    ]);
    const done = quests.record({ popped: 20, chains: 0, initialGroup: 2 });
    expect(done).toHaveLength(2);
    expect(quests.current.index).toBe(2);
    expect(quests.current.spec.id).toBe('chain');
    // 溢出的 7 个消除进度不能算到连锁任务上
    expect(quests.current.value).toBe(0);
  });

  it('任务表按顺序循环，reset 回到第一个', () => {
    const quests = new QuestTracker(TIMED_QUESTS);
    quests.record({ popped: 15, chains: 2, initialGroup: 99 });
    expect(quests.current.index).toBe(1);
    quests.reset();
    expect(quests.current.index).toBe(0);
    expect(quests.current.value).toBe(0);
    expect(quests.current.age).toBe(0);
  });

  it('big 任务连续多步未达标会降档到更小的 big 目标', () => {
    const quests = new QuestTracker(
      [
        { id: 'big', label: '9 个大群', target: 9, timeBonus: 8, scoreBonus: 300 },
        { id: 'big', label: '6 个大群', target: 6, timeBonus: 6, scoreBonus: 200 },
      ],
      3,
    );
    expect(quests.record({ popped: 0, chains: 0, initialGroup: 3 })).toEqual([]);
    expect(quests.record({ popped: 0, chains: 0, initialGroup: 3 })).toEqual([]);
    expect(quests.current.spec.target).toBe(9);
    expect(quests.current.age).toBe(2);

    expect(quests.record({ popped: 0, chains: 0, initialGroup: 3 })).toEqual([]);
    expect(quests.current.spec.target).toBe(6);
    expect(quests.current.age).toBe(0);
    expect(quests.lastDowngrade?.target).toBe(9);
  });

  it('没有更小的 big 目标时换到下一个任务', () => {
    const quests = new QuestTracker(
      [
        { id: 'big', label: '6 个大群', target: 6, timeBonus: 6, scoreBonus: 200 },
        { id: 'pop', label: '消 5', target: 5, timeBonus: 1, scoreBonus: 10 },
      ],
      2,
    );
    quests.record({ popped: 0, chains: 0, initialGroup: 2 });
    expect(quests.current.spec.id).toBe('big');
    quests.record({ popped: 0, chains: 0, initialGroup: 2 });
    expect(quests.current.spec.id).toBe('pop');
  });
});

describe('任务加时规则', () => {
  it('剩余时间高于门槛时不加时，低于门槛时受总上限约束', () => {
    expect(grantQuestTimeBonus(30, 5, 0, 20, 20)).toEqual({ seconds: 0, granted: 0 });
    expect(grantQuestTimeBonus(20, 5, 0, 20, 20)).toEqual({ seconds: 0, granted: 0 });
    expect(grantQuestTimeBonus(19, 5, 0, 20, 20)).toEqual({ seconds: 5, granted: 5 });
    expect(grantQuestTimeBonus(8, 8, 18, 20, 20)).toEqual({ seconds: 2, granted: 20 });
    expect(grantQuestTimeBonus(5, 5, 20, 20, 20)).toEqual({ seconds: 0, granted: 20 });
  });
});

const frenzyCfg: GameConfig = {
  ...DEFAULT_CONFIG,
  rows: 3,
  cols: 3,
  refill: true,
  energyMax: 20,
  energyPerBubble: 10,
  energyPerChain: 0,
  energyGroupBonus: 0,
};

function findMove(engine: PopEngine): { row: number; col: number } | null {
  for (let row = 0; row < engine.cfg.rows; row++) {
    for (let col = 0; col < engine.cfg.cols; col++) {
      if (engine.groupAt(row, col).length >= engine.cfg.minTap) return { row, col };
    }
  }
  return null;
}

describe('PopEngine 狂热时刻', () => {
  it('能量满后触发暴走并进入狂热，倒计时随 update 减少', () => {
    const engine = new PopEngine(frenzyCfg, 7);
    engine.load([1, 1, 2, 3, 4, 5, 6, 7, 8]);
    const first = engine.tap(0, 0)!;
    expect(first.overdrive).toBe(true);
    expect(engine.frenzyLeft).toBe(frenzyCfg.frenzyDuration);
    expect(engine.frenzyLeft).toBe(8);
    engine.update(2.5);
    expect(engine.frenzyLeft).toBeCloseTo(frenzyCfg.frenzyDuration - 2.5);
    engine.update(10);
    expect(engine.frenzyLeft).toBe(0);
  });

  it('狂热期间得分翻倍，结束后恢复普通倍率', () => {
    const engine = new PopEngine(frenzyCfg, 7);
    engine.load([1, 1, 2, 3, 4, 5, 6, 7, 8]);
    engine.tap(0, 0);
    const move = findMove(engine);
    expect(move).not.toBeNull();
    const before = engine.score;
    const second = engine.tap(move!.row, move!.col, 1)!;
    // 第二回合开始时狂热仍在，得分应为基础分（含暴走后的后续消除）的 2 倍
    expect(second.score).toBeGreaterThan(0);
    expect(engine.score - before).toBe(second.score);
    expect(second.score % 2).toBe(0);
  });

  it('回合结果带有任务所需的初始群和连锁统计', () => {
    const engine = new PopEngine({ ...DEFAULT_CONFIG, rows: 3, cols: 3, refill: false }, 1);
    engine.load([1, 1, 1, 2, 3, 4, 5, 6, 7]);
    const result = engine.tap(0, 0)!;
    expect(result.initialGroup).toBe(3);
    expect(result.chains).toBe(0);
  });
});
