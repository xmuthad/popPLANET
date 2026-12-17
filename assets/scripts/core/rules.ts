import { Board, findGroups, hasMove } from './board';
import { GameConfig } from './config';
import { Rng } from './rng';

/** 一个泡泡的下落：from 为 -1 表示从顶部新补充的泡泡 */
export interface FallMove {
  from: number;
  to: number;
  color: number;
}

export interface PopEvent {
  kind: 'pop';
  cells: number[];
  chain: number;
  score: number;
  isAuto: boolean;
  isSuper: boolean;
}

export interface FallEvent {
  kind: 'fall';
  moves: FallMove[];
}

/** 能量满时的全屏暴走：清空棋盘并结算奖励分 */
export interface OverdriveEvent {
  kind: 'overdrive';
  cells: number[];
  score: number;
}

/** 棋盘补满后仍没有可点的群时，整盘重排 */
export interface ReshuffleEvent {
  kind: 'reshuffle';
  cells: number[];
}

export type TurnEvent = PopEvent | FallEvent | OverdriveEvent | ReshuffleEvent;

/** 一次消除的得分。initial 为 true 时代表玩家点掉的第一群，额外奖励大群；
 *  自动连锁只按连锁倍率计分，避免得分被运气掉落主导。 */
export function scorePop(count: number, chain: number, cfg: GameConfig, initial = true): number {
  const chainScore = count * Math.min(chain, cfg.chainMultiplierCap);
  const groupBonus = initial ? cfg.scoreGroupBonus * Math.max(0, count - 2) : 0;
  return cfg.scorePerBubble * (chainScore + groupBonus);
}

export function removeCells(board: Board, cells: number[]): void {
  for (const i of cells) board.cells[i] = 0;
}

/** 每列泡泡向下补位。返回移动记录，以及被移动过的位置标记。
 *  doRefill 为 true 时把空位从顶部补满；默认沿用配置里的补充开关 */
export function applyGravity(
  board: Board,
  cfg: GameConfig,
  rng: Rng,
  doRefill: boolean = cfg.refill,
): { moves: FallMove[]; moved: Uint8Array } {
  const { rows, cols, cells } = board;
  const moves: FallMove[] = [];
  const moved = new Uint8Array(rows * cols);

  for (let c = 0; c < cols; c++) {
    let write = rows - 1;
    for (let r = rows - 1; r >= 0; r--) {
      const color = cells[r * cols + c];
      if (color === 0) continue;
      if (write !== r) {
        const from = r * cols + c;
        const to = write * cols + c;
        cells[to] = color;
        cells[from] = 0;
        moves.push({ from, to, color });
        moved[to] = 1;
      }
      write--;
    }
    if (doRefill) {
      for (; write >= 0; write--) {
        const to = write * cols + c;
        cells[to] = 1 + rng.int(cfg.colors);
        moves.push({ from: -1, to, color: cells[to] });
        moved[to] = 1;
      }
    }
  }
  return { moves, moved };
}

/** 下落后可以自动消除的群 */
export function findAutoGroups(board: Board, cfg: GameConfig, moved: Uint8Array): number[][] {
  return findGroups(board).filter((group) => {
    if (group.length < cfg.autoMatch) return false;
    if (cfg.autoScope === 'all') return true;
    return group.some((i) => moved[i] === 1);
  });
}

/** 保证棋盘至少有一个可点的群。
 *  先尝试随机交换保留现有布局，失败则整盘重排。
 *  返回是否发生了重排（需要通知渲染层刷新棋盘）。 */
export function ensurePlayable(board: Board, cfg: GameConfig, rng: Rng): boolean {
  if (hasMove(board, cfg.minTap)) return false;

  const { cells } = board;
  const count = cells.length;
  // 理论上不可能凑出可点群时直接失败，避免无意义地反复随机
  if (cfg.minTap > count) return false;

  // 交换两个格子通常就能破掉无解局面，尽量保留原有泡泡
  for (let attempt = 0; attempt < 64; attempt++) {
    const a = rng.int(count);
    const b = rng.int(count);
    if (a === b) continue;
    const tmp = cells[a];
    cells[a] = cells[b];
    cells[b] = tmp;
    if (hasMove(board, cfg.minTap)) return true;
    cells[a] = cells[b];
    cells[b] = tmp;
  }

  // 兜底：整盘重新随机，直到有解
  for (let attempt = 0; attempt < 100; attempt++) {
    for (let i = 0; i < count; i++) cells[i] = 1 + rng.int(cfg.colors);
    if (hasMove(board, cfg.minTap)) return true;
  }
  return hasMove(board, cfg.minTap);
}
