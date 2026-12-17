import { Board, findGroup, generateBoard, hasMove } from './board';
import { DEFAULT_CONFIG, GameConfig } from './config';
import {
  FallEvent,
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

export type GameState = 'playing' | 'over';
export type EndReason = 'time' | 'dead';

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
  private rng: Rng;

  constructor(cfg: GameConfig = DEFAULT_CONFIG, seed: number = Date.now() >>> 0) {
    this.cfg = cfg;
    this.rng = new Rng(seed);
    this.board = generateBoard(cfg.rows, cfg.cols, cfg.colors, cfg.minTap, this.rng);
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

    const group = findGroup(this.board, row, col);
    if (group.length < this.cfg.minTap) return null;
    const initialCount = group.length;
    // 本回合开始时是否处于狂热；刚触发的暴走从下一回合开始翻倍
    const frenzyActive = this.frenzyLeft > 0;

    const events: TurnEvent[] = [];
    let chain = 0;
    let gained = 0;
    let popped = 0;
    let pending = group;
    let isAuto = false;

    while (pending.length > 0 && chain < this.cfg.maxChain) {
      chain++;
      removeCells(this.board, pending);
      const points = scorePop(pending.length, chain, this.cfg, !isAuto);
      gained += points;
      popped += pending.length;
      const pop: PopEvent = {
        kind: 'pop',
        cells: pending,
        chain,
        score: points,
        isAuto,
        isSuper: chain >= this.cfg.superChain,
      };
      events.push(pop);

      const { moves, moved } = applyGravity(this.board, this.cfg, this.rng, false);
      if (moves.length === 0) break;

      const fall: FallEvent = { kind: 'fall', moves };
      events.push(fall);

      pending = findAutoGroups(this.board, this.cfg, moved).flat();
      isAuto = true;
    }

    // 回合末一次性补满，避免中途补充引发连锁雪崩
    if (this.cfg.refill) {
      const { moves } = applyGravity(this.board, this.cfg, this.rng, true);
      if (moves.length > 0) {
        const last = events[events.length - 1];
        if (last !== undefined && last.kind === 'fall') {
          last.moves.push(...moves);
        } else {
          events.push({ kind: 'fall', moves });
        }
      }
    }

    // 本局统计：消除数与最大连锁，供结算面板展示
    this.totalPopped += popped;
    this.bestChain = Math.max(this.bestChain, chain);

    // 狂热时刻能量获取翻倍；暴走冷却期间减半，避免连续暴走刷分
    const energyMultiplier =
      (this.frenzyLeft > 0 ? 2 : 1) * (this.cooldownLeft > 0 ? this.cfg.cooldownEnergyFactor : 1);
    const rawEnergy =
      popped * this.cfg.energyPerBubble +
      Math.max(0, chain - 1) * this.cfg.energyPerChain +
      Math.max(0, initialCount - 2) * this.cfg.energyGroupBonus;
    // 单回合能量获取上限：一次超大群或长连锁也不能直接充满
    const gainedEnergy = Math.min(this.cfg.energyGainCap, Math.round(rawEnergy * energyMultiplier));
    this.energy = Math.min(this.cfg.energyMax, this.energy + gainedEnergy);

    let blastScore = 0;
    let overdrive = false;
    // 冷却期间即使能量已满也等到冷却结束再触发，保证两次暴走之间至少隔一段可操作时间
    if (this.energy >= this.cfg.energyMax && this.cooldownLeft <= 0) {
      overdrive = true;
      const cells: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] !== 0) cells.push(i);
      }
      blastScore = cells.length * this.cfg.scorePerBubble;
      gained += blastScore;
      this.totalPopped += cells.length;

      removeCells(this.board, cells);
      const blast: OverdriveEvent = { kind: 'overdrive', cells, score: blastScore };
      events.push(blast);

      const { moves } = applyGravity(this.board, this.cfg, this.rng, true);
      if (moves.length > 0) events.push({ kind: 'fall', moves });

      this.energy = 0;
      this.overdriveCount++;
      this.cooldownLeft = this.cfg.overdriveCooldown;
      this.frenzyLeft = this.cfg.frenzyDuration;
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
    if (this.cfg.refill && ensurePlayable(this.board, this.cfg, this.rng)) {
      const cells: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] !== 0) cells.push(i);
      }
      const reshuffle: ReshuffleEvent = { kind: 'reshuffle', cells };
      events.push(reshuffle);
    }

    // 无补充模式（以及重排失败时）没有可点群就结束，避免引擎卡在 playing
    if (!hasMove(this.board, this.cfg.minTap)) {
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
  }

  /** 每帧推进狂热倒计时与暴走冷却；只由渲染层在未暂停时调用 */
  update(dt: number): void {
    if (this.frenzyLeft > 0) this.frenzyLeft = Math.max(0, this.frenzyLeft - dt);
    if (this.cooldownLeft > 0) this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
  }
}
