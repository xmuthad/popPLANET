/** 其他解压模式的连击窗口（秒） */
export const COMBO_WINDOW = 0.6;

/** 限时模式从回合动画结束后开始计算的连击窗口，给玩家观察和点击的时间 */
export const TIMED_COMBO_WINDOW = 2.2;

/** 连击音高共 4 档：0 为原始 pop，1-3 为升调变体 */
export const COMBO_PITCH_LEVELS = 4;

/** 连击数对应的音高档位，超过上限后保持最高档 */
export function comboPitchLevel(combo: number): number {
  const count = Math.floor(combo);
  if (count <= 1) return 0;
  return Math.min(COMBO_PITCH_LEVELS - 1, count - 1);
}

/**
 * 连击带来的得分倍率：2 连 1.1 倍，每多一连 +0.1，最高 2 倍。
 * 入参是 ComboTracker 在本回合开始前累计的连击数。
 */
export function comboScoreMultiplier(combo: number, max = 2): number {
  if (!Number.isFinite(combo) || combo <= 1) return 1;
  return Math.min(max, 1 + (Math.floor(combo) - 1) * 0.1);
}

/** 连击计数器：只依赖传入的时间戳，便于脱离 Cocos 单测 */
export class ComboTracker {
  private lastAt = Number.NEGATIVE_INFINITY;
  private count = 0;
  private previousAt = Number.NEGATIVE_INFINITY;
  private previousCount = 0;

  constructor(private readonly window: number = COMBO_WINDOW) {}

  get current(): number {
    return this.count;
  }

  /** 记录一次有效消除，返回当前连击数（从 1 开始） */
  hit(now: number): number {
    this.previousAt = this.lastAt;
    this.previousCount = this.count;
    const gap = now - this.lastAt;
    this.count = gap >= 0 && gap <= this.window ? this.count + 1 : 1;
    this.lastAt = now;
    return this.count;
  }

  /** 撤销最近一次计数并恢复原来的连击窗口；用于点击无效时 */
  undoHit(): void {
    this.lastAt = this.previousAt;
    this.count = this.previousCount;
  }

  /** 只刷新窗口起点，不增加连击数；用于在回合动画结束后重新开始计时 */
  refresh(now: number): void {
    if (this.count > 0) this.lastAt = now;
  }

  /** 当前连击是否已经超出窗口，用于界面上的连击数字淡出判断 */
  expired(now: number): boolean {
    return this.count > 0 && now - this.lastAt > this.window;
  }

  reset(): void {
    this.count = 0;
    this.lastAt = Number.NEGATIVE_INFINITY;
    this.previousCount = 0;
    this.previousAt = Number.NEGATIVE_INFINITY;
  }
}
