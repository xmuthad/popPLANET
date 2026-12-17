import { GameConfig, GameMode } from './config';
import { dailySeed } from './daily';
import { Rng } from './rng';

/**
 * 开局词条：普通模式每局从目录里随机三选一，每日挑战固定一个保证可比。
 * 静态字段由 applyModifier 折算进配置，动态字段由 PopEngine / WrapMode 读取。
 */
export interface Modifier {
  id: string;
  name: string;
  /** 一句话说明，显示在词条卡片上 */
  desc: string;
  /** 能量获取倍率（限时模式） */
  energyFactor?: number;
  /** 首群达到 5 个及以上时的得分倍率（限时模式） */
  bigGroupFactor?: number;
  /** 连锁上限增加（限时模式） */
  chainCapBonus?: number;
  /** 所有模式通用的基础得分倍率，折算进 scorePerBubble */
  scoreFactor?: number;
  /** 单局时间 / 泡泡纸冲刺增加秒数，可为负数 */
  timeBonus?: number;
  /** 颜色数增加（限时模式，上限 6 色） */
  colorsBonus?: number;
  /** 连击倍率上限增加 */
  comboMaxBonus?: number;
  /** 泡泡纸回弹出彩虹泡泡的概率（百分比） */
  rainbowChance?: number;
  /** 开局能量占上限的比例 */
  startEnergyRatio?: number;
  /** 暴走冷却减少秒数 */
  cooldownBonus?: number;
  /** 狂热时刻延长秒数 */
  frenzyBonus?: number;
  /** 第三幕额外得分倍率（限时模式） */
  finaleFactor?: number;
}

/** 12 个词条：围绕能量、得分、连锁、时间、颜色和高难风险构建不同流派 */
export const MODIFIERS: readonly Modifier[] = [
  { id: 'energy', name: '能量洪流', desc: '能量获取 +30%，更快触发暴走', energyFactor: 1.3 },
  { id: 'bigGroup', name: '巨群猎手', desc: '点掉 5 个以上大群时得分 +50%', bigGroupFactor: 1.5 },
  { id: 'chain', name: '连锁专家', desc: '单回合连锁上限 +2', chainCapBonus: 2 },
  { id: 'rainbow', name: '彩虹工坊', desc: '泡泡纸回弹更容易出现彩虹泡泡', rainbowChance: 25 },
  { id: 'time', name: '时间延长', desc: '本局时间 / 冲刺 +15 秒', timeBonus: 15 },
  { id: 'sixColors', name: '六色高难', desc: '开局即 6 色，得分 +20%', colorsBonus: 1, scoreFactor: 1.2 },
  { id: 'steady', name: '稳扎稳打', desc: '全模式基础得分 +10%', scoreFactor: 1.1 },
  { id: 'combo', name: '连击狂人', desc: '连击得分倍率上限 +0.5', comboMaxBonus: 0.5 },
  { id: 'starter', name: '开局蓄能', desc: '开局能量直接获得 40%', startEnergyRatio: 0.4 },
  { id: 'risk', name: '极限压缩', desc: '时间 -10 秒，得分 +40%', timeBonus: -10, scoreFactor: 1.4 },
  { id: 'cool', name: '冷却缩减', desc: '暴走冷却 -2 秒', cooldownBonus: -2 },
  { id: 'finale', name: '终局爆发', desc: '第三幕得分再 +30%', finaleFactor: 1.3 },
];

export function modifierById(id: string): Modifier | null {
  return MODIFIERS.find((mod) => mod.id === id) ?? null;
}

/** 从词条目录里确定性地抽 count 个不重复词条；同一个种子给同一组选择 */
export function pickModifierChoices(seed: number, count = 3, pool: readonly Modifier[] = MODIFIERS): Modifier[] {
  const rng = new Rng(seed >>> 0 || 1);
  const rest = [...pool];
  const picks: Modifier[] = [];
  while (picks.length < count && rest.length > 0) {
    picks.push(rest.splice(rng.int(rest.length), 1)[0]);
  }
  return picks;
}

/** 各模式可用的词条：只让真正会生效的词条出现在三选一里 */
export function modifiersForMode(mode: GameMode): Modifier[] {
  if (mode === 'timed') return [...MODIFIERS];
  if (mode === 'wrap') {
    return MODIFIERS.filter((mod) => ['rainbow', 'time', 'steady', 'combo', 'risk'].includes(mod.id));
  }
  return MODIFIERS.filter((mod) => ['time', 'steady', 'combo', 'risk'].includes(mod.id));
}

/** 每日挑战的固定词条：同一日期所有玩家一致，保证成绩可比 */
export function dailyModifier(dateKey: string): Modifier {
  return MODIFIERS[dailySeed(`modifier:${dateKey}`) % MODIFIERS.length];
}

/** 把词条里的静态加成折算进配置；动态加成由引擎按回合读取 */
export function applyModifier(cfg: GameConfig, mod: Modifier | null): GameConfig {
  if (!mod) return cfg;
  const next: GameConfig = { ...cfg };
  if (mod.scoreFactor && mod.scoreFactor !== 1) {
    next.scorePerBubble = Math.max(1, Math.round(cfg.scorePerBubble * mod.scoreFactor));
  }
  if (mod.timeBonus) {
    next.timeLimit = Math.max(0, cfg.timeLimit + mod.timeBonus);
    next.wrapSprint = Math.max(15, cfg.wrapSprint + mod.timeBonus);
  }
  if (mod.colorsBonus) {
    next.colors = Math.min(6, cfg.colors + mod.colorsBonus);
  }
  if (mod.chainCapBonus) {
    next.maxChain = cfg.maxChain + mod.chainCapBonus;
  }
  if (mod.comboMaxBonus) {
    next.comboBonusMax = cfg.comboBonusMax + mod.comboMaxBonus;
  }
  if (mod.cooldownBonus) {
    next.overdriveCooldown = Math.max(1, cfg.overdriveCooldown + mod.cooldownBonus);
  }
  if (mod.frenzyBonus) {
    next.frenzyDuration = cfg.frenzyDuration + mod.frenzyBonus;
  }
  return next;
}
