import { describe, expect, it } from 'vitest';
import { COMBO_WINDOW, ComboTracker, comboPitchLevel, comboScoreMultiplier } from '../assets/scripts/core/combo';

describe('comboScoreMultiplier 连击得分倍率', () => {
  it('1 连不加成，2 连 1.1 倍，逐连递增', () => {
    expect(comboScoreMultiplier(1)).toBe(1);
    expect(comboScoreMultiplier(2)).toBeCloseTo(1.1);
    expect(comboScoreMultiplier(5)).toBeCloseTo(1.4);
  });

  it('达到上限后不再增长', () => {
    expect(comboScoreMultiplier(100, 2)).toBe(2);
    expect(comboScoreMultiplier(30, 1.5)).toBe(1.5);
  });

  it('refresh 只延长窗口，不增加计数；undoHit 恢复上一次状态', () => {
    const combo = new ComboTracker(2.2);
    expect(combo.hit(1)).toBe(1);
    expect(combo.hit(1.5)).toBe(2);
    combo.refresh(2.5);
    expect(combo.current).toBe(2);
    expect(combo.expired(4.6)).toBe(false);
    expect(combo.expired(4.8)).toBe(true);

    expect(combo.hit(4.71)).toBe(1);
    combo.undoHit();
    expect(combo.current).toBe(2);
    expect(combo.expired(4.75)).toBe(true);
  });
});

describe('ComboTracker 连击计数', () => {
  it('窗口内的连续消除会累积连击', () => {
    const combo = new ComboTracker();
    expect(combo.hit(1)).toBe(1);
    expect(combo.hit(1.3)).toBe(2);
    expect(combo.hit(1.5)).toBe(3);
    expect(combo.current).toBe(3);
  });

  it('超出窗口后从 1 重新开始', () => {
    const combo = new ComboTracker();
    combo.hit(1);
    combo.hit(1.2);
    expect(combo.hit(1.2 + COMBO_WINDOW + 0.01)).toBe(1);
  });

  it('reset 后清空连击', () => {
    const combo = new ComboTracker();
    combo.hit(1);
    combo.hit(1.1);
    combo.reset();
    expect(combo.current).toBe(0);
    expect(combo.hit(1.2)).toBe(1);
  });

  it('expired 只在窗口结束后为 true', () => {
    const combo = new ComboTracker();
    combo.hit(1);
    expect(combo.expired(1.2)).toBe(false);
    expect(combo.expired(1 + COMBO_WINDOW + 0.01)).toBe(true);
  });

  it('时间倒退时按新连击处理', () => {
    const combo = new ComboTracker();
    combo.hit(2);
    expect(combo.hit(1)).toBe(1);
  });
});

describe('comboPitchLevel 音高阶梯', () => {
  it('从 1 连开始逐级升高，并在最高档封顶', () => {
    expect(comboPitchLevel(1)).toBe(0);
    expect(comboPitchLevel(2)).toBe(1);
    expect(comboPitchLevel(3)).toBe(2);
    expect(comboPitchLevel(4)).toBe(3);
    expect(comboPitchLevel(99)).toBe(3);
  });

  it('小于 1 的值按最低档处理', () => {
    expect(comboPitchLevel(0)).toBe(0);
    expect(comboPitchLevel(-3)).toBe(0);
  });
});
