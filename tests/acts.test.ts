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
    expect(first.scoreFactor).toBe(1);
    expect(first.energyFactor).toBe(1);
    expect(first.spawnSpecial).toBe(false);

    expect(timedActAt(39.9).index).toBe(1);
  });

  it('第二幕加入第六色制造压力，并小幅提高得分作为回报', () => {
    const second = timedActAt(40);
    expect(second.index).toBe(2);
    expect(second.colors).toBe(6);
    expect(second.scoreFactor).toBe(1.25);
    expect(second.spawnSpecial).toBe(false);
    expect(timedActAt(79.9).index).toBe(2);
  });

  it('第三幕得分能量双倍并刷新特殊泡泡', () => {
    const third = timedActAt(80);
    expect(third.index).toBe(3);
    expect(third.scoreFactor).toBe(2);
    expect(third.energyFactor).toBe(2);
    expect(third.spawnSpecial).toBe(true);
    expect(timedActAt(140).index).toBe(3);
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
  it('第三幕基础得分翻倍', () => {
    const engine = new PopEngine(small, 1);
    engine.setAct(timedActAt(80));
    engine.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    expect(engine.tap(1, 1)!.score).toBe(40);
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
});
