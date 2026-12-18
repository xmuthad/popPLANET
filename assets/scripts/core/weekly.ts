import { DEFAULT_CONFIG, GameConfig } from './config';
import { dailySeed } from './daily';
import { THEMES } from './themes';

/** 每周挑战的特殊规则：每周轮换一条，固定种子保证同周可比 */
export interface WeeklyRule {
  id: string;
  name: string;
  desc: string;
  /** 本周目标分：按规则下的随机分布 p60 附近校准，六条规则难度接近 */
  target: number;
  apply: (cfg: GameConfig) => GameConfig;
}

export const WEEKLY_RULES: readonly WeeklyRule[] = [
  {
    id: 'six',
    name: '六色狂潮',
    desc: '六色开局，得分目标不变',
    target: 27000,
    apply: (cfg) => ({ ...cfg, colors: 6 }),
  },
  {
    id: 'rush',
    name: '极速 90 秒',
    desc: '时限缩短到 90 秒',
    target: 28000,
    apply: (cfg) => ({ ...cfg, timeLimit: 90 }),
  },
  {
    id: 'chain',
    name: '连锁狂欢',
    desc: '连锁上限 +6，连锁倍率上限 +1',
    target: 32500,
    apply: (cfg) => ({
      ...cfg,
      maxChain: cfg.maxChain + 6,
      chainMultiplierCap: cfg.chainMultiplierCap + 1,
    }),
  },
  {
    id: 'big',
    name: '巨浪来袭',
    desc: '大群得分加成翻倍',
    target: 35000,
    apply: (cfg) => ({ ...cfg, scoreGroupBonus: cfg.scoreGroupBonus * 2 }),
  },
  {
    id: 'energy',
    name: '能量过载',
    desc: '暴走能量需求降低到 200',
    target: 30000,
    apply: (cfg) => ({ ...cfg, energyMax: 200 }),
  },
  {
    id: 'noBonus',
    name: '无补时冲刺',
    desc: '任务不再加时，限时 110 秒',
    target: 29000,
    apply: (cfg) => ({ ...cfg, questBonusCap: 0, timeLimit: 110 }),
  },
];

/** 每周奖励从已有配色主题里轮换，不新增美术资源 */
const WEEKLY_REWARD_THEMES = THEMES.filter((theme) => theme.id !== 'rose').map((theme) => theme.id);

export interface WeeklyChallenge {
  key: string;
  seed: number;
  /** 菜单展示：2026 第 51 周 */
  label: string;
  rule: WeeklyRule;
  /** 达成后解锁的主题 id */
  rewardTheme: string;
  target: number;
}

/** ISO 周 key，随设备本地日期变化 */
export function weekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

/** 周序号，用来轮换规则与奖励 */
function weekNumber(key: string): number {
  const match = /-W(\d+)$/.exec(key);
  return match ? Number.parseInt(match[1], 10) : 1;
}

export function weeklyChallenge(date = new Date()): WeeklyChallenge {
  const key = weekKey(date);
  const num = weekNumber(key);
  const rule = WEEKLY_RULES[num % WEEKLY_RULES.length];
  return {
    key,
    seed: dailySeed(`weekly:${key}`),
    label: `${key.slice(0, 4)} 第 ${num} 周`,
    rule,
    rewardTheme: WEEKLY_REWARD_THEMES[num % WEEKLY_REWARD_THEMES.length],
    target: rule.target,
  };
}

/** 每周挑战配置：在默认配置上套用本周规则 */
export function weeklyConfig(date = new Date()): GameConfig {
  return weeklyChallenge(date).rule.apply({ ...DEFAULT_CONFIG });
}

export interface WeeklyState {
  key: string;
  best: number;
  claimed: boolean;
}

export const EMPTY_WEEKLY_STATE: WeeklyState = { key: '', best: 0, claimed: false };

export function parseWeeklyState(raw: string | null): WeeklyState {
  if (!raw) return { ...EMPTY_WEEKLY_STATE };
  try {
    const data = JSON.parse(raw) as Partial<WeeklyState>;
    return {
      key: typeof data.key === 'string' ? data.key : '',
      best: typeof data.best === 'number' && Number.isFinite(data.best) && data.best > 0 ? Math.floor(data.best) : 0,
      claimed: data.claimed === true,
    };
  } catch {
    return { ...EMPTY_WEEKLY_STATE };
  }
}

export function serializeWeeklyState(state: WeeklyState): string {
  return JSON.stringify(state);
}

/** 记录每周挑战成绩；跨周自动重置，达到目标后标记已领取 */
export function recordWeeklyResult(
  state: WeeklyState,
  key: string,
  score: number,
  target: number,
): { state: WeeklyState; cleared: boolean } {
  const fresh: WeeklyState = state.key === key ? state : { key, best: 0, claimed: false };
  const cleared = !fresh.claimed && score >= target;
  return {
    state: {
      key,
      best: Math.max(fresh.best, Math.max(0, Math.floor(score))),
      claimed: fresh.claimed || cleared,
    },
    cleared,
  };
}
