import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, GameConfig, timedActAt } from '../assets/scripts/core/config';
import { PopEngine } from '../assets/scripts/core/engine';

const small: GameConfig = {
  ...DEFAULT_CONFIG,
  rows: 3,
  cols: 3,
  refill: false,
  energyMax: 1e9,
};

describe('timedActAt 三幕节奏', () => {
  it('按 40/80 秒切幕，第一幕五色正常节奏', () => {
    const first = timedActAt(0);
    expect(first.index).toBe(1);
    expect(first.colors).toBe(5);
    expect(first.scoreFactor).toBe(0.95);
    expect(first.groupBonusFactor).toBe(1);
    expect(first.energyFactor).toBe(1);
    expect(first.spawnSpecial).toBe(false);

    expect(timedActAt(39.9).index).toBe(1);
  });

  it('第二幕加入第六色，用大群加成和更快充能抵消降速', () => {
    const second = timedActAt(40);
    expect(second.index).toBe(2);
    expect(second.colors).toBe(6);
    expect(second.scoreFactor).toBe(1.35);
    expect(second.groupBonusFactor).toBe(2);
    expect(second.energyFactor).toBe(1.25);
    expect(second.spawnSpecial).toBe(false);
    expect(timedActAt(79.9).index).toBe(2);
  });

  it('第三幕得分加成、能量双倍并刷新特殊泡泡', () => {
    const third = timedActAt(80);
    expect(third.index).toBe(3);
    expect(third.overtime).toBe(false);
    expect(third.scoreFactor).toBe(2.05);
    expect(third.groupBonusFactor).toBe(1);
    expect(third.energyFactor).toBe(2);
    expect(third.spawnSpecial).toBe(true);
    expect(timedActAt(140).index).toBe(3);
  });

  it('超过基础时长进入补时：得分与能量不再双倍', () => {
    const overtime = timedActAt(120);
    expect(overtime.index).toBe(3);
    expect(overtime.overtime).toBe(true);
    expect(overtime.scoreFactor).toBe(1);
    expect(overtime.groupBonusFactor).toBe(1);
    expect(overtime.energyFactor).toBe(1);
    expect(overtime.short).toBe('加时赛');

    const engine = new PopEngine(small, 1);
    engine.setAct(timedActAt(120));
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    expect(engine.tap(1, 1)!.score).toBe(20);
  });

  it('词条提高基础颜色数时也封顶 6 色', () => {
    expect(timedActAt(0, 6).colors).toBe(6);
    expect(timedActAt(40, 6).colors).toBe(6);
    expect(timedActAt(80, 6).colors).toBe(6);
  });

  it('时间延长时三幕边界等比放宽', () => {
    // 135 秒对局：第一幕 0–45，第二幕 45–90，第三幕 90 之后
    expect(timedActAt(44, 5, 135).index).toBe(1);
    expect(timedActAt(46, 5, 135).index).toBe(2);
    expect(timedActAt(88, 5, 135).index).toBe(2);
    expect(timedActAt(92, 5, 135).index).toBe(3);
  });
});

describe('引擎应用三幕效果', () => {
  it('第一幕得分轻微收敛 5%', () => {
    const engine = new PopEngine(small, 1);
    engine.setAct(timedActAt(0));
    engine.load([1, 1, 1, 4, 5, 6, 7, 8, 9]);
    // 3 连基础分 10 × (3 + 8) = 110，第一幕 ×0.95 = 105
    expect(engine.tap(0, 0)!.score).toBe(105);
  });

  it('第二幕起手大群加成翻倍，自动连锁不重复放大', () => {
    const engine = new PopEngine(small, 1);
    engine.setAct(timedActAt(40));
    engine.load([1, 1, 1, 4, 5, 6, 7, 8, 9]);
    // 3 连：10 × (3 + 16) = 190，再乘第二幕 1.35 → 257
    expect(engine.tap(0, 0)!.score).toBe(257);
  });

  it('第三幕整体得分翻倍', () => {
    const engine = new PopEngine(small, 1);
    engine.setAct(timedActAt(80));
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    expect(engine.tap(1, 1)!.score).toBe(41);
  });

  it('第三幕能量获取双倍，且上限同步放大', () => {
    const cfg: GameConfig = {
      ...small,
      energyMax: 10000,
      energyPerBubble: 10,
      energyPerChain: 0,
      energyGroupBonus: 0,
      energyGainCap: 35,
    };
    const engine = new PopEngine(cfg, 1);
    engine.setAct(timedActAt(80));
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    // 基础 20，第三幕 ×2 = 40；上限也从 35 放大到 70
    expect(engine.tap(1, 1)!.energy).toBe(40);
  });

  it('特殊泡泡被捏破时额外给分与能量', () => {
    const cfg: GameConfig = {
      ...small,
      energyMax: 10000,
      energyPerBubble: 2,
      energyPerChain: 0,
      energyGroupBonus: 0,
    };
    const engine = new PopEngine(cfg, 1);
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    engine.setSpecial(5, 'star');
    const result = engine.tap(1, 1)!;
    expect(result.score).toBe(20 + 60);
    expect(result.energy).toBe(2 * 2 + 12);
    expect(engine.specials().size).toBe(0);
  });

  it('restart 会清掉特殊泡泡标记', () => {
    const engine = new PopEngine(DEFAULT_CONFIG, 1);
    engine.setSpecial(0, 'star');
    expect(engine.specials().size).toBe(1);
    engine.restart(2);
    expect(engine.specials().size).toBe(0);
  });

  it('换幕会清空能量与冷却，让下一幕重新蓄能', () => {
    const cfg: GameConfig = { ...small, energyMax: 100, energyPerBubble: 10 };
    const engine = new PopEngine(cfg, 1);
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    engine.tap(1, 1);
    expect(engine.energy).toBeGreaterThan(0);
    engine.setAct(timedActAt(40));
    expect(engine.energy).toBe(0);
    expect(engine.cooldownLeft).toBe(0);
  });

  it('forceOverdrive 每幕只能补发一次', () => {
    const engine = new PopEngine(small, 1);
    engine.load([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const first = engine.forceOverdrive()!;
    expect(first.overdrive).toBe(true);
    expect(first.blastScore).toBe(9 * small.scorePerBubble);
    expect(engine.overdriveCount).toBe(1);
    expect(engine.actOverdrives).toEqual([1, 0, 0]);
    expect(engine.forceOverdrive()).toBeNull();
  });

  it('换幕后 forceOverdrive 重新可用', () => {
    const engine = new PopEngine(small, 1);
    engine.load([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    engine.forceOverdrive();
    engine.setAct(timedActAt(40));
    const second = engine.forceOverdrive();
    expect(second).not.toBeNull();
    expect(engine.actOverdrives).toEqual([1, 1, 0]);
    expect(engine.overdriveCount).toBe(2);
  });
});
