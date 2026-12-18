import { Board, findGroup, generateBoard, hasMove } from './board';
import { DEFAULT_CONFIG, GameConfig, TimedAct } from './config';
import {
  FallEvent,
  FallMove,
  OverdriveEvent,
  PopEvent,
  ReshuffleEvent,
  TurnEvent,
  applyGravity,
  ensurePlayable,
  findAutoGroups,
  removeCells,
  scorePop,
} from './rules';
import { Rng } from './rng';
import type { Modifier } from './modifiers';
import type { WrapSpecial } from './arcade';

export type GameState = 'playing' | 'over';
export type EndReason = 'time' | 'dead';

/** 当前幕对引擎的影响：颜色数、得分/能量倍率与特殊泡泡 */
export interface ActEffects {
  index: 1 | 2 | 3;
  colors: number;
  scoreFactor: number;
  /** 起手大群加成倍率，第二幕用它抵消第六色造成的群变小 */
  groupBonusFactor: number;
  energyFactor: number;
  spawnSpecial: boolean;
}

/** 特殊泡泡的额外得分与能量 */
const SPECIAL_SCORE = 60;
const SPECIAL_ENERGY = 12;

/** 一次点击的完整结果。视图按 events 顺序播放动画 */
export interface TurnResult {
  events: TurnEvent[];
  score: number;
  maxChain: number;
  popped: number;
  /** 本回合结束后的能量值 */
  energy: number;
  /** 本回合是否触发了暴走 */
  overdrive: boolean;
  /** 暴走清屏获得的奖励分 */
  blastScore: number;
  /** 玩家本次点击的初始群大小，供即时任务判定 */
  initialGroup: number;
  /** 本回合的自动连锁次数（不含第一次点击） */
  chains: number;
  /** 本回合实际使用的得分倍率（连击 × 狂热），供飘字显示 */
  scoreMultiplier: number;
}

export class PopEngine {
  readonly cfg: GameConfig;
  readonly board: Board;
  score = 0;
  moves = 0;
  state: GameState = 'playing';
  endReason: EndReason | null = null;
  /** 当前能量，满时触发暴走 */
  energy = 0;
  /** 本局暴走次数 */
  overdriveCount = 0;
  /** 狂热时刻剩余秒数；大于 0 时得分和能量获取翻倍 */
  frenzyLeft = 0;
  /** 暴走冷却剩余秒数；大于 0 时能量获取减半 */
  cooldownLeft = 0;
  /** 本局累计消除的泡泡（含连锁与暴走） */
  totalPopped = 0;
  /** 本局达到过的最大连锁数 */
  bestChain = 0;
  /** 当前幕的节奏参数，由渲染层或模拟脚本按进行时间推进 */
  act: ActEffects;
  /** 每幕已经触发的大招次数；每幕最多一次 */
  readonly actOverdrives: [number, number, number] = [0, 0, 0];
  private rng: Rng;
  /** 本局选中的词条；null 表示未选词条 */
  private readonly mod: Modifier | null;
  /** 第三幕等场景刷出的特殊泡泡标记：索引 → 图标类型 */
  private specialCells = new Map<number, WrapSpecial>();

  constructor(
    cfg: GameConfig = DEFAULT_CONFIG,
    seed: number = Date.now() >>> 0,
    mod: Modifier | null = null,
  ) {
    this.cfg = cfg;
    this.mod = mod;
    this.rng = new Rng(seed);
    this.board = generateBoard(cfg.rows, cfg.cols, cfg.colors, cfg.minTap, this.rng);
    this.act = {
      index: 1,
      colors: cfg.colors,
      scoreFactor: 1,
      groupBonusFactor: 1,
      energyFactor: 1,
      spawnSpecial: false,
    };
    // 「开局蓄能」类词条直接在开局给一部分能量，省掉前几步的热身
    if (mod?.startEnergyRatio) {
      this.energy = Math.min(cfg.energyMax, Math.round(cfg.energyMax * mod.startEnergyRatio));
    }
  }

  /** 切换当前幕：颜色数、得分/能量倍率与特殊泡泡随之改变；换幕时清空能量与大招次数限制 */
  setAct(act: TimedAct): void {
    const changed = act.index !== this.act.index;
    this.act = {
      index: act.index,
      colors: act.colors,
      scoreFactor: act.scoreFactor,
      groupBonusFactor: act.groupBonusFactor,
      energyFactor: act.energyFactor,
      spawnSpecial: act.spawnSpecial,
    };
    if (changed) {
      // 每一幕重新蓄能，保证每幕都能独立打出一发计划内大招
      this.energy = 0;
      this.cooldownLeft = 0;
    }
  }

  /** 本幕大招是否已经用过 */
  get actUltimateUsed(): boolean {
    return this.actOverdrives[this.act.index - 1] > 0;
  }

  /** 供渲染层标记特殊泡泡 */
  specials(): ReadonlyMap<number, WrapSpecial> {
    return this.specialCells;
  }

  /** 测试和调试用：在指定格子放一个特殊泡泡 */
  setSpecial(index: number, kind: WrapSpecial): void {
    if (this.board.cells[index] !== 0) this.specialCells.set(index, kind);
  }

  groupAt(row: number, col: number): number[] {
    return findGroup(this.board, row, col);
  }

  get isOver(): boolean {
    return this.state === 'over';
  }

  /** 点击一个泡泡。群太小或已结束时返回 null；否则同步算出整个回合 */
  tap(row: number, col: number, comboMultiplier = 1): TurnResult | null {
    if (this.state !== 'playing') return null;

    const cfg = this.activeCfg();
    // 第二幕的「大群加成」只放大起手群，自动连锁仍按基础规则结算
    const scoreCfg = this.act.groupBonusFactor !== 1
      ? { ...cfg, scoreGroupBonus: cfg.scoreGroupBonus * this.act.groupBonusFactor }
      : cfg;
    const group = findGroup(this.board, row, col);
    if (group.length < cfg.minTap) return null;
    const initialCount = group.length;
    // 本回合开始时是否处于狂热；刚触发的暴走从下一回合开始翻倍
    const frenzyActive = this.frenzyLeft > 0;

    const events: TurnEvent[] = [];
    let chain = 0;
    let gained = 0;
    let popped = 0;
    let pending = group;
    let isAuto = false;
    let specialScore = 0;
    let specialEnergy = 0;

    while (pending.length > 0 && chain < cfg.maxChain) {
      chain++;
      // 特殊泡泡被捏破时额外给分和能量，然后随本体一起消失
      const specials = this.takeSpecials(pending);
      specialScore += specials * SPECIAL_SCORE;
      specialEnergy += specials * SPECIAL_ENERGY;

      removeCells(this.board, pending);
      let points = scorePop(pending.length, chain, scoreCfg, !isAuto);
      // 「巨群猎手」词条只放大玩家点掉的首群，不影响自动连锁
      if (!isAuto && this.mod?.bigGroupFactor && pending.length >= 5) {
        points = Math.round(points * this.mod.bigGroupFactor);
      }
      gained += points;
      popped += pending.length;
      const pop: PopEvent = {
        kind: 'pop',
        cells: pending,
        chain,
        score: points,
        isAuto,
        isSuper: chain >= cfg.superChain,
      };
      events.push(pop);

      const { moves, moved } = applyGravity(this.board, cfg, this.rng, false);
      this.shiftSpecials(moves);
      if (moves.length === 0) break;

      const fall: FallEvent = { kind: 'fall', moves };
      events.push(fall);

      pending = findAutoGroups(this.board, cfg, moved).flat();
      isAuto = true;
    }

    // 回合末一次性补满，避免中途补充引发连锁雪崩
    if (cfg.refill) {
      const { moves } = applyGravity(this.board, cfg, this.rng, true);
      this.shiftSpecials(moves);
      if (moves.length > 0) {
        const last = events[events.length - 1];
        if (last !== undefined && last.kind === 'fall') {
          last.moves.push(...moves);
        } else {
          events.push({ kind: 'fall', moves });
        }
      }
    }

    gained += specialScore;
    // 第三幕的双倍只作用于消除得分，暴走奖励是固定奖励，不参与翻倍
    const baseGained = gained;

    // 本局统计：消除数与最大连锁，供结算面板展示
    this.totalPopped += popped;
    this.bestChain = Math.max(this.bestChain, chain);

    // 狂热时刻能量获取翻倍；暴走冷却期间减半；第三幕再翻倍；词条再乘一次
    const energyMultiplier =
      (this.frenzyLeft > 0 ? 2 : 1) *
      (this.cooldownLeft > 0 ? cfg.cooldownEnergyFactor : 1) *
      this.act.energyFactor *
      (this.mod?.energyFactor ?? 1);
    const rawEnergy =
      popped * cfg.energyPerBubble +
      Math.max(0, chain - 1) * cfg.energyPerChain +
      Math.max(0, initialCount - 2) * cfg.energyGroupBonus +
      specialEnergy;
    // 单回合能量获取上限随幕同步放大，避免第三幕双倍被旧上限吃掉
    const energyCap = Math.round(cfg.energyGainCap * Math.max(1, this.act.energyFactor));
    const gainedEnergy = Math.min(energyCap, Math.round(rawEnergy * energyMultiplier));
    // 本幕大招用掉后不再蓄能，能量条保持空，下一幕重新开始
    this.energy = this.actUltimateUsed
      ? 0
      : Math.min(cfg.energyMax, this.energy + gainedEnergy);

    let blastScore = 0;
    let overdrive = false;
    // 每幕最多一次大招；能量满且本幕还没用过时触发
    if (this.energy >= cfg.energyMax && this.cooldownLeft <= 0 && !this.actUltimateUsed) {
      overdrive = true;
      const cells: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] !== 0) cells.push(i);
      }
      blastScore = cells.length * cfg.scorePerBubble;
      gained += blastScore;
      this.totalPopped += cells.length;

      removeCells(this.board, cells);
      // 暴走会清空棋盘，特殊泡泡标记一并失效
      this.specialCells.clear();
      const blast: OverdriveEvent = { kind: 'overdrive', cells, score: blastScore };
      events.push(blast);

      const { moves } = applyGravity(this.board, cfg, this.rng, true);
      if (moves.length > 0) events.push({ kind: 'fall', moves });

      this.energy = 0;
      this.overdriveCount++;
      this.actOverdrives[this.act.index - 1]++;
      this.cooldownLeft = cfg.overdriveCooldown;
      this.frenzyLeft = cfg.frenzyDuration;
    }

    // 幕倍率：第一幕轻微收敛、第二幕加压、第三幕整体翻倍；暴走奖励分不参与
    const finaleFactor = this.act.index === 3 && this.mod?.finaleFactor ? this.mod.finaleFactor : 1;
    const actFactor = this.act.scoreFactor * finaleFactor;
    if (actFactor !== 1) {
      // 用整体相乘再取整，第一幕的 0.95 收敛也能按预期落到整数
      gained = gained - baseGained + Math.round(baseGained * actFactor);
    }

    // 连击与狂热都体现在最终得分上；事件里保留基础分，供逐条飘字使用
    const scoreMultiplier = comboMultiplier * (frenzyActive ? 2 : 1);
    if (scoreMultiplier > 1) {
      const bonus = Math.round(gained * (scoreMultiplier - 1));
      gained += bonus;
    }

    this.score += gained;
    this.moves++;

    // 持续补充模式下，补满后若仍无点可点，重排棋盘兜底
    if (cfg.refill && ensurePlayable(this.board, cfg, this.rng)) {
      const cells: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] !== 0) cells.push(i);
      }
      const reshuffle: ReshuffleEvent = { kind: 'reshuffle', cells };
      events.push(reshuffle);
    }
    // 第三幕刷新特殊泡泡，给终局多一点爆发机会
    if (this.act.spawnSpecial) this.spawnSpecial();

    // 无补充模式（以及重排失败时）没有可点群就结束，避免引擎卡在 playing
    if (!hasMove(this.board, cfg.minTap)) {
      this.state = 'over';
      this.endReason = 'dead';
    }

    return {
      events,
      score: gained,
      maxChain: chain,
      popped,
      energy: this.energy,
      overdrive,
      blastScore,
      initialGroup: initialCount,
      chains: Math.max(0, chain - 1),
      scoreMultiplier,
    };
  }

  /**
   * 计划内大招：本幕结束时若能量还没满，强制清屏一次，保证每幕都有高潮。
   * actIndex 默认当前幕；换幕瞬间要给上一幕补发时显式传入。
   */
  forceOverdrive(actIndex: 1 | 2 | 3 = this.act.index): TurnResult | null {
    if (this.state !== 'playing') return null;
    if (this.actOverdrives[actIndex - 1] > 0) return null;

    const cfg = this.activeCfg();
    const cells: number[] = [];
    for (let i = 0; i < this.board.cells.length; i++) {
      if (this.board.cells[i] !== 0) cells.push(i);
    }
    if (cells.length === 0) return null;

    const events: TurnEvent[] = [];
    const blastScore = cells.length * cfg.scorePerBubble;
    this.totalPopped += cells.length;
    removeCells(this.board, cells);
    this.specialCells.clear();
    events.push({ kind: 'overdrive', cells, score: blastScore });

    const { moves } = applyGravity(this.board, cfg, this.rng, true);
    if (moves.length > 0) events.push({ kind: 'fall', moves });

    this.score += blastScore;
    this.moves++;
    this.overdriveCount++;
    this.actOverdrives[actIndex - 1]++;
    this.energy = 0;
    this.cooldownLeft = cfg.overdriveCooldown;
    this.frenzyLeft = cfg.frenzyDuration;

    // 清屏补满后若仍无点可点，重排兜底
    if (cfg.refill && ensurePlayable(this.board, cfg, this.rng)) {
      const all: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] !== 0) all.push(i);
      }
      events.push({ kind: 'reshuffle', cells: all });
    }

    return {
      events,
      score: blastScore,
      maxChain: 0,
      popped: cells.length,
      energy: this.energy,
      overdrive: true,
      blastScore,
      initialGroup: 0,
      chains: 0,
      scoreMultiplier: 1,
    };
  }

  /** 当前幕的颜色数可能高于基础配置，补充和重排都按当前幕取色 */
  private activeCfg(): GameConfig {
    return this.act.colors === this.cfg.colors ? this.cfg : { ...this.cfg, colors: this.act.colors };
  }

  /** 取出并统计一组格子里的特殊泡泡数量 */
  private takeSpecials(cells: number[]): number {
    let count = 0;
    for (const cell of cells) {
      if (this.specialCells.delete(cell)) count++;
    }
    return count;
  }

  /** 下落后把特殊泡泡标记跟着泡泡一起移动；from 为 -1 的新泡泡不继承标记 */
  private shiftSpecials(moves: FallMove[]): void {
    if (this.specialCells.size === 0 || moves.length === 0) return;
    const next = new Map<number, WrapSpecial>();
    for (const move of moves) {
      if (move.from < 0) continue;
      const kind = this.specialCells.get(move.from);
      if (kind) next.set(move.to, kind);
    }
    this.specialCells = next;
  }

  /** 第三幕按概率刷新特殊泡泡，场上最多同时两个 */
  private spawnSpecial(): void {
    if (this.specialCells.size >= 2) return;
    if (this.rng.int(100) >= 35) return;
    const cells = this.board.cells;
    for (let attempt = 0; attempt < 12; attempt++) {
      const index = this.rng.int(cells.length);
      if (cells[index] !== 0 && !this.specialCells.has(index)) {
        this.specialCells.set(index, 'gold');
        return;
      }
    }
  }

  /** 结束一局：限时模式由渲染层计时器调用 */
  endRun(reason: EndReason = 'time'): void {
    if (this.state !== 'playing') return;
    this.state = 'over';
    this.endReason = reason;
  }

  restart(seed: number = Date.now() >>> 0): void {
    this.rng = new Rng(seed);
    this.board.cells.set(
      generateBoard(this.cfg.rows, this.cfg.cols, this.cfg.colors, this.cfg.minTap, this.rng).cells,
    );
    this.score = 0;
    this.moves = 0;
    this.state = 'playing';
    this.endReason = null;
    this.energy = 0;
    this.overdriveCount = 0;
    this.frenzyLeft = 0;
    this.cooldownLeft = 0;
    this.totalPopped = 0;
    this.bestChain = 0;
    this.specialCells.clear();
    this.actOverdrives.fill(0);
  }

  /** 直接载入一个局面（测试和调试用） */
  load(cells: ArrayLike<number>): void {
    this.board.cells.set(cells);
    this.score = 0;
    this.moves = 0;
    this.state = 'playing';
    this.endReason = null;
    this.energy = 0;
    this.overdriveCount = 0;
    this.frenzyLeft = 0;
    this.cooldownLeft = 0;
    this.totalPopped = 0;
    this.bestChain = 0;
    this.specialCells.clear();
    this.actOverdrives.fill(0);
  }

  /** 每帧推进狂热倒计时与暴走冷却；只由渲染层在未暂停时调用 */
  update(dt: number): void {
    if (this.frenzyLeft > 0) this.frenzyLeft = Math.max(0, this.frenzyLeft - dt);
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
  }
}
