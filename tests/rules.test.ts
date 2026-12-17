import { describe, expect, it } from 'vitest';
import { createBoard, hasMove } from '../assets/scripts/core/board';
import { DEFAULT_CONFIG } from '../assets/scripts/core/config';
import { applyGravity, ensurePlayable, findAutoGroups, scorePop } from '../assets/scripts/core/rules';
import { Rng } from '../assets/scripts/core/rng';

/** 精确局面测试默认关闭补充 */
const cfg = { ...DEFAULT_CONFIG, refill: false };
const cellsOf = (cells: ArrayLike<number>) => Array.from(cells);

describe('applyGravity', () => {
  it('每列向下补位并记录移动', () => {
    // 1 · 2
    // · 3 ·
    // 4 5 6
    const board = createBoard(3, 3, [1, 0, 2, 0, 3, 0, 4, 5, 6]);
    const { moves, moved } = applyGravity(board, cfg, new Rng(1));
    expect(cellsOf(board.cells)).toEqual([0, 0, 0, 1, 3, 2, 4, 5, 6]);
    expect(moves).toEqual([
      { from: 0, to: 3, color: 1 },
      { from: 2, to: 5, color: 2 },
    ]);
    expect(Array.from(moved)).toEqual([0, 0, 0, 1, 0, 1, 0, 0, 0]);
  });

  it('只消掉顶行时下面的泡泡不动', () => {
    const board = createBoard(3, 3, [1, 0, 0, 3, 4, 5, 6, 7, 8]);
    const { moves } = applyGravity(board, cfg, new Rng(1));
    expect(moves).toEqual([]);
    expect(cellsOf(board.cells)).toEqual([1, 0, 0, 3, 4, 5, 6, 7, 8]);
  });

  it('没有空隙时不产生移动', () => {
    const board = createBoard(2, 2, [1, 2, 3, 4]);
    const { moves } = applyGravity(board, cfg, new Rng(1));
    expect(moves).toEqual([]);
    expect(cellsOf(board.cells)).toEqual([1, 2, 3, 4]);
  });

  it('开启补充时从顶部填满', () => {
    const board = createBoard(3, 1, [1, 0, 0]);
    const { moves, moved } = applyGravity(board, { ...cfg, refill: true }, new Rng(1));
    expect(board.cells[2]).toBe(1);
    expect(moves.length).toBe(3);
    expect(moves.filter((m) => m.from === -1).length).toBe(2);
    for (let i = 0; i < 2; i++) {
      expect(board.cells[i]).toBeGreaterThanOrEqual(1);
      expect(board.cells[i]).toBeLessThanOrEqual(cfg.colors);
    }
    expect(Array.from(moved)).toEqual([1, 1, 1]);
  });
});

describe('findAutoGroups', () => {
  //     · 2 ·        第 1 格的 2 没移动过
  //     2 2 ·        第 3、4 格的 2 移动过，三格组成一个群
  //     3 3 3        第 6~8 格的三个 3 没移动过
  const board = createBoard(3, 3, [0, 2, 0, 2, 2, 0, 3, 3, 3]);
  const moved = Uint8Array.from([0, 0, 0, 1, 1, 0, 0, 0, 0]);

  it('moved：只消移动过的泡泡参与的群', () => {
    const groups = findAutoGroups(board, cfg, moved);
    expect(groups.length).toBe(1);
    expect(groups[0].sort()).toEqual([1, 3, 4]);
  });

  it('all：所有达到数量的群都消', () => {
    const groups = findAutoGroups(board, { ...cfg, autoScope: 'all' }, moved);
    expect(groups.length).toBe(2);
    expect(groups.map((g) => g.length).sort()).toEqual([3, 3]);
  });

  it('没有泡泡移动过时，moved 模式不消任何群', () => {
    expect(findAutoGroups(board, cfg, new Uint8Array(9))).toEqual([]);
  });
});

describe('scorePop', () => {
  it('按个数和连锁倍率计分', () => {
    expect(scorePop(2, 1, cfg)).toBe(20);
    expect(scorePop(3, 1, cfg)).toBe(110);
    expect(scorePop(3, 2, cfg)).toBe(140);
  });

  it('点大群的单次收益高于小群', () => {
    expect(scorePop(5, 1, cfg)).toBeGreaterThan(scorePop(4, 1, cfg));
    expect(scorePop(4, 1, cfg)).toBeGreaterThan(scorePop(3, 1, cfg));
  });

  it('自动连锁不享受大群额外奖励', () => {
    expect(scorePop(5, 2, cfg, false)).toBe(100);
    expect(scorePop(5, 2, cfg, true)).toBe(340);
  });

  it('倍率不超过上限', () => {
    expect(scorePop(3, 5, cfg)).toBe(170);
    expect(scorePop(3, 9, cfg)).toBe(170);
  });
});

describe('ensurePlayable', () => {
  it('可玩局面不重排', () => {
    const board = createBoard(3, 3, [1, 1, 2, 3, 4, 5, 6, 7, 8]);
    const before = Array.from(board.cells);
    expect(ensurePlayable(board, cfg, new Rng(1))).toBe(false);
    expect(Array.from(board.cells)).toEqual(before);
  });

  it('无解局面会被重排到有解', () => {
    // 每行每列相邻都不同色，不存在 ≥2 的同色群
    const board = createBoard(3, 3, [1, 2, 3, 4, 5, 1, 2, 3, 4]);
    expect(hasMove(board, cfg.minTap)).toBe(false);
    expect(ensurePlayable(board, cfg, new Rng(1))).toBe(true);
    expect(hasMove(board, cfg.minTap)).toBe(true);
  });

  it('理论上无法凑出可点群时返回失败', () => {
    const board = createBoard(3, 3, [1, 2, 3, 4, 5, 1, 2, 3, 4]);
    const impossible = { ...cfg, minTap: 10 };
    expect(ensurePlayable(board, impossible, new Rng(1))).toBe(false);
    expect(hasMove(board, impossible.minTap)).toBe(false);
  });
});
