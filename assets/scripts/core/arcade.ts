import { Board, findGroup, findGroups, generateBoard } from './board';
import { COMBO_WINDOW, ComboTracker, comboScoreMultiplier } from './combo';
import { GameConfig, GameMode } from './config';
import type { Modifier } from './modifiers';
import { FallMove, applyGravity, removeCells } from './rules';
import { Rng } from './rng';

/** 特殊泡泡：星星爆 3×3、大泡爆十字、彩虹消同色；金色为限时三幕的额外加分泡泡 */
export type WrapSpecial = 'star' | 'big' | 'rainbow' | 'gold';

/** 一次捏破在一张纸上的结算信息 */
export interface WrapTurnInfo {
  combo: number;
  /** 本回合使用的连击得分倍率 */
  multiplier: number;
  special?: WrapSpecial;
  /** 本回合是否捏完一张 */
  sheetCleared: boolean;
  /** 当前张的进度；捏完时等于总格数 */
  sheetProgress: number;
  sheetTotal: number;
  /** 第几张：进行中为当前张序号，捏完时为刚完成的张号 */
  sheetIndex: number;
  /** 刚完成 / 进行中这张的用时（秒） */
  sheetTime: number;
  /** 本局已完成的张数 */
  sheets: number;
}

/** 一次操作产生的视觉与得分结果，由渲染层统一播放 */
export interface ArcadeTurn {
  popped: number[];
  fall: FallMove[];
  gained: number;
  /** 本回合累计连击数，供 HUD 显示 */
  combo?: number;
  /** 悬挂掉落（泡泡射击） */
  dropped?: number[];
  /** 发射的泡泡与落点（泡泡射击） */
  shot?: { to: number; color: number };
  /** 无限泡泡纸：连击、特殊泡泡和整张进度 */
  wrap?: WrapTurnInfo;
}

export interface ArcadeStatus {
  text: string;
  danger: boolean;
}

/** 泡泡纸一次捏破后，凹坑回弹补新泡泡的延迟（秒） */
export const WRAP_REFILL_DELAY = 0.35;

/** 无限泡泡纸默认冲刺时长（秒） */
export const WRAP_SPRINT = 60;

/** 特殊泡泡的额外得分；金色由限时模式单独结算，这里只保留类型完整 */
const SPECIAL_BONUS: Record<WrapSpecial, number> = {
  star: 30,
  big: 20,
  rainbow: 80,
  gold: 0,
};

/** 五种解压玩法共用的模式接口 */
export interface ArcadeMode {
  readonly id: GameMode;
  readonly board: Board;
  /** 点击即反馈，不等待消除动画（泡泡纸、手速类玩法） */
  readonly instant?: boolean;
  score: number;
  over: boolean;
  readonly resultTitle: string;
  /** 结算面板里的本局摘要 */
  resultHint(): string;
  status(): ArcadeStatus;
  update(dt: number): void;
  tap(index: number): ArcadeTurn | null;
  /** 需要描边高亮的格子（合成选中） */
  selection?(): number[];
  /** 泡泡纸当前场上的特殊泡泡 */
  specials?(): ReadonlyMap<number, WrapSpecial>;
  restart(seed?: number): void;
}

export const COLOR_NAMES = ['', '红', '黄', '绿', '蓝', '紫'];

function blankBoard(cfg: GameConfig): Board {
  const board = generateBoard(cfg.rows, cfg.cols, cfg.colors, cfg.minTap, new Rng(1));
  board.cells.fill(0);
  return board;
}

function refill(board: Board, cfg: GameConfig, rng: Rng, colors = cfg.colors): FallMove[] {
  return applyGravity(board, { ...cfg, colors }, rng, true).moves;
}

function neighbor(a: number, b: number, cols: number): boolean {
  const ar = Math.floor(a / cols);
  const ac = a % cols;
  const br = Math.floor(b / cols);
  const bc = b % cols;
  return Math.abs(ar - br) + Math.abs(ac - bc) === 1;
}

/** 无限泡泡纸：60 秒冲刺，按住拖动连续捏；捏满一张自动换新纸并继续累计 */
export class WrapMode implements ArcadeMode {
  readonly id: GameMode = 'wrap';
  readonly instant = true;
  readonly board: Board;
  readonly sheetTotal: number;
  /** 本局冲刺时长（秒），可被「时间延长」类词条改变 */
  readonly sprint: number;
  score = 0;
  over = false;
  count = 0;
  elapsed = 0;
  combo = 0;
  bestCombo = 0;
  sheetProgress = 0;
  /** 已完成的整张数量 */
  sheets = 0;
  /** 冲刺剩余时间（秒） */
  remaining: number;
  /** 每张完成时的用时（秒），按完成顺序记录 */
  readonly sheetTimes: number[] = [];
  /** 当前这张已用时（秒） */
  sheetElapsed = 0;
  private rng: Rng;
  private readonly comboCounter = new ComboTracker();
  /** 正在回弹的凹坑：索引 → 剩余秒数 */
  private readonly pending = new Map<number, number>();
  /** 场上的特殊泡泡 */
  private readonly specialMap = new Map<number, WrapSpecial>();
  /** 「彩虹工坊」词条：提高回弹出彩虹泡泡的概率 */
  private readonly rainbowChance: number;

  constructor(private readonly cfg: GameConfig, seed: number, mod: Modifier | null = null) {
    this.rng = new Rng(seed);
    this.board = generateBoard(cfg.rows, cfg.cols, cfg.colors, cfg.minTap, this.rng);
    this.sheetTotal = cfg.rows * cfg.cols;
    this.sprint = Math.max(15, cfg.wrapSprint || WRAP_SPRINT);
    this.remaining = this.sprint;
    this.rainbowChance = Math.max(0, Math.min(100, mod?.rainbowChance ?? 0));
  }

  get resultTitle(): string {
    return '冲刺结束';
  }

  resultHint(): string {
    if (this.sheetTimes.length === 0) {
      return `本局捏破 ${this.count} 个 · 最高连击 ${this.bestCombo}`;
    }
    const shown = this.sheetTimes.slice(0, 5).map((time) => time.toFixed(1));
    const suffix = this.sheetTimes.length > 5 ? ' …' : '';
    return `${this.sheets} 张 · 每张 ${shown.join(' / ')}${suffix}s`;
  }

  /** 最快一张的用时；还没完成过整张时为 0 */
  get fastestSheet(): number {
    let fastest = 0;
    for (const time of this.sheetTimes) {
      if (fastest === 0 || time < fastest) fastest = time;
    }
    return fastest;
  }

  status(): ArcadeStatus {
    return {
      text:
        `${Math.ceil(this.remaining)}s · 第 ${this.sheets + 1} 张 ` +
        `${this.sheetProgress}/${this.sheetTotal} · ${this.sheetElapsed.toFixed(1)}s`,
      danger: this.remaining <= 10,
    };
  }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    this.sheetElapsed += dt;
    this.remaining = Math.max(0, this.remaining - dt);
    if (this.remaining <= 0) {
      this.over = true;
      return;
    }
    if (this.pending.size === 0) return;
    // 不用 [...this.pending]：Cocos 的 ES5 构建会把它编译成 [].concat(map)，
    // 得到的是 Map 本身而不是 [索引, 剩余时间] 条目。
    const entries: [number, number][] = [];
    this.pending.forEach((remaining, index) => entries.push([index, remaining]));
    for (const [index, remaining] of entries) {
      const next = remaining - dt;
      if (next > 0) {
        this.pending.set(index, next);
        continue;
      }
      this.pending.delete(index);
      this.board.cells[index] = 1 + this.rng.int(this.cfg.colors);
      // 回弹时小概率变成特殊泡泡，让连续拖动有惊喜
      if (this.rng.int(100) < 7) this.specialMap.set(index, this.randomSpecial());
    }
  }

  tap(index: number): ArcadeTurn | null {
    if (this.over || this.board.cells[index] === 0 || this.pending.has(index)) return null;
    const special = this.specialMap.get(index);
    const area = this.areaFor(index, special);
    const popped = area.filter((i) => this.board.cells[i] !== 0 && !this.pending.has(i));
    if (popped.length === 0) return null;

    const combo = this.comboCounter.hit(this.elapsed);
    this.combo = combo;
    this.bestCombo = Math.max(this.bestCombo, combo);

    for (const at of popped) {
      this.board.cells[at] = 0;
      this.pending.set(at, WRAP_REFILL_DELAY);
      this.specialMap.delete(at);
      this.count++;
    }
    this.sheetProgress = Math.min(this.sheetTotal, this.sheetProgress + popped.length);
    const base = popped.length * this.cfg.scorePerBubble + (special ? SPECIAL_BONUS[special] : 0);
    const multiplier = comboScoreMultiplier(combo, this.cfg.comboBonusMax);
    const gained = Math.round(base * multiplier);
    this.score += gained;

    // 捏满一张不再结束本局：记录这张用时后立即换新纸，分数与冲刺计时继续累计
    const sheetCleared = this.sheetProgress >= this.sheetTotal;
    const infoSheetIndex = this.sheets + 1;
    const infoSheetTime = this.sheetElapsed;
    if (sheetCleared) {
      this.sheets++;
      this.sheetTimes.push(this.sheetElapsed);
      this.beginSheet();
    }

    return {
      popped,
      fall: [],
      gained,
      combo,
      wrap: {
        combo,
        multiplier,
        special,
        sheetCleared,
        sheetProgress: sheetCleared ? this.sheetTotal : this.sheetProgress,
        sheetTotal: this.sheetTotal,
        sheetIndex: infoSheetIndex,
        sheetTime: infoSheetTime,
        sheets: this.sheets,
      },
    };
  }

  specials(): ReadonlyMap<number, WrapSpecial> {
    return this.specialMap;
  }

  /** 测试和调试用：直接给某个格子放特殊泡泡 */
  setSpecial(index: number, special: WrapSpecial): void {
    if (this.board.cells[index] !== 0) this.specialMap.set(index, special);
  }

  restart(seed: number = Date.now() >>> 0): void {
    this.rng = new Rng(seed);
    this.board.cells.set(generateBoard(this.cfg.rows, this.cfg.cols, this.cfg.colors, this.cfg.minTap, this.rng).cells);
    this.score = 0;
    this.count = 0;
    this.elapsed = 0;
    this.combo = 0;
    this.bestCombo = 0;
    this.sheetProgress = 0;
    this.sheets = 0;
    this.sheetTimes.length = 0;
    this.sheetElapsed = 0;
    this.remaining = this.sprint;
    this.over = false;
    this.pending.clear();
    this.specialMap.clear();
    this.comboCounter.reset();
  }

  /** 换一张新纸：重新铺满泡泡并清掉上一张残留的凹坑与特殊泡泡 */
  private beginSheet(): void {
    for (let i = 0; i < this.board.cells.length; i++) {
      this.board.cells[i] = 1 + this.rng.int(this.cfg.colors);
    }
    this.pending.clear();
    this.specialMap.clear();
    this.sheetProgress = 0;
    this.sheetElapsed = 0;
  }

  /** 特殊泡泡影响范围；普通泡泡只影响自己 */
  private areaFor(index: number, special?: WrapSpecial): number[] {
    const { rows, cols } = this.cfg;
    const row = Math.floor(index / cols);
    const col = index % cols;
    if (special === 'star') {
      const cells: number[] = [];
      for (let r = Math.max(0, row - 1); r <= Math.min(rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(cols - 1, col + 1); c++) {
          cells.push(r * cols + c);
        }
      }
      return cells;
    }
    if (special === 'big') {
      const cells = [index];
      if (row > 0) cells.push(index - cols);
      if (row < rows - 1) cells.push(index + cols);
      if (col > 0) cells.push(index - 1);
      if (col < cols - 1) cells.push(index + 1);
      return cells;
    }
    if (special === 'rainbow') {
      const color = this.board.cells[index];
      const cells: number[] = [];
      for (let i = 0; i < this.board.cells.length; i++) {
        if (this.board.cells[i] === color) cells.push(i);
      }
      return cells;
    }
    return [index];
  }

  private randomSpecial(): WrapSpecial {
    if (this.rainbowChance > 0 && this.rng.int(100) < this.rainbowChance) return 'rainbow';
    const kinds: WrapSpecial[] = ['star', 'big', 'rainbow'];
    return kinds[this.rng.int(kinds.length)];
  }
}

const MAX_LEVEL = 5;

/** 合成升级：两个相邻同级泡泡合成更高一级，满级爆炸 */
export class MergeMode implements ArcadeMode {
  readonly id: GameMode = 'merge';
  readonly board: Board;
  score = 0;
  over = false;
  merges = 0;
  /** 本局合成到的最高等级 */
  maxLevel = 0;
  /** 本局合成出 5 级的次数 */
  level5Merges = 0;
  remaining: number;
  elapsed = 0;
  bestCombo = 0;
  private selectedIndex: number | null = null;
  private rng: Rng;
  private readonly comboCounter = new ComboTracker(COMBO_WINDOW);

  constructor(private readonly cfg: GameConfig, seed: number) {
    this.rng = new Rng(seed);
    this.board = generateBoard(cfg.rows, cfg.cols, cfg.colors, cfg.minTap, this.rng);
    for (let i = 0; i < this.board.cells.length; i++) {
      this.board.cells[i] = 1 + this.rng.int(3);
    }
    this.remaining = cfg.timeLimit || 90;
  }

  get resultTitle(): string {
    return '时间到';
  }

  resultHint(): string {
    return `本局合成 ${this.merges} 次 · 最高连击 ${this.bestCombo}`;
  }

  status(): ArcadeStatus {
    return {
      text: `${Math.max(0, Math.ceil(this.remaining))}s · 已合成 ${this.merges} 次`,
      danger: this.remaining <= 10,
    };
  }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    this.remaining -= dt;
    if (this.remaining <= 0) this.over = true;
  }

  tap(index: number): ArcadeTurn | null {
    if (this.over || this.board.cells[index] === 0) return null;
    if (this.selectedIndex === null) {
      this.selectedIndex = index;
      return null;
    }
    if (this.selectedIndex === index) {
      this.selectedIndex = null;
      return null;
    }
    const from = this.selectedIndex;
    const to = index;
    const level = this.board.cells[from];
    const canMerge =
      level === this.board.cells[to] &&
      level < MAX_LEVEL &&
      neighbor(from, to, this.cfg.cols);
    if (!canMerge) {
      this.selectedIndex = index;
      return null;
    }

    this.selectedIndex = null;
    this.board.cells[from] = 0;
    const next = level + 1;
    this.board.cells[to] = next;
    const popped = new Set<number>([from]);
    let gained = next * 20;

    // 合到满级：以目标格为中心炸掉 3×3
    if (next >= MAX_LEVEL) {
      const row = Math.floor(to / this.cfg.cols);
      const col = to % this.cfg.cols;
      for (let r = Math.max(0, row - 1); r <= Math.min(this.cfg.rows - 1, row + 1); r++) {
        for (let c = Math.max(0, col - 1); c <= Math.min(this.cfg.cols - 1, col + 1); c++) {
          const at = r * this.cfg.cols + c;
          if (this.board.cells[at] !== 0) {
            popped.add(at);
            gained += this.cfg.scorePerBubble;
          }
        }
      }
    }
    // Array.from 避免 ES5 构建把 Set 展开成 [].concat(set)
    const poppedCells = Array.from(popped);
    for (const at of poppedCells) this.board.cells[at] = 0;

    const fall = refill(this.board, this.cfg, this.rng, 3);
    const combo = this.comboCounter.hit(this.elapsed);
    this.bestCombo = Math.max(this.bestCombo, combo);
    const gainedScore = Math.round(gained * comboScoreMultiplier(combo, this.cfg.comboBonusMax));
    this.score += gainedScore;
    this.merges++;
    this.maxLevel = Math.max(this.maxLevel, next);
    if (next >= MAX_LEVEL) this.level5Merges++;
    return { popped: poppedCells, fall, gained: gainedScore, combo };
  }

  selection(): number[] {
    return this.selectedIndex === null ? [] : [this.selectedIndex];
  }

  restart(seed: number = Date.now() >>> 0): void {
    this.rng = new Rng(seed);
    const fresh = generateBoard(this.cfg.rows, this.cfg.cols, this.cfg.colors, this.cfg.minTap, this.rng);
    for (let i = 0; i < fresh.cells.length; i++) fresh.cells[i] = 1 + this.rng.int(3);
    this.board.cells.set(fresh.cells);
    this.selectedIndex = null;
    this.score = 0;
    this.merges = 0;
    this.maxLevel = 0;
    this.level5Merges = 0;
    this.elapsed = 0;
    this.bestCombo = 0;
    this.remaining = this.cfg.timeLimit || 90;
    this.over = false;
    this.comboCounter.reset();
  }
}

/** 泡泡射击固定使用的颜色数：颜色太多会让开局几乎凑不出三消 */
const SHOOTER_COLORS = 4;

/** 泡泡射击：向目标点发射，碰撞吸附，三消后悬挂泡泡掉落 */
export class ShooterMode implements ArcadeMode {
  readonly id: GameMode = 'shooter';
  readonly board: Board;
  score = 0;
  over = false;
  remaining: number;
  color: number;
  shots = 0;
  cleared = 0;
  elapsed = 0;
  bestCombo = 0;
  /** 棋盘填满或无落点时提前结束 */
  private full = false;
  private rng: Rng;
  /** 当前颜色之后的队列，菜单和 HUD 可以提前展示接下来几发 */
  private upcoming: number[] = [];
  private readonly comboCounter = new ComboTracker(COMBO_WINDOW);

  constructor(private readonly cfg: GameConfig, seed: number) {
    this.rng = new Rng(seed);
    this.board = blankBoard(cfg);
    this.remaining = cfg.timeLimit || 90;
    this.fillTop();
    this.color = 1 + this.rng.int(SHOOTER_COLORS);
    this.upcoming = Array.from({ length: 3 }, () => 1 + this.rng.int(SHOOTER_COLORS));
  }

  /** 接下来 count 发的颜色，第一个是当前这发 */
  nextColors(count = 3): number[] {
    return [this.color, ...this.upcoming].slice(0, Math.max(1, count));
  }

  /** 瞄准某个格子时实际会吸附到的落点；-1 表示没有可用落点 */
  landingAt(index: number): number {
    if (this.over) return -1;
    const cols = this.cfg.cols;
    return this.findLanding((index % cols) + 0.5, Math.floor(index / cols) + 0.5);
  }

  get resultTitle(): string {
    return this.full ? '棋盘满了' : '时间到';
  }

  resultHint(): string {
    return `发射 ${this.shots} 次 · 消除 ${this.cleared} 个 · 最高连击 ${this.bestCombo}`;
  }

  status(): ArcadeStatus {
    return {
      text: `${Math.max(0, Math.ceil(this.remaining))}s · 下一发 ${COLOR_NAMES[this.color] ?? ''}`,
      danger: this.remaining <= 10,
    };
  }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    this.remaining -= dt;
    if (this.remaining <= 0) this.over = true;
  }

  tap(index: number): ArcadeTurn | null {
    if (this.over) return null;
    const landing = this.landingAt(index);
    if (landing < 0) {
      this.full = true;
      this.over = true;
      return null;
    }

    const color = this.color;
    this.board.cells[landing] = color;
    const matched = findGroups(this.board)
      .filter((group) => group.length >= 3)
      .flat();
    if (matched.length > 0) removeCells(this.board, matched);
    const dropped = this.hanging();
    for (const at of dropped) this.board.cells[at] = 0;

    const cleared = matched.length + dropped.length;
    let combo = 0;
    if (cleared > 0) {
      combo = this.comboCounter.hit(this.elapsed);
      this.bestCombo = Math.max(this.bestCombo, combo);
    } else {
      // 空枪打断射击连击，避免只靠时间窗口续连
      this.comboCounter.reset();
    }
    const base = cleared * this.cfg.scorePerBubble;
    const gained = Math.round(base * comboScoreMultiplier(combo, this.cfg.comboBonusMax));
    this.score += gained;
    this.cleared += cleared;
    this.shots++;
    this.color = this.upcoming.shift() ?? 1 + this.rng.int(SHOOTER_COLORS);
    this.upcoming.push(1 + this.rng.int(SHOOTER_COLORS));

    if (this.isFull()) {
      this.full = true;
      this.over = true;
    }
    return {
      popped: matched,
      fall: [],
      gained,
      combo,
      dropped,
      shot: { to: landing, color },
    };
  }

  restart(seed: number = Date.now() >>> 0): void {
    this.rng = new Rng(seed);
    this.board.cells.fill(0);
    this.fillTop();
    this.color = 1 + this.rng.int(SHOOTER_COLORS);
    this.upcoming = Array.from({ length: 3 }, () => 1 + this.rng.int(SHOOTER_COLORS));
    this.score = 0;
    this.over = false;
    this.full = false;
    this.shots = 0;
    this.cleared = 0;
    this.elapsed = 0;
    this.bestCombo = 0;
    this.remaining = this.cfg.timeLimit || 90;
    this.comboCounter.reset();
  }

  /** 铺满顶部四排，并保证开局没有任何可以消除的群 */
  private fillTop(): void {
    const rows = Math.min(4, this.cfg.rows);
    const { cols } = this.cfg;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        for (let guard = 0; guard < 32; guard++) {
          this.board.cells[r * cols + c] = 1 + this.rng.int(SHOOTER_COLORS);
          if (findGroup(this.board, r, c).length < 3) break;
        }
      }
    }
  }

  private isFull(): boolean {
    for (const cell of this.board.cells) if (cell === 0) return false;
    return true;
  }

  /** 从底部中央向目标点发射，返回吸附到的空格；无落点时返回 -1 */
  private findLanding(tx: number, ty: number): number {
    const { rows, cols } = this.cfg;
    const cells = this.board.cells;
    const fromX = cols / 2;
    const fromY = rows + 0.8;
    let dx = tx - fromX;
    let dy = ty - fromY;
    const length = Math.hypot(dx, dy) || 1;
    dx /= length;
    dy /= length;

    let px = fromX;
    let py = fromY;
    for (let t = 0; t < rows * 3; t += 0.05) {
      px = fromX + dx * t;
      py = fromY + dy * t;
      if (py < -0.1) break;
      if (px < 0 || px >= cols) break;
      const r = Math.floor(py);
      const c = Math.floor(px);
      if (r >= 0 && r < rows && cells[r * cols + c] !== 0) break;
    }

    // 落点只能选有支撑且从发射点看得到的空格，避免泡泡穿过已有泡泡悬空吸附
    let best = -1;
    let bestDistance = Infinity;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (cells[r * cols + c] !== 0) continue;
        if (r !== 0 && !this.hasNeighbor(r, c)) continue;
        if (!this.canSee(c + 0.5, r + 0.5)) continue;
        const distance = (c + 0.5 - px) ** 2 + (r + 0.5 - py) ** 2;
        if (distance < bestDistance) {
          bestDistance = distance;
          best = r * cols + c;
        }
      }
    }
    return best;
  }

  /** 从发射点中心到目标中心做采样，确认中间没有已有泡泡挡住视线 */
  private canSee(tx: number, ty: number): boolean {
    const { rows, cols } = this.cfg;
    const cells = this.board.cells;
    const fromX = cols / 2;
    const fromY = rows + 0.8;
    const dx = tx - fromX;
    const dy = ty - fromY;
    const length = Math.hypot(dx, dy) || 1;
    const steps = Math.max(1, Math.ceil(length / 0.08));
    for (let i = 1; i < steps; i++) {
      const px = fromX + (dx * i) / steps;
      const py = fromY + (dy * i) / steps;
      if (px < 0 || px >= cols || py < 0) break;
      const r = Math.floor(py);
      const c = Math.floor(px);
      if (r >= 0 && r < rows && cells[r * cols + c] !== 0) return false;
    }
    return true;
  }

  private hasNeighbor(r: number, c: number): boolean {
    const { rows, cols } = this.cfg;
    const cells = this.board.cells;
    if (r > 0 && cells[(r - 1) * cols + c] !== 0) return true;
    if (r < rows - 1 && cells[(r + 1) * cols + c] !== 0) return true;
    if (c > 0 && cells[r * cols + c - 1] !== 0) return true;
    if (c < cols - 1 && cells[r * cols + c + 1] !== 0) return true;
    return false;
  }

  /** 找出没有连到顶部一排的泡泡，全部掉落 */
  private hanging(): number[] {
    const { rows, cols } = this.cfg;
    const cells = this.board.cells;
    const seen = new Uint8Array(rows * cols);
    const stack: number[] = [];
    for (let c = 0; c < cols; c++) {
      if (cells[c] !== 0) {
        seen[c] = 1;
        stack.push(c);
      }
    }
    while (stack.length > 0) {
      const at = stack.pop()!;
      const r = Math.floor(at / cols);
      const c = at % cols;
      const neighbors = [
        r > 0 ? at - cols : -1,
        r < rows - 1 ? at + cols : -1,
        c > 0 ? at - 1 : -1,
        c < cols - 1 ? at + 1 : -1,
      ];
      for (const next of neighbors) {
        if (next >= 0 && seen[next] === 0 && cells[next] !== 0) {
          seen[next] = 1;
          stack.push(next);
        }
      }
    }
    const dropped: number[] = [];
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] !== 0 && seen[i] === 0) dropped.push(i);
    }
    return dropped;
  }
}

export function createArcadeMode(
  mode: GameMode,
  cfg: GameConfig,
  seed: number,
  mod: Modifier | null = null,
): ArcadeMode | null {
  switch (mode) {
    case 'wrap':
      return new WrapMode(cfg, seed, mod);
    case 'merge':
      return new MergeMode(cfg, seed);
    case 'shooter':
      return new ShooterMode(cfg, seed);
    default:
      return null;
  }
}
