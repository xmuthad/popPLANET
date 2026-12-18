/** 每日挑战的三个分数目标 */
export interface DailyGoal {
  score: number;
  label: string;
}

/**
 * 三星线按当天固定词条校准：以随机策略 p85 附近为目标，使三星率落在 10%–20%。
 * 词条分数越高，三星线相应上移；同一天所有玩家使用同一条线。
 */
export const DAILY_THREE_STAR: Readonly<Record<string, number>> = {
  default: 34000,
  energy: 33000,
  bigGroup: 36000,
  chain: 32000,
  rainbow: 35000,
  time: 35000,
  sixColors: 35000,
  steady: 36000,
  combo: 33000,
  starter: 33500,
  risk: 44500,
  cool: 32500,
  finale: 37000,
};

export function dailyThreeStar(modifierId?: string | null): number {
  return DAILY_THREE_STAR[modifierId ?? ''] ?? DAILY_THREE_STAR.default;
}

/** 按固定词条生成当天目标；一星/二星保持固定，三星随词条校准 */
export function dailyGoals(modifierId?: string | null): DailyGoal[] {
  const third = dailyThreeStar(modifierId);
  return [
    { score: 10000, label: '本局达到 10,000 分' },
    { score: 25000, label: '本局达到 25,000 分' },
    { score: third, label: `本局达到 ${third.toLocaleString()} 分` },
  ];
}

export const DAILY_GOALS: readonly DailyGoal[] = dailyGoals(null);

/** 连续挑战的明日奖励按三天一轮展示，给菜单一个轻量的长期目标 */
export const DAILY_REWARDS = ['徽章', '贴纸', '气泡框'] as const;

/** 连续 7 天奖励：可领取一次，解锁专属主题 */
export const STREAK_REWARD_DAYS = 7;

export function nextDailyReward(streak: number): string {
  const index = Math.max(0, Math.floor(streak)) % DAILY_REWARDS.length;
  return DAILY_REWARDS[index];
}

export function streakRewardReady(state: DailyState): boolean {
  return state.streak >= STREAK_REWARD_DAYS && state.claimedStreak < STREAK_REWARD_DAYS;
}

/** 每日挑战存档：只保留今天的最佳成绩和连续参与信息 */
export interface DailyState {
  /** 最近一次完成挑战的日期，YYYY-MM-DD */
  lastDate: string;
  /** 连续参与天数；漏一天后重新从 1 开始 */
  streak: number;
  /** 累计完成天数 */
  totalDays: number;
  /** 今天的最高分 */
  todayBest: number;
  /** 今天达到的最高星级，0～3 */
  todayStars: number;
  /** 已经领取过的连续奖励里程碑；7 表示 7 天奖励已领取 */
  claimedStreak: number;
}

export const EMPTY_DAILY_STATE: DailyState = {
  lastDate: '',
  streak: 0,
  totalDays: 0,
  todayBest: 0,
  todayStars: 0,
  claimedStreak: 0,
};

/** 本地日期 key，按玩家设备时区计算，避免UTC跨天导致日期跳动 */
export function dateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** 取某个日期 key 前后的日期；用正午构造，避开夏令时边界 */
export function shiftDateKey(key: string, days: number): string {
  const date = new Date(`${key}T12:00:00`);
  if (Number.isNaN(date.getTime())) return '';
  date.setDate(date.getDate() + days);
  return dateKey(date);
}

/** 把日期字符串稳定哈希成棋盘种子；同一天所有玩家拿到相同种子 */
export function dailySeed(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export interface DailyChallenge {
  key: string;
  seed: number;
  /** 菜单上展示的日期，例如 12月6日 */
  label: string;
}

export function dailyChallenge(date = new Date()): DailyChallenge {
  const key = dateKey(date);
  return {
    key,
    seed: dailySeed(key),
    label: `${date.getMonth() + 1}月${date.getDate()}日`,
  };
}

/** 按本局得分计算星级：达到几个目标就得几颗星 */
export function dailyStars(score: number, goals: readonly DailyGoal[] = DAILY_GOALS): number {
  let stars = 0;
  for (const goal of goals) {
    if (score >= goal.score) stars++;
  }
  return stars;
}

/**
 * 记录一局挑战结果。每天只增加累计天数一次；同一天重复游玩只更新最佳。
 * yesterdayKey 由调用方传入，便于测试和避免在纯函数里读取系统时间。
 */
export function recordDailyResult(
  state: DailyState,
  todayKey: string,
  yesterdayKey: string,
  score: number,
  goals: readonly DailyGoal[] = DAILY_GOALS,
): DailyState {
  const stars = dailyStars(score, goals);
  const firstPlayToday = state.lastDate !== todayKey;
  const continued = state.lastDate === yesterdayKey;
  return {
    lastDate: todayKey,
    streak: firstPlayToday ? (continued ? state.streak + 1 : 1) : state.streak,
    totalDays: firstPlayToday ? state.totalDays + 1 : state.totalDays,
    todayBest: firstPlayToday ? Math.max(0, score) : Math.max(state.todayBest, score),
    todayStars: firstPlayToday ? stars : Math.max(state.todayStars, stars),
    claimedStreak: state.claimedStreak,
  };
}

/** 领取连续 7 天奖励：标记已领取，返回新存档 */
export function claimStreakReward(state: DailyState): DailyState {
  if (!streakRewardReady(state)) return state;
  return { ...state, claimedStreak: STREAK_REWARD_DAYS };
}

/** 解析本地存档；字段缺失或类型异常时回退，保证老存档和坏数据不会阻断游戏 */
export function parseDailyState(raw: string | null): DailyState {
  if (!raw) return { ...EMPTY_DAILY_STATE };
  try {
    const data = JSON.parse(raw) as Partial<DailyState>;
    const numberOrZero = (value: unknown): number =>
      typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
    return {
      lastDate: typeof data.lastDate === 'string' ? data.lastDate : '',
      streak: numberOrZero(data.streak),
      totalDays: numberOrZero(data.totalDays),
      todayBest: numberOrZero(data.todayBest),
      todayStars: Math.min(3, numberOrZero(data.todayStars)),
      claimedStreak: numberOrZero(data.claimedStreak),
    };
  } catch {
    return { ...EMPTY_DAILY_STATE };
  }
}

/** 今天的最佳/星级；如果存档属于以前日期，今日数据按 0 展示 */
export function todayProgress(state: DailyState, todayKey: string): { best: number; stars: number } {
  if (state.lastDate !== todayKey) return { best: 0, stars: 0 };
  return { best: state.todayBest, stars: state.todayStars };
}

export function serializeDailyState(state: DailyState): string {
  return JSON.stringify(state);
}
