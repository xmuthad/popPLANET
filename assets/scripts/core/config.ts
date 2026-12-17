/** 自动连锁的判定范围 */
export type AutoScope = 'moved' | 'all';

/** 玩法模式：一个消除模式 + 三个解压小游戏 */
export type GameMode = 'timed' | 'wrap' | 'merge' | 'shooter';

/** 走 PopEngine 消除规则的模式 */
export type PopMode = 'timed';

export function isPopMode(mode: GameMode): mode is PopMode {
  return mode === 'timed';
}

export interface ModeInfo {
  id: GameMode;
  /** 模式名，显示在按钮和选择面板 */
  name: string;
  /** 一句话说明 */
  desc: string;
  /** 单局限时（秒），0 表示不限时 */
  timeLimit: number;
  /** pop：复用 PopEngine；arcade：独立解压玩法 */
  kind: 'pop' | 'arcade';
}

/** 模式清单，选择页、模式按钮和模拟脚本共用 */
export const MODES: readonly ModeInfo[] = [
  { id: 'timed', name: '限时暴走', desc: '120 秒 · 暴走冲分', timeLimit: 120, kind: 'pop' },
  { id: 'wrap', name: '无限泡泡纸', desc: '无限时间 · 捏完一张换新纸', timeLimit: 0, kind: 'arcade' },
  { id: 'merge', name: '合成升级', desc: '90 秒 · 同级合成', timeLimit: 90, kind: 'arcade' },
  { id: 'shooter', name: '泡泡射击', desc: '90 秒 · 瞄准发射三消', timeLimit: 90, kind: 'arcade' },
];

export function modeInfo(mode: GameMode): ModeInfo {
  return MODES.find((item) => item.id === mode) ?? MODES[0];
}

export interface GameConfig {
  /** 行数 */
  rows: number;
  /** 列数 */
  cols: number;
  /** 泡泡颜色数 */
  colors: number;
  /** 点击消除所需的最少泡泡数 */
  minTap: number;
  /** 下落后自动消除所需的最少同色数 */
  autoMatch: number;
  /** moved：只消移动过的泡泡参与的新群；all：所有达到 autoMatch 的群都消 */
  autoScope: AutoScope;
  /** 下落后是否每回合都从顶部补充新泡泡 */
  refill: boolean;
  /** 每个泡泡的基础分 */
  scorePerBubble: number;
  /** 起手群超过 2 个时，每个额外泡泡的得分倍率（只作用于玩家点掉的第一群） */
  scoreGroupBonus: number;
  /** 连锁倍率上限 */
  chainMultiplierCap: number;
  /** 达到该连锁数时触发超级消除 */
  superChain: number;
  /** 单局基础时长（秒），由渲染层计时 */
  timeLimit: number;
  /** 能量条上限 */
  energyMax: number;
  /** 每消除一个泡泡获得的能量 */
  energyPerBubble: number;
  /** 每多一级连锁额外获得的能量 */
  energyPerChain: number;
  /** 起手群超过 2 个时，每个额外泡泡获得的能量 */
  energyGroupBonus: number;
  /** 单回合最大连锁数，防止持续补充导致无限连锁 */
  maxChain: number;
  /** 狂热时刻持续秒数：暴走后短时间内得分和能量获取翻倍 */
  frenzyDuration: number;
  /** 连击对得分的最大加成倍率，1 表示不加成 */
  comboBonusMax: number;
  /** 单回合最多获得的能量，避免一次大群直接充满 */
  energyGainCap: number;
  /** 暴走后的冷却秒数，期间能量获取减半 */
  overdriveCooldown: number;
  /** 冷却期间能量获取倍率，0 表示完全停止充能 */
  cooldownEnergyFactor: number;
  /** 任务加时的剩余时间门槛（秒）：只剩这么多秒时才加时 */
  questBonusThreshold: number;
  /** 单局任务加时总上限（秒） */
  questBonusCap: number;
  /** big 任务连续多少步未达标后自动降档或换任务 */
  bigQuestDowngradeSteps: number;
}

/** 限时模式的即时任务：完成后加时并奖励分数，任务按顺序循环 */
export interface QuestSpec {
  id: 'pop' | 'chain' | 'big';
  /** 任务标题，显示在棋盘上方 */
  label: string;
  /** 目标数量 */
  target: number;
  /** 完成后增加的秒数 */
  timeBonus: number;
  /** 完成后奖励的分数 */
  scoreBonus: number;
}

/** 任务循环表：越往后目标略大，奖励也更高 */
export const TIMED_QUESTS: readonly QuestSpec[] = [
  { id: 'pop', label: '消除 15 个泡泡', target: 15, timeBonus: 5, scoreBonus: 100 },
  { id: 'chain', label: '触发 2 次连锁', target: 2, timeBonus: 5, scoreBonus: 150 },
  { id: 'big', label: '点掉 6 个以上的大群', target: 6, timeBonus: 6, scoreBonus: 200 },
  { id: 'pop', label: '消除 30 个泡泡', target: 30, timeBonus: 6, scoreBonus: 200 },
  { id: 'chain', label: '触发 4 次连锁', target: 4, timeBonus: 7, scoreBonus: 250 },
  { id: 'big', label: '点掉 9 个以上的大群', target: 9, timeBonus: 8, scoreBonus: 300 },
];

export const DEFAULT_CONFIG: GameConfig = {
  rows: 9,
  cols: 9,
  colors: 5,
  minTap: 2,
  autoMatch: 3,
  autoScope: 'moved',
  refill: true,
  scorePerBubble: 10,
  scoreGroupBonus: 8,
  chainMultiplierCap: 3,
  superChain: 4,
  timeLimit: 120,
  energyMax: 280,
  energyPerBubble: 2,
  energyPerChain: 2,
  energyGroupBonus: 8,
  maxChain: 12,
  frenzyDuration: 5,
  comboBonusMax: 2,
  energyGainCap: 35,
  overdriveCooldown: 6,
  cooldownEnergyFactor: 0.5,
  questBonusThreshold: 20,
  questBonusCap: 20,
  bigQuestDowngradeSteps: 10,
};
