import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_COUNT,
  EMPTY_ACHIEVEMENT_STATE,
  parseAchievementState,
  recordAchievementRun,
  serializeAchievementState,
} from '../assets/scripts/core/achievements';
import type { RunSummary } from '../assets/scripts/core/achievements';

const today = '2026-12-06';

function run(overrides: Partial<RunSummary> = {}): RunSummary {
  return {
    mode: 'timed',
    score: 1200,
    dateKey: today,
    daily: false,
    dailyStars: 0,
    streak: 0,
    ...overrides,
  };
}

describe('成就数量与解锁', () => {
  it('本地成就数量在 20–30 之间', () => {
    expect(ACHIEVEMENT_COUNT).toBe(ACHIEVEMENTS.length);
    expect(ACHIEVEMENT_COUNT).toBeGreaterThanOrEqual(20);
    expect(ACHIEVEMENT_COUNT).toBeLessThanOrEqual(30);
    // id 不能重复
    expect(new Set(ACHIEVEMENTS.map((def) => def.id)).size).toBe(ACHIEVEMENT_COUNT);
  });

  it('首次完成一局解锁首个成就，重复记录不重复解锁', () => {
    const first = recordAchievementRun({ ...EMPTY_ACHIEVEMENT_STATE }, run());
    expect(first.unlocked.map((def) => def.id)).toContain('first_run');
    expect(first.state.unlocked).toContain('first_run');

    const second = recordAchievementRun(first.state, run());
    expect(second.unlocked.map((def) => def.id)).not.toContain('first_run');
    expect(second.state.stats.runs).toBe(2);
  });

  it('十连锁、单局 5 张泡泡纸、合成 5 级都会解锁对应成就', () => {
    const chain = recordAchievementRun({ ...EMPTY_ACHIEVEMENT_STATE }, run({ bestChain: 10 }));
    expect(chain.unlocked.map((def) => def.id)).toContain('chain_10');

    const wrap = recordAchievementRun(
      { ...EMPTY_ACHIEVEMENT_STATE },
      run({ mode: 'wrap', wrapSheets: 5, fastestSheet: 7.5 }),
    );
    const ids = wrap.unlocked.map((def) => def.id);
    expect(ids).toContain('wrap_5_run');
    expect(ids).toContain('wrap_fast');

    const merge = recordAchievementRun(
      { ...EMPTY_ACHIEVEMENT_STATE },
      run({ mode: 'merge', mergeMaxLevel: 5, mergeLevel5: 1 }),
    );
    expect(merge.unlocked.map((def) => def.id)).toContain('merge_5');
  });

  it('每日三星与连续 7 天按日期累计，不重复计数同一天', () => {
    let state = { ...EMPTY_ACHIEVEMENT_STATE };
    const first = recordAchievementRun(
      state,
      run({ daily: true, dailyStars: 3, streak: 7, dateKey: today }),
    );
    state = first.state;
    const ids = first.unlocked.map((def) => def.id);
    expect(ids).toContain('daily_3');
    expect(ids).toContain('streak_7');

    // 同一天再拿三星不会重复累加天数
    const again = recordAchievementRun(state, run({ daily: true, dailyStars: 3, dateKey: today }));
    expect(again.state.stats.dailyThreeStarDays).toBe(1);
  });

  it('四种模式各玩过一局、每周挑战达成都会解锁', () => {
    let state = { ...EMPTY_ACHIEVEMENT_STATE };
    const ids: string[] = [];
    for (const mode of ['timed', 'wrap', 'merge', 'shooter'] as const) {
      const step = recordAchievementRun(state, run({ mode }));
      state = step.state;
      ids.push(...step.unlocked.map((def) => def.id));
    }
    expect(state.stats.modes).toBe(15);
    expect(ids).toContain('all_modes');

    const weekly = recordAchievementRun(
      { ...EMPTY_ACHIEVEMENT_STATE },
      run({ weekly: true, weeklyClear: true }),
    );
    expect(weekly.state.stats.weeklyClears).toBe(1);
    expect(weekly.unlocked.map((def) => def.id)).toContain('weekly_1');
  });
});

describe('成就存档', () => {
  it('序列化后可以完整恢复，坏数据回退为空档', () => {
    const state = recordAchievementRun(
      { ...EMPTY_ACHIEVEMENT_STATE },
      run({ bestChain: 10, popped: 12000, score: 30000 }),
    ).state;
    const parsed = parseAchievementState(serializeAchievementState(state));
    expect(parsed.unlocked).toEqual(state.unlocked);
    expect(parsed.stats.runs).toBe(1);
    expect(parsed.stats.totalPopped).toBe(12000);

    expect(parseAchievementState('not json').unlocked).toEqual([]);
    expect(parseAchievementState(null).stats.runs).toBe(0);
  });

  it('存档里未知成就 id 会被过滤，重启后仍可继续累计', () => {
    const raw = JSON.stringify({
      unlocked: ['first_run', 'unknown_id'],
      stats: { runs: 3, bestScore: 5000 },
    });
    const parsed = parseAchievementState(raw);
    expect(parsed.unlocked).toEqual(['first_run']);
    expect(parsed.stats.bestScore).toBe(5000);
    const next = recordAchievementRun(parsed, run({ score: 30000 }));
    expect(next.state.stats.runs).toBe(4);
    expect(next.unlocked.map((def) => def.id)).toContain('score_30k');
  });
});
