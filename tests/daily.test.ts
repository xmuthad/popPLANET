import { describe, expect, it } from 'vitest';
import { PopEngine } from '../assets/scripts/core/engine';
import { DEFAULT_CONFIG } from '../assets/scripts/core/config';
import { MODIFIERS } from '../assets/scripts/core/modifiers';
import {
  DAILY_GOALS,
  EMPTY_DAILY_STATE,
  STREAK_REWARD_DAYS,
  claimStreakReward,
  dailyChallenge,
  dailyGoals,
  dailySeed,
  dailyStars,
  dailyThreeStar,
  dateKey,
  nextDailyReward,
  parseDailyState,
  recordDailyResult,
  shiftDateKey,
  streakRewardReady,
  todayProgress,
} from '../assets/scripts/core/daily';

describe('每日挑战日期与种子', () => {  it('本地日期 key 格式正确，跨天偏移可用', () => {
    const date = new Date(2026, 11, 6, 23, 50);
    const key = dateKey(date);
    expect(key).toBe('2026-12-06');
    expect(shiftDateKey(key, -1)).toBe('2026-12-05');
    expect(shiftDateKey(key, 1)).toBe('2026-12-07');
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('同一天种子稳定，不同天种子不同，菜单日期正确', () => {
    expect(dailySeed('2026-12-06')).toBe(dailySeed('2026-12-06'));
    expect(dailySeed('2026-12-06')).not.toBe(dailySeed('2026-12-07'));
    const challenge = dailyChallenge(new Date(2026, 11, 6));
    expect(challenge.label).toBe('12月6日');
    expect(challenge.seed).toBe(dailySeed('2026-12-06'));
  });

  it('相同每日种子生成相同起始棋盘，不同日期通常不同', () => {
    const seed = dailySeed('2026-12-06');
    const a = new PopEngine(DEFAULT_CONFIG, seed);
    const b = new PopEngine(DEFAULT_CONFIG, seed);
    const c = new PopEngine(DEFAULT_CONFIG, dailySeed('2026-12-07'));
    expect(Array.from(a.board.cells)).toEqual(Array.from(b.board.cells));
    expect(Array.from(a.board.cells)).not.toEqual(Array.from(c.board.cells));
  });
});

describe('每日星级', () => {
  it('按达到的最高目标给 0～3 星', () => {
    expect(dailyStars(0)).toBe(0);
    expect(dailyStars(9999)).toBe(0);
    expect(dailyStars(10000)).toBe(1);
    expect(dailyStars(25000)).toBe(2);
    expect(dailyStars(40500)).toBe(3);
    expect(dailyStars(999999)).toBe(3);
    expect(DAILY_GOALS).toHaveLength(3);
  });

  it('三星线按当天固定词条校准，且同一天所有玩家一致', () => {
    expect(dailyThreeStar(null)).toBe(40500);
    expect(dailyThreeStar('risk')).toBeGreaterThan(dailyThreeStar(null));
    expect(dailyThreeStar('chain')).toBeLessThanOrEqual(dailyThreeStar(null));
    for (const mod of MODIFIERS) {
      const goals = dailyGoals(mod.id);
      expect(goals).toHaveLength(3);
      // 三星线必须高于二星线，否则三颗星失去意义
      expect(goals[2].score).toBeGreaterThan(goals[1].score);
      expect(goals[2].score).toBe(dailyThreeStar(mod.id));
      expect(dailyStars(dailyThreeStar(mod.id), goals)).toBe(3);
      expect(dailyStars(dailyThreeStar(mod.id) - 1, goals)).toBe(2);
    }
  });
});

describe('每日存档与连续天数', () => {
  const today = '2026-12-06';
  const yesterday = '2026-12-05';

  it('首次游玩记录 1 天并保存成绩', () => {
    const next = recordDailyResult({ ...EMPTY_DAILY_STATE }, today, yesterday, 12000);
    expect(next.streak).toBe(1);
    expect(next.totalDays).toBe(1);
    expect(next.todayBest).toBe(12000);
    expect(next.todayStars).toBe(1);
    expect(next.lastDate).toBe(today);
  });

  it('同一天重复游玩不增加天数，只保留最高分和最高星', () => {
    const first = recordDailyResult({ ...EMPTY_DAILY_STATE }, today, yesterday, 30000);
    const second = recordDailyResult(first, today, yesterday, 10000);
    expect(second.streak).toBe(1);
    expect(second.totalDays).toBe(1);
    expect(second.todayBest).toBe(30000);
    expect(second.todayStars).toBe(2);
  });

  it('昨天玩过则连续天数 +1，漏一天则重新从 1 开始', () => {
    const old = recordDailyResult({ ...EMPTY_DAILY_STATE }, yesterday, '2026-12-04', 10000);
    const continued = recordDailyResult(old, today, yesterday, 10000);
    expect(continued.streak).toBe(2);
    expect(continued.totalDays).toBe(2);

    const missed = recordDailyResult(old, '2026-12-07', today, 10000);
    expect(missed.streak).toBe(1);
    expect(missed.totalDays).toBe(2);
  });

  it('跨天后今日成绩清零，但历史连续天数保留到下一次结算', () => {
    const old = recordDailyResult({ ...EMPTY_DAILY_STATE }, yesterday, '2026-12-04', 30000);
    expect(todayProgress(old, today)).toEqual({ best: 0, stars: 0 });
    expect(old.streak).toBe(1);
  });

  it('坏存档和缺失字段可安全回退', () => {
    expect(parseDailyState(null)).toEqual(EMPTY_DAILY_STATE);
    expect(parseDailyState('not json')).toEqual(EMPTY_DAILY_STATE);
    const parsed = parseDailyState(JSON.stringify({ lastDate: today, streak: 4, todayStars: 9 }));
    expect(parsed.streak).toBe(4);
    expect(parsed.todayStars).toBe(3);
    expect(parsed.todayBest).toBe(0);
  });

  it('明日奖励按连续天数三天一轮', () => {
    expect(nextDailyReward(0)).toBe('徽章');
    expect(nextDailyReward(1)).toBe('贴纸');
    expect(nextDailyReward(3)).toBe('徽章');
    expect(nextDailyReward(4)).toBe('贴纸');
  });

  it('连续 7 天奖励可以领取且只领取一次', () => {
    let state = { ...EMPTY_DAILY_STATE };
    expect(streakRewardReady(state)).toBe(false);
    // 连续 7 天：从第 1 天一路续到第 7 天
    let key = '2026-12-01';
    for (let day = 0; day < STREAK_REWARD_DAYS; day++) {
      state = recordDailyResult(state, key, shiftDateKey(key, -1), 12000);
      key = shiftDateKey(key, 1);
    }
    expect(state.streak).toBe(STREAK_REWARD_DAYS);
    expect(streakRewardReady(state)).toBe(true);

    const claimed = claimStreakReward(state);
    expect(claimed.claimedStreak).toBe(STREAK_REWARD_DAYS);
    expect(streakRewardReady(claimed)).toBe(false);
    // 再次领取不会改变存档
    expect(claimStreakReward(claimed)).toBe(claimed);
    // claimedStreak 会随存档持久化
    expect(parseDailyState(JSON.stringify(claimed)).claimedStreak).toBe(STREAK_REWARD_DAYS);
  });

  it('每日词条目标会写入存档星级', () => {
    const goals = dailyGoals('risk');
    const next = recordDailyResult({ ...EMPTY_DAILY_STATE }, today, yesterday, dailyThreeStar('risk'), goals);
    expect(next.todayStars).toBe(3);
    const lower = recordDailyResult({ ...EMPTY_DAILY_STATE }, today, yesterday, 30000, goals);
    expect(lower.todayStars).toBe(2);
  });
});
