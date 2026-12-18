import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG } from '../assets/scripts/core/config';
import { THEMES } from '../assets/scripts/core/themes';
import {
  EMPTY_WEEKLY_STATE,
  WEEKLY_RULES,
  parseWeeklyState,
  recordWeeklyResult,
  serializeWeeklyState,
  weekKey,
  weeklyChallenge,
  weeklyConfig,
} from '../assets/scripts/core/weekly';

describe('每周挑战轮换', () => {
  it('ISO 周 key 稳定，同一周任何一天结果一致', () => {
    const monday = new Date(2026, 11, 14);
    const sunday = new Date(2026, 11, 20);
    expect(weekKey(monday)).toBe(weekKey(sunday));
    expect(weekKey(monday)).toBe('2026-W51');
    expect(weekKey(new Date(2026, 11, 21))).not.toBe('2026-W51');
  });

  it('同周固定种子与规则，跨周轮换规则和奖励', () => {
    const monday = new Date(2026, 11, 14);
    const sunday = new Date(2026, 11, 20);
    const a = weeklyChallenge(monday);
    const b = weeklyChallenge(sunday);
    expect(a.seed).toBe(b.seed);
    expect(a.rule.id).toBe(b.rule.id);
    expect(a.key).toBe(b.key);
    expect(a.target).toBeGreaterThan(0);
    expect(THEMES.some((theme) => theme.id === a.rewardTheme)).toBe(true);

    // 连续访问多周，规则必须轮换而不是固定一条
    const rules = new Set<string>();
    for (let week = 0; week < WEEKLY_RULES.length; week++) {
      const date = new Date(2027, 0, 4 + week * 7);
      rules.add(weeklyChallenge(date).rule.id);
    }
    expect(rules.size).toBe(WEEKLY_RULES.length);

    const next = weeklyChallenge(new Date(2026, 11, 21));
    expect(next.seed).not.toBe(a.seed);
    expect(next.rule.id).not.toBe(a.rule.id);
  });

  it('每周配置只覆盖本局参数，不修改默认配置', () => {
    const date = new Date(2026, 11, 14);
    const challenge = weeklyChallenge(date);
    const cfg = weeklyConfig(date);
    const expected = challenge.rule.apply({ ...DEFAULT_CONFIG });
    expect(cfg).toEqual(expected);
    // 默认配置保持原样，避免污染普通模式
    expect(DEFAULT_CONFIG.colors).toBe(5);
    expect(DEFAULT_CONFIG.timeLimit).toBe(120);
  });
});

describe('每周挑战成绩', () => {
  const key = '2026-W51';
  const target = 25000;

  it('未达目标只记录最佳，达到目标后标记已领取', () => {
    const first = recordWeeklyResult({ ...EMPTY_WEEKLY_STATE }, key, 18000, target);
    expect(first.cleared).toBe(false);
    expect(first.state.best).toBe(18000);
    expect(first.state.claimed).toBe(false);

    const second = recordWeeklyResult(first.state, key, 26000, target);
    expect(second.cleared).toBe(true);
    expect(second.state.best).toBe(26000);
    expect(second.state.claimed).toBe(true);

    // 已领取后再次达标不重复发奖
    const third = recordWeeklyResult(second.state, key, 40000, target);
    expect(third.cleared).toBe(false);
    expect(third.state.best).toBe(40000);
  });

  it('跨周自动重置最佳与领取状态', () => {
    const cleared = recordWeeklyResult({ ...EMPTY_WEEKLY_STATE }, key, 30000, target);
    const nextWeek = recordWeeklyResult(cleared.state, '2026-W52', 12000, target);
    expect(nextWeek.state.key).toBe('2026-W52');
    expect(nextWeek.state.best).toBe(12000);
    expect(nextWeek.state.claimed).toBe(false);
  });

  it('每周存档可以持久化，坏数据安全回退', () => {
    const state = recordWeeklyResult({ ...EMPTY_WEEKLY_STATE }, key, 30000, target).state;
    const parsed = parseWeeklyState(serializeWeeklyState(state));
    expect(parsed).toEqual(state);
    expect(parseWeeklyState('not json')).toEqual(EMPTY_WEEKLY_STATE);
    expect(parseWeeklyState(null)).toEqual(EMPTY_WEEKLY_STATE);
  });
});
