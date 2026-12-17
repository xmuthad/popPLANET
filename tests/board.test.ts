import { describe, expect, it } from 'vitest';
import { createBoard, findGroup, findGroups, generateBoard, hasMove } from '../assets/scripts/core/board';
import { Rng } from '../assets/scripts/core/rng';

describe('findGroup', () => {
  it('只返回四邻接的同色泡泡', () => {
    const board = createBoard(3, 3, [1, 2, 1, 2, 1, 2, 1, 2, 1]);
    expect(findGroup(board, 1, 1)).toEqual([4]);
    expect(findGroup(board, 0, 0)).toEqual([0]);
  });

  it('横向和纵向都算相邻', () => {
    const board = createBoard(3, 3, [1, 1, 0, 1, 0, 0, 0, 0, 0]);
    expect(findGroup(board, 0, 0).sort()).toEqual([0, 1, 3]);
  });

  it('同一行首尾不相邻，也不跨行相连', () => {
    // 1 2 1
    // 2 3 2
    const board = createBoard(2, 3, [1, 2, 1, 2, 3, 2]);
    expect(findGroup(board, 0, 0)).toEqual([0]);
    expect(findGroup(board, 0, 2)).toEqual([2]);
    // 对角线上的 2 互不相邻
    expect(findGroup(board, 1, 0)).toEqual([3]);
    expect(findGroup(board, 0, 1)).toEqual([1]);
  });

  it('空白格和越界坐标返回空', () => {
    const board = createBoard(2, 2, [1, 0, 0, 0]);
    expect(findGroup(board, 0, 1)).toEqual([]);
    expect(findGroup(board, 5, 0)).toEqual([]);
    expect(findGroup(board, 0, -1)).toEqual([]);
  });
});

describe('findGroups / hasMove', () => {
  it('每个非空泡泡恰好出现在一个群里', () => {
    // 1 1 2
    // 3 1 2
    // 3 4 ·
    const board = createBoard(3, 3, [1, 1, 2, 3, 1, 2, 3, 4, 0]);
    const groups = findGroups(board);
    const all = groups.flat();
    expect(all.length).toBe(8);
    expect(new Set(all).size).toBe(8);
    expect(groups.map((g) => g.length).sort()).toEqual([1, 2, 2, 3]);
  });

  it('hasMove 按最小群大小判断', () => {
    // 1 2
    // 3 2
    const board = createBoard(2, 2, [1, 2, 3, 2]);
    expect(hasMove(board, 2)).toBe(true);
    expect(hasMove(board, 3)).toBe(false);
  });
});

describe('generateBoard', () => {
  it('生成合法颜色并保证有解', () => {
    const board = generateBoard(9, 9, 5, 2, new Rng(42));
    expect(board.cells.length).toBe(81);
    for (const color of board.cells) {
      expect(color).toBeGreaterThanOrEqual(1);
      expect(color).toBeLessThanOrEqual(5);
    }
    expect(hasMove(board, 2)).toBe(true);
  });

  it('相同种子生成相同局面', () => {
    const a = generateBoard(9, 9, 5, 2, new Rng(7));
    const b = generateBoard(9, 9, 5, 2, new Rng(7));
    expect(Array.from(a.cells)).toEqual(Array.from(b.cells));
  });
});
