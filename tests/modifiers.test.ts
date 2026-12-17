import { describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, GameConfig } from '../assets/scripts/core/config';
import { PopEngine } from '../assets/scripts/core/engine';
import {
  MODIFIERS,
  applyModifier,
  dailyModifier,
  modifierById,
  modifiersForMode,
  pickModifierChoices,
} from '../assets/scripts/core/modifiers';

const small: GameConfig = {
  ...DEFAULT_CONFIG,
  rows: 3,
  cols: 3,
  refill: false,
  energyMax: 1e9,
};

describe('词条目录', () => {
  it('提供 10–15 个词条且 id 唯一', () => {
    expect(MODIFIERS.length).toBeGreaterThanOrEqual(10);
    expect(MODIFIERS.length).toBeLessThanOrEqual(15);
    expect(new Set(MODIFIERS.map((mod) => mod.id)).size).toBe(MODIFIERS.length);
    for (const mod of MODIFIERS) {
      expect(mod.name.length).toBeGreaterThan(0);
      expect(mod.desc.length).toBeGreaterThan(0);
    }
  });

  it('三选一确定且不重复', () => {
    const first = pickModifierChoices(123);
    expect(first).toHaveLength(3);
    expect(new Set(first.map((mod) => mod.id)).size).toBe(3);
    expect(pickModifierChoices(123).map((mod) => mod.id)).toEqual(first.map((mod) => mod.id));
  });

  it('每日挑战固定词条，按日期区分', () => {
    expect(dailyModifier('2026-12-17').id).toBe(dailyModifier('2026-12-17').id);
    const ids = new Set(
      Array.from({ length: 30 }, (_, i) =>
        dailyModifier(`2026-12-${String(i + 1).padStart(2, '0')}`).id,
      ),
    );
    expect(ids.size).toBeGreaterThan(1);
  });

  it('按 id 查找词条', () => {
    expect(modifierById('energy')?.name).toBe('能量洪流');
    expect(modifierById('unknown')).toBeNull();
  });

  it('各模式只提供会生效的词条', () => {
    expect(modifiersForMode('timed')).toHaveLength(MODIFIERS.length);
    const wrap = modifiersForMode('wrap');
    expect(wrap.some((mod) => mod.id === 'rainbow')).toBe(true);
    expect(wrap.every((mod) => mod.id !== 'energy')).toBe(true);
    const shooter = modifiersForMode('shooter');
    expect(shooter.map((mod) => mod.id).sort()).toEqual(['combo', 'risk', 'steady', 'time']);
    expect(pickModifierChoices(9, 3, shooter)).toHaveLength(3);
  });
});

describe('applyModifier 静态加成', () => {
  it('六色高难同时增加颜色数与得分', () => {
    const mod = modifierById('sixColors')!;
    const cfg = applyModifier({ ...DEFAULT_CONFIG, colors: 5 }, mod);
    expect(cfg.colors).toBe(6);
    expect(cfg.scorePerBubble).toBe(12);
    // 原配置不被修改
    expect(DEFAULT_CONFIG.colors).toBe(5);
  });

  it('时间词条同时影响限时时长与泡泡纸冲刺', () => {
    const plus = applyModifier(DEFAULT_CONFIG, modifierById('time'));
    expect(plus.timeLimit).toBe(DEFAULT_CONFIG.timeLimit + 15);
    expect(plus.wrapSprint).toBe(DEFAULT_CONFIG.wrapSprint + 15);

    const risk = applyModifier(DEFAULT_CONFIG, modifierById('risk'));
    expect(risk.timeLimit).toBe(DEFAULT_CONFIG.timeLimit - 10);
    expect(risk.wrapSprint).toBe(DEFAULT_CONFIG.wrapSprint - 10);
  });

  it('连锁、连击与冷却词条改写对应上限', () => {
    const chain = applyModifier(DEFAULT_CONFIG, modifierById('chain'));
    expect(chain.maxChain).toBe(DEFAULT_CONFIG.maxChain + 2);

    const combo = applyModifier(DEFAULT_CONFIG, modifierById('combo'));
    expect(combo.comboBonusMax).toBeCloseTo(DEFAULT_CONFIG.comboBonusMax + 0.5);

    const cool = applyModifier(DEFAULT_CONFIG, modifierById('cool'));
    expect(cool.overdriveCooldown).toBe(DEFAULT_CONFIG.overdriveCooldown - 2);
  });

  it('没有词条时原样返回', () => {
    expect(applyModifier(DEFAULT_CONFIG, null)).toBe(DEFAULT_CONFIG);
  });
});

describe('词条在引擎内的动态效果', () => {
  it('能量洪流让单回合能量获取 ×1.3', () => {
    const cfg: GameConfig = {
      ...small,
      energyMax: 10000,
      energyPerBubble: 10,
      energyPerChain: 0,
      energyGroupBonus: 0,
      energyGainCap: 1000,
    };
    const plain = new PopEngine(cfg, 1);
    plain.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    expect(plain.tap(1, 1)!.energy).toBe(20);

    const boosted = new PopEngine(cfg, 1, modifierById('energy'));
    boosted.load([3, 4, 5, 1, 2, 2, 6, 7, 8]);
    expect(boosted.tap(1, 1)!.energy).toBe(26);
  });

  it('开局蓄能直接给 40% 能量', () => {
    const engine = new PopEngine(DEFAULT_CONFIG, 1, modifierById('starter'));
    expect(engine.energy).toBe(Math.round(DEFAULT_CONFIG.energyMax * 0.4));
  });

  it('巨群猎手只放大首群得分', () => {
    const cfg: GameConfig = { ...small, energyMax: 1e9 };
    const cells = [1, 1, 1, 1, 1, 4, 2, 2, 3];
    const plain = new PopEngine(cfg, 1);
    plain.load(cells);
    expect(plain.tap(0, 0)!.score).toBe(290);

    const boost = new PopEngine(cfg, 1, modifierById('bigGroup'));
    boost.load(cells);
    expect(boost.tap(0, 0)!.score).toBe(435);
  });
});
