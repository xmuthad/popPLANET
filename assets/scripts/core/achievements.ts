import { GameMode } from './config';

/** 成就统计：全部本地累计，不依赖服务器 */
export interface AchievementStats {
  runs: number;
  /** 玩过的模式位掩码：timed=1, wrap=2, merge=4, shooter=8 */
  modes: number;
  bestScore: number;
  scoreSum: number;
  overdrives: number;
  bestChain: number;
  totalPopped: number;
  /** 泡泡纸累计完成张数 */
  wrapSheets: number;
  /** 单局最多完成张数 */
  bestWrapSheets: number;
  /** 最快一张用时；0 表示还没有完成过整张 */
  fastestSheet: number;
  mergeMaxLevel: number;
  mergeLevel5: number;
  dailyStarsBest: number;
  /** 拿到每日三星的不同天数 */
  dailyThreeStarDays: number;
  lastThreeStarDate: string;
  dailyStreakBest: number;
  weeklyClears: number;
}

export const EMPTY_ACHIEVEMENT_STATS: AchievementStats = {
  runs: 0,
  modes: 0,
  bestScore: 0,
  scoreSum: 0,
  overdrives: 0,
  bestChain: 0,
  totalPopped: 0,
  wrapSheets: 0,
  bestWrapSheets: 0,
  fastestSheet: 0,
  mergeMaxLevel: 0,
  mergeLevel5: 0,
  dailyStarsBest: 0,
  dailyThreeStarDays: 0,
  lastThreeStarDate: '',
  dailyStreakBest: 0,
  weeklyClears: 0,
};

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  check: (stats: AchievementStats) => boolean;
  /** 解锁后附赠的主题 id */
  theme?: string;
}

/** 26 个本地成就，覆盖四个模式、每日、连续天数与每周挑战 */
export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first_run', name: '第一颗泡泡', desc: '完成第一局', check: (s) => s.runs >= 1 },
  { id: 'runs_10', name: '渐入佳境', desc: '累计完成 10 局', check: (s) => s.runs >= 10 },
  { id: 'runs_50', name: '解压常客', desc: '累计完成 50 局', check: (s) => s.runs >= 50 },
  { id: 'overdrive_1', name: '初次暴走', desc: '触发第一次幕内大招', theme: 'mint', check: (s) => s.overdrives >= 1 },
  { id: 'overdrive_10', name: '大招熟练', desc: '累计触发 10 次幕内大招', check: (s) => s.overdrives >= 10 },
  { id: 'overdrive_30', name: '暴走专家', desc: '累计触发 30 次幕内大招', check: (s) => s.overdrives >= 30 },
  { id: 'chain_5', name: '五连起步', desc: '单回合达到 5 连锁', check: (s) => s.bestChain >= 5 },
  { id: 'chain_10', name: '十连锁', desc: '单回合达到 10 连锁', theme: 'ocean', check: (s) => s.bestChain >= 10 },
  { id: 'chain_15', name: '连锁大师', desc: '单回合达到 15 连锁', check: (s) => s.bestChain >= 15 },
  { id: 'score_10k', name: '一万分', desc: '单局达到 10,000 分', check: (s) => s.bestScore >= 10000 },
  { id: 'score_30k', name: '三万分', desc: '单局达到 30,000 分', check: (s) => s.bestScore >= 30000 },
  { id: 'score_50k', name: '五万分', desc: '单局达到 50,000 分', check: (s) => s.bestScore >= 50000 },
  { id: 'wrap_1', name: '第一张纸', desc: '完成 1 张泡泡纸', check: (s) => s.wrapSheets >= 1 },
  { id: 'wrap_5_run', name: '五张连捏', desc: '单局完成 5 张泡泡纸', theme: 'peach', check: (s) => s.bestWrapSheets >= 5 },
  { id: 'wrap_20', name: '泡泡纸收藏家', desc: '累计完成 20 张泡泡纸', check: (s) => s.wrapSheets >= 20 },
  {
    id: 'wrap_fast',
    name: '手速惊人',
    desc: '8 秒内完成一张',
    check: (s) => s.fastestSheet > 0 && s.fastestSheet <= 8,
  },
  { id: 'merge_5', name: '合成五级', desc: '合成出 5 级泡泡', theme: 'lemon', check: (s) => s.mergeMaxLevel >= 5 },
  { id: 'merge_5x5', name: '五级流水线', desc: '累计合成 5 次 5 级泡泡', check: (s) => s.mergeLevel5 >= 5 },
  { id: 'all_modes', name: '全模式体验', desc: '四种模式各玩过至少一局', check: (s) => s.modes === 15 },
  { id: 'daily_1', name: '每日打卡', desc: '每日挑战拿到 1 星', check: (s) => s.dailyStarsBest >= 1 },
  { id: 'daily_3', name: '每日三星', desc: '每日挑战拿到 3 星', theme: 'grape', check: (s) => s.dailyStarsBest >= 3 },
  { id: 'daily_3x3', name: '三星常客', desc: '累计 3 天拿到每日三星', check: (s) => s.dailyThreeStarDays >= 3 },
  { id: 'streak_7', name: '七日之约', desc: '每日挑战连续 7 天', check: (s) => s.dailyStreakBest >= 7 },
  { id: 'popped_10k', name: '万泡斩', desc: '累计消除 10,000 个泡泡', theme: 'ink', check: (s) => s.totalPopped >= 10000 },
  { id: 'score_sum', name: '五十万分', desc: '累计得分达到 500,000', check: (s) => s.scoreSum >= 500000 },
  { id: 'weekly_1', name: '每周挑战者', desc: '完成一次每周挑战目标', theme: 'coral', check: (s) => s.weeklyClears >= 1 },
];

export const ACHIEVEMENT_COUNT = ACHIEVEMENTS.length;

export interface AchievementState {
  unlocked: string[];
  stats: AchievementStats;
}

export const EMPTY_ACHIEVEMENT_STATE: AchievementState = {
  unlocked: [],
  stats: { ...EMPTY_ACHIEVEMENT_STATS },
};

const MODE_BITS: Record<GameMode, number> = {
  timed: 1,
  wrap: 2,
  merge: 4,
  shooter: 8,
};

/** 一局结束时喂给成就系统的数据 */
export interface RunSummary {
  mode: GameMode;
  score: number;
  dateKey: string;
  daily: boolean;
  dailyStars: number;
  streak: number;
  weekly?: boolean;
  /** 本周挑战目标是否在本次结算中首次达成 */
  weeklyClear?: boolean;
  overdrives?: number;
  bestChain?: number;
  popped?: number;
  wrapSheets?: number;
  fastestSheet?: number;
  mergeMaxLevel?: number;
  mergeLevel5?: number;
}

function updatedStats(stats: AchievementStats, run: RunSummary): AchievementStats {
  const next: AchievementStats = { ...stats };
  next.runs += 1;
  next.modes |= MODE_BITS[run.mode] ?? 0;
  next.bestScore = Math.max(next.bestScore, run.score);
  next.scoreSum += Math.max(0, run.score);
  next.overdrives += Math.max(0, run.overdrives ?? 0);
  next.bestChain = Math.max(next.bestChain, run.bestChain ?? 0);
  next.totalPopped += Math.max(0, run.popped ?? 0);
  next.wrapSheets += Math.max(0, run.wrapSheets ?? 0);
  next.bestWrapSheets = Math.max(next.bestWrapSheets, run.wrapSheets ?? 0);
  const fastest = run.fastestSheet ?? 0;
  if (fastest > 0 && (next.fastestSheet === 0 || fastest < next.fastestSheet)) {
    next.fastestSheet = fastest;
  }
  next.mergeMaxLevel = Math.max(next.mergeMaxLevel, run.mergeMaxLevel ?? 0);
  next.mergeLevel5 += Math.max(0, run.mergeLevel5 ?? 0);
  if (run.daily) {
    next.dailyStarsBest = Math.max(next.dailyStarsBest, run.dailyStars);
    next.dailyStreakBest = Math.max(next.dailyStreakBest, run.streak);
    if (run.dailyStars >= 3 && run.dateKey !== next.lastThreeStarDate) {
      next.dailyThreeStarDays += 1;
      next.lastThreeStarDate = run.dateKey;
    }
  }
  if (run.weeklyClear) next.weeklyClears += 1;
  return next;
}

/** 记录一局并返回新解锁的成就；纯函数，便于测试与持久化 */
export function recordAchievementRun(
  state: AchievementState,
  run: RunSummary,
): { state: AchievementState; unlocked: AchievementDef[] } {
  const stats = updatedStats(state.stats, run);
  const owned = new Set(state.unlocked);
  const unlocked: AchievementDef[] = [];
  for (const def of ACHIEVEMENTS) {
    if (!owned.has(def.id) && def.check(stats)) {
      owned.add(def.id);
      unlocked.push(def);
    }
  }
  return {
    state: { stats, unlocked: Array.from(owned) },
    unlocked,
  };
}

function numberOrZero(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

export function parseAchievementState(raw: string | null): AchievementState {
  if (!raw) return { ...EMPTY_ACHIEVEMENT_STATE, stats: { ...EMPTY_ACHIEVEMENT_STATS } };
  try {
    const data = JSON.parse(raw) as {
      unlocked?: unknown;
      stats?: Partial<AchievementStats>;
    };
    const valid = new Set(ACHIEVEMENTS.map((def) => def.id));
    const unlocked = Array.isArray(data.unlocked)
      ? Array.from(new Set(data.unlocked.filter((id): id is string => typeof id === 'string' && valid.has(id))))
      : [];
    const source = data.stats ?? {};
    const stats: AchievementStats = {
      runs: numberOrZero(source.runs),
      modes: numberOrZero(source.modes),
      bestScore: numberOrZero(source.bestScore),
      scoreSum: numberOrZero(source.scoreSum),
      overdrives: numberOrZero(source.overdrives),
      bestChain: numberOrZero(source.bestChain),
      totalPopped: numberOrZero(source.totalPopped),
      wrapSheets: numberOrZero(source.wrapSheets),
      bestWrapSheets: numberOrZero(source.bestWrapSheets),
      fastestSheet: numberOrZero(source.fastestSheet),
      mergeMaxLevel: numberOrZero(source.mergeMaxLevel),
      mergeLevel5: numberOrZero(source.mergeLevel5),
      dailyStarsBest: Math.min(3, numberOrZero(source.dailyStarsBest)),
      dailyThreeStarDays: numberOrZero(source.dailyThreeStarDays),
      lastThreeStarDate: typeof source.lastThreeStarDate === 'string' ? source.lastThreeStarDate : '',
      dailyStreakBest: numberOrZero(source.dailyStreakBest),
      weeklyClears: numberOrZero(source.weeklyClears),
    };
    return { unlocked, stats };
  } catch {
    return { ...EMPTY_ACHIEVEMENT_STATE, stats: { ...EMPTY_ACHIEVEMENT_STATS } };
  }
}

export function serializeAchievementState(state: AchievementState): string {
  return JSON.stringify(state);
}
