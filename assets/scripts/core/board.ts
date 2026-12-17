import { Rng } from './rng';

/** 棋盘：一维数组，0 表示空，1..colors 表示颜色。索引 = row * cols + col */
export interface Board {
  rows: number;
  cols: number;
  cells: Int8Array;
}

export function createBoard(rows: number, cols: number, cells?: ArrayLike<number>): Board {
  const count = rows * cols;
  if (cells && cells.length !== count) {
    throw new Error(`cells 长度 ${cells.length} 与 ${rows}×${cols} 不符`);
  }
  return { rows, cols, cells: Int8Array.from(cells ?? new Array(count).fill(0)) };
}

/** 返回 (row, col) 所在的四邻接同色群的全部索引；空白格返回空数组 */
export function findGroup(board: Board, row: number, col: number): number[] {
  const { rows, cols, cells } = board;
  if (row < 0 || row >= rows || col < 0 || col >= cols) return [];

  const start = row * cols + col;
  const color = cells[start];
  if (color === 0) return [];

  const visited = new Uint8Array(rows * cols);
  const stack: number[] = [start];
  const group: number[] = [];
  visited[start] = 1;

  const visit = (i: number): void => {
    if (visited[i] === 0 && cells[i] === color) {
      visited[i] = 1;
      stack.push(i);
    }
  };

  while (stack.length > 0) {
    const i = stack.pop() as number;
    group.push(i);
    const r = (i / cols) | 0;
    const c = i % cols;
    if (r > 0) visit(i - cols);
    if (r < rows - 1) visit(i + cols);
    if (c > 0) visit(i - 1);
    if (c < cols - 1) visit(i + 1);
  }
  return group;
}

/** 返回棋盘上所有连通的同色群（含单个泡泡） */
export function findGroups(board: Board): number[][] {
  const seen = new Uint8Array(board.rows * board.cols);
  const groups: number[][] = [];
  for (let i = 0; i < board.cells.length; i++) {
    if (seen[i] === 1 || board.cells[i] === 0) continue;
    const group = findGroup(board, (i / board.cols) | 0, i % board.cols);
    for (const j of group) seen[j] = 1;
    groups.push(group);
  }
  return groups;
}

export function hasMove(board: Board, minSize: number): boolean {
  return findGroups(board).some((group) => group.length >= minSize);
}

/** 生成随机开局，保证至少有一个可点的群 */
export function generateBoard(
  rows: number,
  cols: number,
  colors: number,
  minTap: number,
  rng: Rng,
): Board {
  const board = createBoard(rows, cols);
  for (let attempt = 0; attempt < 100; attempt++) {
    for (let i = 0; i < board.cells.length; i++) {
      board.cells[i] = 1 + rng.int(colors);
    }
    if (hasMove(board, minTap)) return board;
  }
  return board;
}
