import { describe, expect, it } from 'vitest';
import { findGroups } from '../assets/scripts/core/board';
import {
  COLOR_NAMES,
  MergeMode,
  ShooterMode,
  WrapMode,
  WRAP_REFILL_DELAY,
} from '../assets/scripts/core/arcade';
import { DEFAULT_CONFIG, GameConfig } from '../assets/scripts/core/config';

const small: GameConfig = { ...DEFAULT_CONFIG, rows: 3, cols: 3 };

describe('WrapMode 无限泡泡纸', () => {
  it('捏破一个泡泡先留凹坑，延迟后回弹补满', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.set([1, 2, 3, 4, 5, 1, 2, 3, 4]);
    const turn = mode.tap(0)!;
    expect(turn.popped).toEqual([0]);
    expect(turn.fall).toEqual([]);
    expect(turn.gained).toBe(10);
    expect(mode.score).toBe(10);
    expect(mode.count).toBe(1);
    expect(mode.board.cells[0]).toBe(0);
    mode.update(WRAP_REFILL_DELAY + 0.01);
    expect(mode.board.cells[0]).toBeGreaterThan(0);
  });

  it('凹坑还没回弹时再次点同一格返回 null', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.set([1, 2, 3, 4, 5, 1, 2, 3, 4]);
    mode.tap(0);
    expect(mode.tap(0)).toBeNull();
  });

  it('点空格返回 null', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.fill(0);
    expect(mode.tap(0)).toBeNull();
  });

  it('60 秒冲刺：时间到后结束', () => {
    const mode = new WrapMode(small, 1);
    expect(mode.remaining).toBe(60);
    mode.update(30);
    expect(mode.over).toBe(false);
    mode.update(31);
    expect(mode.over).toBe(true);
    expect(mode.resultTitle).toBe('冲刺结束');
  });

  it('捏满一张自动换新纸，分数与张数继续累计', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.fill(1);
    mode.update(1.5);
    mode.sheetProgress = mode.sheetTotal - 1;
    const turn = mode.tap(0)!;
    expect(turn.wrap?.sheetCleared).toBe(true);
    expect(turn.wrap?.sheetIndex).toBe(1);
    expect(turn.wrap?.sheetTime).toBeCloseTo(1.5, 5);
    expect(mode.sheets).toBe(1);
    expect(mode.over).toBe(false);
    expect(mode.score).toBe(10);
    expect(mode.sheetTimes).toHaveLength(1);
    expect(mode.fastestSheet).toBeCloseTo(1.5, 5);
    // 新纸立即铺满，可以继续捏，不用等结算
    expect(mode.sheetProgress).toBe(0);
    expect(Array.from(mode.board.cells).every((color) => color > 0)).toBe(true);
    expect(mode.tap(0)).not.toBeNull();
    expect(mode.sheets).toBe(1);
  });

  it('连续完成五张不中断时逐张记录用时，结算能看到第几张、每张多快', () => {
    const mode = new WrapMode(small, 1);
    for (let sheet = 1; sheet <= 5; sheet++) {
      mode.board.cells.fill(1);
      mode.update(0.5 * sheet);
      mode.sheetProgress = mode.sheetTotal - 1;
      const turn = mode.tap(0)!;
      expect(turn.wrap?.sheetIndex).toBe(sheet);
      expect(mode.sheets).toBe(sheet);
      expect(mode.over).toBe(false);
    }
    expect(mode.sheetTimes).toHaveLength(5);
    expect(mode.sheetTimes[4]).toBeCloseTo(2.5, 5);
    expect(mode.fastestSheet).toBeCloseTo(0.5, 5);
    expect(mode.resultHint()).toContain('5 张');
    expect(mode.resultHint()).toContain('每张');
    expect(mode.over).toBe(false);
  });

  it('星星泡泡炸掉 3×3', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.set([1, 2, 3, 4, 5, 1, 2, 3, 4]);
    mode.setSpecial(4, 'star');
    const turn = mode.tap(4)!;
    expect(turn.popped.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(turn.gained).toBe(9 * 10 + 30);
    expect(turn.wrap?.special).toBe('star');
  });

  it('大泡泡炸十字', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.fill(1);
    mode.setSpecial(4, 'big');
    const turn = mode.tap(4)!;
    expect(turn.popped.sort((a, b) => a - b)).toEqual([1, 3, 4, 5, 7]);
    expect(turn.gained).toBe(5 * 10 + 20);
  });

  it('彩虹泡泡消掉全部同色', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.set([1, 2, 1, 2, 1, 2, 1, 2, 1]);
    mode.setSpecial(0, 'rainbow');
    const turn = mode.tap(0)!;
    expect(turn.popped.length).toBe(5);
    for (const at of turn.popped) expect(mode.board.cells[at]).toBe(0);
    expect(turn.gained).toBe(5 * 10 + 80);
  });

  it('状态栏显示冲刺剩余时间、第几张和本张用时', () => {
    const mode = new WrapMode(small, 1);
    mode.update(2.5);
    const text = mode.status().text;
    expect(text).toContain('58s');
    expect(text).toContain('第 1 张');
    expect(text).toContain('2.5s');
  });

  it('窗口内连续捏会累积连击，停顿后重新计数', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.fill(1);
    expect(mode.tap(0)!.wrap?.combo).toBe(1);
    mode.update(0.1);
    expect(mode.tap(1)!.wrap?.combo).toBe(2);
    expect(mode.bestCombo).toBe(2);
    mode.update(1);
    expect(mode.tap(2)!.wrap?.combo).toBe(1);
  });

  it('连击得分乘 comboScoreMultiplier', () => {
    const mode = new WrapMode(small, 1);
    mode.board.cells.fill(1);
    expect(mode.tap(0)!.gained).toBe(10);
    mode.update(0.1);
    const turn = mode.tap(1)!;
    expect(turn.wrap?.combo).toBe(2);
    expect(turn.wrap?.multiplier).toBeCloseTo(1.1);
    expect(turn.gained).toBe(11);
    expect(mode.score).toBe(21);
  });
});

describe('MergeMode 合成升级', () => {
  it('两个相邻同级合成更高一级', () => {
    const mode = new MergeMode(small, 1);
    mode.board.cells.set([1, 1, 2, 3, 4, 5, 2, 3, 4]);
    expect(mode.tap(0)).toBeNull();
    const turn = mode.tap(1)!;
    expect(turn.popped).toContain(0);
    expect(mode.merges).toBe(1);
    expect(mode.score).toBeGreaterThan(0);
    expect(mode.selection!()).toEqual([]);
    for (const color of mode.board.cells) expect(color).toBeGreaterThan(0);
  });

  it('满级合成触发 3×3 爆炸', () => {
    const mode = new MergeMode(small, 1);
    mode.board.cells.set([4, 4, 1, 1, 1, 1, 1, 1, 1]);
    mode.tap(0);
    const turn = mode.tap(1)!;
    expect(turn.popped.length).toBeGreaterThanOrEqual(4);
    expect(mode.score).toBeGreaterThan(40);
  });

  it('异色不合成，改为选中新格子', () => {
    const mode = new MergeMode(small, 1);
    mode.board.cells.set([1, 2, 3, 4, 5, 1, 2, 3, 4]);
    mode.tap(0);
    expect(mode.tap(1)).toBeNull();
    expect(mode.selection!()).toEqual([1]);
    expect(mode.merges).toBe(0);
  });

  it('连续合成按连击倍率加分', () => {
    const mode = new MergeMode(small, 1);
    mode.board.cells.set([1, 1, 4, 2, 2, 5, 3, 3, 6]);
    mode.tap(0);
    const first = mode.tap(1)!;
    expect(first.combo).toBe(1);
    expect(first.gained).toBe(40);

    mode.tap(3);
    const second = mode.tap(4)!;
    expect(second.combo).toBe(2);
    expect(second.gained).toBe(66);
    expect(mode.score).toBe(106);
    expect(mode.bestCombo).toBe(2);
  });
});

describe('ShooterMode 泡泡射击', () => {
  const cfg: GameConfig = { ...DEFAULT_CONFIG, rows: 5, cols: 5, timeLimit: 30 };

  it('开局顶部四排没有可直接消除的群', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const mode = new ShooterMode({ ...cfg, rows: 9, cols: 9 }, seed);
      expect(findGroups(mode.board).filter((group) => group.length >= 3)).toEqual([]);
    }
  });

  it('只使用 4 种颜色', () => {
    const mode = new ShooterMode({ ...cfg, rows: 9, cols: 9 }, 2);
    for (const color of mode.board.cells) {
      if (color !== 0) expect(color).toBeLessThanOrEqual(4);
    }
  });

  it('状态栏颜色名与泡泡贴图索引一致', () => {
    expect(COLOR_NAMES).toEqual(['', '红', '黄', '绿', '蓝', '紫']);
    const mode = new ShooterMode(cfg, 1);
    mode.color = 2;
    expect(mode.status().text).toContain('下一发 黄');
    mode.color = 4;
    expect(mode.status().text).toContain('下一发 蓝');
  });

  it('棋盘填满时结束并显示棋盘满了', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(1);
    expect(mode.tap(0)).toBeNull();
    expect(mode.over).toBe(true);
    expect(mode.resultTitle).toBe('棋盘满了');
  });

  it('向目标点发射并吸附到顶部空位', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    mode.color = 2;
    const turn = mode.tap(2)!;
    expect(turn.shot).toEqual({ to: 2, color: 2 });
    expect(turn.popped).toEqual([]);
    expect(mode.board.cells[2]).toBe(2);
    expect(mode.shots).toBe(1);
  });

  it('瞄准落点与实际发射落点一致', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    mode.board.cells[0] = 1;
    mode.board.cells[1] = 1;
    const landing = mode.landingAt(2);
    expect(landing).toBeGreaterThanOrEqual(0);
    const turn = mode.tap(2)!;
    expect(turn.shot!.to).toBe(landing);
  });

  it('落点必须从发射点看得到，不会吸到墙后', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    // 第三排封死，目标格在墙后时应该吸附到墙下方可见的空格
    for (let c = 0; c < cfg.cols; c++) mode.board.cells[2 * cfg.cols + c] = 9;
    const landing = mode.landingAt(2 * cfg.cols + 2);
    expect(landing).toBeGreaterThanOrEqual(0);
    expect(Math.floor(landing / cfg.cols)).toBeGreaterThan(2);
  });

  it('接下来三发颜色队列与实际发射顺序一致', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    const queue = mode.nextColors(3);
    expect(queue).toHaveLength(3);
    expect(queue[0]).toBe(mode.color);

    const first = mode.tap(2)!;
    expect(first.shot!.color).toBe(queue[0]);
    expect(mode.nextColors(3).slice(0, 2)).toEqual(queue.slice(1, 3));
  });

  it('三个同色连成一线后消除', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    mode.board.cells[0] = 1;
    mode.board.cells[1] = 1;
    mode.color = 1;
    const turn = mode.tap(2)!;
    expect(turn.popped.sort()).toEqual([0, 1, 2]);
    expect(mode.score).toBe(30);
  });

  it('连续消除按连击倍率加分', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    mode.board.cells[0] = 1;
    mode.board.cells[1] = 1;
    mode.color = 1;
    const first = mode.tap(2)!;
    expect(first.combo).toBe(1);
    expect(first.gained).toBe(30);

    mode.board.cells[0] = 3;
    mode.board.cells[1] = 3;
    mode.color = 3;
    const second = mode.tap(2)!;
    expect(second.popped.sort()).toEqual([0, 1, 2]);
    expect(second.combo).toBe(2);
    expect(second.gained).toBe(33);
    expect(mode.score).toBe(63);
    expect(mode.bestCombo).toBe(2);
  });

  it('消除后不连顶部的泡泡悬挂掉落', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(0);
    mode.board.cells[0] = 1;
    mode.board.cells[1] = 1;
    mode.board.cells[2 * 5 + 3] = 2;
    mode.board.cells[2 * 5 + 4] = 2;
    mode.color = 1;
    const turn = mode.tap(2)!;
    expect(turn.dropped!.sort()).toEqual([13, 14]);
    expect(mode.score).toBe(50);
    expect(mode.board.cells[13]).toBe(0);
    expect(mode.board.cells[14]).toBe(0);
  });

  it('棋盘填满时无法发射', () => {
    const mode = new ShooterMode(cfg, 1);
    mode.board.cells.fill(1);
    expect(mode.tap(0)).toBeNull();
  });
});
