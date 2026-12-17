import { describe, expect, it } from 'vitest';
import { masteryOf, nextMastery } from '../assets/scripts/core/progress';

describe('模式精通等级', () => {
  it('按累计游玩次数划分青铜/白银/黄金', () => {
    expect(masteryOf(0)).toBe('青铜');
    expect(masteryOf(4)).toBe('青铜');
    expect(masteryOf(5)).toBe('白银');
    expect(masteryOf(14)).toBe('白银');
    expect(masteryOf(15)).toBe('黄金');
  });

  it('返回距离下一等级还差多少局', () => {
    expect(nextMastery(0)).toEqual({ level: '白银', remaining: 5 });
    expect(nextMastery(5)).toEqual({ level: '黄金', remaining: 10 });
    expect(nextMastery(15)).toBeNull();
  });
});
