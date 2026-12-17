import { EventMouse, EventTouch, Node, UITransform, Vec3 } from 'cc';
import type { WrapSpecial } from '../core/arcade';
import { Board } from '../core/board';
import { FallMove } from '../core/rules';
import { ArtSet } from './Art';
import { BubbleView } from './BubbleView';
import { createNode } from './ui';

/** 开局入场时每个泡泡的错峰延迟 */
const INTRO_STAGGER = 0.012;
/** 单个泡泡入场动画的时长 */
const POP_IN_DURATION = 0.28;
/** 入场结束后的额外缓冲，避免最后一帧仍可点击 */
const INTRO_BUFFER = 0.05;

/** 9×9 棋盘：泡泡的摆放、点击坐标换算、消除和下落动画 */
export class BoardView {
  readonly node: Node;
  readonly rows: number;
  readonly cols: number;
  readonly side: number;
  readonly cellSize: number;
  onCellTap: (index: number) => void = () => {};
  /** 按住拖动时经过新格子触发；只在 dragMode 下启用 */
  onCellDrag: (index: number) => void = () => {};

  private bubbles: (BubbleView | null)[] = [];
  private art: ArtSet;
  private touchStart = -1;
  private pressed = -1;
  private dragMode = false;
  private lastDrag = -1;
  private highlighted: number[] = [];

  constructor(parent: Node, side: number, rows: number, cols: number, art: ArtSet) {
    this.rows = rows;
    this.cols = cols;
    this.side = side;
    this.cellSize = side / Math.max(rows, cols);
    this.art = art;
    this.node = createNode('board', parent, side, side);
    this.bubbles = new Array(rows * cols).fill(null);
    this.node.on(Node.EventType.TOUCH_START, this.handleTouchStart, this);
    this.node.on(Node.EventType.TOUCH_MOVE, this.handleTouchMove, this);
    this.node.on(Node.EventType.TOUCH_END, this.handleTouchEnd, this);
    this.node.on(Node.EventType.TOUCH_CANCEL, this.handleTouchCancel, this);
    // 开发者工具/桌面端用鼠标点击
    this.node.on(Node.EventType.MOUSE_DOWN, this.handleMouseDown, this);
    this.node.on(Node.EventType.MOUSE_MOVE, this.handleMouseMove, this);
    this.node.on(Node.EventType.MOUSE_UP, this.handleMouseUp, this);
  }

  /** 让显示与逻辑棋盘一致，新出现的泡泡做入场动画；quick 用于凹坑回弹 */
  sync(board: Board, animate: boolean, quick = false): void {
    for (let i = 0; i < this.bubbles.length; i++) {
      const color = board.cells[i];
      if (color === 0) {
        this.remove(i);
        continue;
      }
      if (!this.bubbles[i]) {
        const view = new BubbleView(this.node, this.bubbleSize(), this.art);
        const { x, y } = this.positionOf(i);
        view.setPosition(x, y);
        this.bubbles[i] = view;
        if (animate) view.popIn(quick ? 0 : this.appearDelay(i));
      }
      this.bubbles[i]!.setColor(color);
    }
  }

  /** 切换为“按住拖动连续触发”的输入模式（无限泡泡纸） */
  setDragMode(enabled: boolean): void {
    this.dragMode = enabled;
    this.lastDrag = -1;
    this.touchStart = -1;
    this.setPressed(-1);
  }

  /** 同步特殊泡泡标记；不在 map 里的格子会清掉标记 */
  setSpecials(specials: ReadonlyMap<number, WrapSpecial>): void {
    for (let i = 0; i < this.bubbles.length; i++) {
      this.bubbles[i]?.setSpecial(specials.get(i) ?? null);
    }
  }

  /** 开局入场动画全部结束所需的时间，供入口锁定输入 */
  get introDuration(): number {
    const maxDelay = (this.rows - 1 + this.cols - 1) * INTRO_STAGGER;
    return maxDelay + POP_IN_DURATION + INTRO_BUFFER;
  }

  /** 清空棋盘上所有泡泡的显示 */
  clear(): void {
    this.setPressed(-1);
    for (let i = 0; i < this.bubbles.length; i++) this.remove(i);
  }

  refuse(index: number): void {
    this.bubbles[index]?.refuse();
  }

  /** 一组泡泡同时消除 */
  playPop(cells: number[]): Promise<void> {
    this.setPressed(-1);
    const popping = cells.map((i) => this.bubbles[i]);
    for (const i of cells) this.bubbles[i] = null;
    return Promise.all(popping.map((view) => this.popOne(view))).then(() => undefined);
  }

  /** 不播放动画，立即销毁一组泡泡；供需要即时反馈的连点玩法使用 */
  instantPop(cells: number[]): void {
    this.setPressed(-1);
    for (const index of cells) this.remove(index);
  }

  /** 所有泡泡一起下落，全部落地后再结束。from 为 -1 的泡泡是顶部新补充的 */
  playFall(moves: FallMove[]): Promise<void> {
    const views = moves.map((move) => {
      const view = move.from >= 0 ? this.bubbles[move.from] : this.spawn(move);
      if (move.from >= 0) this.bubbles[move.from] = null;
      this.bubbles[move.to] = view;
      return { view, move };
    });
    return Promise.all(views.map(({ view, move }) => this.fallOne(view, move))).then(() => undefined);
  }

  /** 泡泡射击：新泡泡从棋盘底部中央飞向落点 */
  shoot(color: number, to: number): Promise<void> {
    this.remove(to);
    const view = new BubbleView(this.node, this.bubbleSize(), this.art);
    view.setColor(color);
    const half = this.side / 2;
    const startX = 0;
    const startY = -half - this.cellSize * 1.2;
    view.setPosition(startX, startY);
    this.bubbles[to] = view;
    const { x, y } = this.positionOf(to);
    const distance = Math.hypot(x - startX, y - startY) / this.cellSize;
    const duration = Math.min(0.12 + 0.02 * distance, 0.3);
    return view.fallTo(x, y, duration).then(() => view.land());
  }

  /** 悬挂泡泡失去连接后掉落出屏幕 */
  drop(cells: number[]): Promise<void> {
    const views: BubbleView[] = [];
    for (const index of cells) {
      const view = this.bubbles[index];
      if (!view) continue;
      this.bubbles[index] = null;
      views.push(view);
    }
    return Promise.all(views.map((view) => view.dropAway())).then(() => {
      for (const view of views) view.destroy();
    });
  }

  /** 泡泡中心在棋盘内的局部坐标，供飘字等特效定位 */
  localPositionOf(index: number): Vec3 {
    return new Vec3(this.positionOf(index).x, this.positionOf(index).y, 0);
  }

  /** 高亮一组格子，用于连线路径和合成选中 */
  highlight(cells: number[]): void {
    for (const index of this.highlighted) this.bubbles[index]?.setHighlight(false);
    this.highlighted = cells.filter((index) => this.bubbles[index] !== null);
    for (const index of this.highlighted) this.bubbles[index]?.setHighlight(true);
  }

  private handleTouchStart(event: EventTouch): void {
    const index = this.indexAt(event);
    if (index < 0) return;
    this.touchStart = index;
    this.setPressed(index);
    if (this.dragMode) this.emitDrag(index);
  }

  private handleTouchMove(event: EventTouch): void {
    if (this.touchStart < 0) return;
    const index = this.indexAt(event);
    this.setPressed(index);
    if (this.dragMode) this.emitDrag(index);
  }

  private handleTouchEnd(): void {
    this.setPressed(-1);
    this.lastDrag = -1;
    if (this.touchStart < 0) return;
    const start = this.touchStart;
    this.touchStart = -1;
    // 拖动模式已经在按下/移动时捏破，抬手不再重复触发
    if (!this.dragMode) this.onCellTap(start);
  }

  private handleTouchCancel(): void {
    this.setPressed(-1);
    this.touchStart = -1;
    this.lastDrag = -1;
  }

  private handleMouseDown(event: EventMouse): void {
    if (this.touchStart >= 0) return;
    const index = this.indexAt(event);
    if (index < 0) return;
    this.touchStart = index;
    this.setPressed(index);
    if (this.dragMode) this.emitDrag(index);
  }

  private handleMouseMove(event: EventMouse): void {
    if (this.touchStart < 0) return;
    const index = this.indexAt(event);
    this.setPressed(index);
    if (this.dragMode) this.emitDrag(index);
  }

  private handleMouseUp(): void {
    this.setPressed(-1);
    this.lastDrag = -1;
    if (this.touchStart < 0) return;
    const start = this.touchStart;
    this.touchStart = -1;
    if (!this.dragMode) this.onCellTap(start);
  }

  /** 同步“手指按下”的视觉状态；-1 表示松开 */
  private setPressed(index: number): void {
    if (index === this.pressed) return;
    if (this.pressed >= 0) this.bubbles[this.pressed]?.release();
    this.pressed = index;
    if (index >= 0) this.bubbles[index]?.press();
  }

  /** 拖动经过新格子时只触发一次；离开棋盘后重置，方便再次进入 */
  private emitDrag(index: number): void {
    if (index === this.lastDrag) return;
    this.lastDrag = index;
    if (index >= 0) this.onCellDrag(index);
  }

  private indexAt(event: EventTouch | EventMouse): number {
    const p = event.getUILocation();
    const local = this.node.getComponent(UITransform)!.convertToNodeSpaceAR(new Vec3(p.x, p.y, 0));
    const half = this.side / 2;
    const col = Math.floor((local.x + half) / this.cellSize);
    const row = Math.floor((half - local.y) / this.cellSize);
    if (row < 0 || row >= this.rows || col < 0 || col >= this.cols) return -1;
    return row * this.cols + col;
  }

  private positionOf(index: number): { x: number; y: number } {
    const row = Math.floor(index / this.cols);
    const col = index % this.cols;
    const half = this.side / 2;
    return {
      x: -half + (col + 0.5) * this.cellSize,
      y: half - (row + 0.5) * this.cellSize,
    };
  }

  private bubbleSize(): number {
    return this.cellSize * 0.92;
  }

  private appearDelay(index: number): number {
    const row = Math.floor(index / this.cols);
    const col = index % this.cols;
    return (row + col) * INTRO_STAGGER;
  }

  private remove(index: number): void {
    if (!this.bubbles[index]) return;
    if (this.pressed === index) this.pressed = -1;
    this.bubbles[index]!.destroy();
    this.bubbles[index] = null;
  }

  private spawn(move: FallMove): BubbleView {
    const view = new BubbleView(this.node, this.bubbleSize(), this.art);
    view.setColor(move.color);
    const { x } = this.positionOf(move.to);
    // 整列下移一格：目标行越靠下，说明它原来在棋盘上方摞得越高
    const row = Math.floor(move.to / this.cols);
    view.setPosition(x, this.side / 2 + (this.rows - row - 0.5) * this.cellSize);
    return view;
  }

  private popOne(view: BubbleView | null): Promise<void> {
    if (!view) return Promise.resolve();
    return view.pop().then(() => view.destroy());
  }

  private fallOne(view: BubbleView | null, move: FallMove): Promise<void> {
    if (!view) return Promise.resolve();
    const { x, y } = this.positionOf(move.to);
    // 按实际要落下的高度算，顶部补充的泡泡也适用
    const distance = Math.abs(view.node.position.y - y) / this.cellSize;
    const duration = Math.min(0.1 + 0.06 * distance, 0.32);
    return view.fallTo(x, y, duration).then(() => view.land());
  }
}
