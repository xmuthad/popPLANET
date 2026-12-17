import { DEFAULT_CONFIG, QuestSpec, TIMED_QUESTS } from './config';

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
  /** 当前任务已经经历的步数，用于 big 任务超时降档 */
  age: number;
}

/**
 * 限时模式的即时任务链。
 * 每次只追踪一个目标，完成后立即切到下一个；同类累加任务的溢出进度可以结转。
 * big 任务连续多步未达标时会自动降档到更小的目标，避免长时间卡住。
 */
export class QuestTracker {
  private index = 0;
  private value = 0;
  private age = 0;
  private downgradedTo: QuestSpec | null = null;

  constructor(
    private readonly specs: readonly QuestSpec[] = TIMED_QUESTS,
    private readonly bigDowngradeSteps: number = DEFAULT_CONFIG.bigQuestDowngradeSteps,
  ) {}

  get current(): QuestProgress {
    return {
      spec: this.specs[this.index % this.specs.length],
      value: this.value,
      index: this.index,
      age: this.age,
    };
  }

  /** 最近一次因超时被替换掉的任务；没有发生降档时为 null */
  get lastDowngrade(): QuestSpec | null {
    return this.downgradedTo;
  }

  /** 计入一个回合，返回本次完成的任务（通常为一个，同类任务连续达成时可能多个） */
  record(stats: QuestTurnStats): QuestSpec[] {
    this.downgradedTo = null;
    this.age++;
    const completed: QuestSpec[] = [];
    const spec = this.specs[this.index % this.specs.length];

    // 大群任务要求单次点击的初始群达到目标，而不是累加多个小群
    if (spec.id === 'big') {
      if (stats.initialGroup >= spec.target) {
        completed.push(spec);
        this.advance(0);
      } else {
        this.maybeDowngrade(spec);
      }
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
    this.maybeDowngrade(this.specs[this.index % this.specs.length]);
    return completed;
  }

  reset(): void {
    this.index = 0;
    this.value = 0;
    this.age = 0;
    this.downgradedTo = null;
  }

  private advance(value: number): void {
    this.index++;
    this.value = value;
    this.age = 0;
  }

  /** big 任务连续多步没点出达标群：优先降档到更小的 big 目标，否则换下一个任务 */
  private maybeDowngrade(current: QuestSpec): void {
    if (current.id !== 'big' || this.age < this.bigDowngradeSteps) return;
    this.downgradedTo = current;
    let lower: QuestSpec | null = null;
    for (const spec of this.specs) {
      if (spec.id !== 'big' || spec.target >= current.target) continue;
      if (!lower || spec.target > lower.target) lower = spec;
    }
    if (lower) {
      this.index = this.specs.indexOf(lower);
      this.value = 0;
      this.age = 0;
    } else {
      this.advance(0);
    }
  }
}

export interface TimeBonusOutcome {
  /** 本次实际增加的秒数 */
  seconds: number;
  /** 本局累计已加时的秒数 */
  granted: number;
}

/**
 * 任务加时规则：只有剩余时间低于门槛时才加时，且单局总加时有上限。
 * 返回实际增加的秒数和新的累计值，供渲染层与模拟脚本共用。
 */
export function grantQuestTimeBonus(
  remaining: number,
  bonus: number,
  granted: number,
  threshold: number = DEFAULT_CONFIG.questBonusThreshold,
  cap: number = DEFAULT_CONFIG.questBonusCap,
): TimeBonusOutcome {
  if (remaining >= threshold) return { seconds: 0, granted };
  const seconds = Math.max(0, Math.min(bonus, cap - granted));
  return { seconds, granted: granted + seconds };
}
