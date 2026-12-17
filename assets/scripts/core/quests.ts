import { QuestSpec, TIMED_QUESTS } from './config';

/** 一回合里和任务有关的统计，由 PopEngine 在结算时给出 */
export interface QuestTurnStats {
  /** 本回合消除的泡泡总数（含连锁和暴走） */
  popped: number;
  /** 本回合新产生的连锁次数，不含玩家点击的第一次 */
  chains: number;
  /** 玩家本次点击的初始群大小 */
  initialGroup: number;
}

export interface QuestProgress {
  spec: QuestSpec;
  /** 当前任务进度 */
  value: number;
  /** 当前是第几个任务（从 0 开始，循环递增） */
  index: number;
}

/**
 * 限时模式的即时任务链。
 * 每次只追踪一个目标，完成后立即切到下一个；同类累加任务的溢出进度可以结转。
 */
export class QuestTracker {
  private index = 0;
  private value = 0;

  constructor(private readonly specs: readonly QuestSpec[] = TIMED_QUESTS) {}

  get current(): QuestProgress {
    return { spec: this.specs[this.index % this.specs.length], value: this.value, index: this.index };
  }

  /** 计入一个回合，返回本次完成的任务（通常为一个，同类任务连续达成时可能多个） */
  record(stats: QuestTurnStats): QuestSpec[] {
    const completed: QuestSpec[] = [];
    const spec = this.specs[this.index % this.specs.length];

    // 大群任务要求单次点击的初始群达到目标，而不是累加多个小群
    if (spec.id === 'big') {
      if (stats.initialGroup < spec.target) return completed;
      completed.push(spec);
      this.advance(0);
      return completed;
    }

    const gain = spec.id === 'pop' ? stats.popped : stats.chains;
    this.value += gain;

    // 只有连续的同类任务才结转溢出，避免把消除数量误算到连锁任务上
    for (let guard = 0; guard < this.specs.length; guard++) {
      const current = this.specs[this.index % this.specs.length];
      if (this.value < current.target) break;
      completed.push(current);
      const overflow = this.value - current.target;
      const next = this.specs[(this.index + 1) % this.specs.length];
      this.advance(next.id === current.id ? overflow : 0);
    }
    return completed;
  }

  reset(): void {
    this.index = 0;
    this.value = 0;
  }

  private advance(value: number): void {
    this.index++;
    this.value = value;
  }
}
