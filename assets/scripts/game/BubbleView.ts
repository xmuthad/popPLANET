import { Color, Label, Node, Sprite, Tween, UIOpacity, Vec2, Vec3, tween } from 'cc';
import type { WrapSpecial } from '../core/arcade';
import { ArtSet } from './Art';
import { createLabel, createSprite } from './ui';

/** 棋盘上的一个泡泡：外观和单个泡泡的动画 */
export class BubbleView {
  readonly node: Node;
  private sprite: Sprite;
  private art: ArtSet;
  /** 高亮/选中时的基准缩放，按下和回弹都以它为基准 */
  private baseScale = 1;
  private pressed = false;
  private readonly size: number;
  private color = -1;
  private specialLabel: Label | null = null;
  private specialKind: WrapSpecial | null = null;

  constructor(parent: Node, size: number, art: ArtSet) {
    this.art = art;
    this.size = size;
    this.sprite = createSprite('bubble', parent, null, size, size);
    this.node = this.sprite.node;
  }

  setColor(color: number): void {
    if (color === this.color) return;
    this.color = color;
    const frames = this.art.bubbles;
    let frame = frames[color] ?? null;
    let tint = new Color(255, 255, 255, 255);
    if (!frame) {
      // 第 6 色暂时没有专属贴图：复用蓝色泡泡染成深靛色，和已有颜色保持区分
      frame = frames[Math.max(1, frames.length - 2)] ?? null;
      tint = new Color(200, 80, 255, 255);
    }
    this.sprite.spriteFrame = frame;
    this.sprite.color = tint;
  }

  /** 特殊泡泡标记：星星 / 十字 / 彩虹 */
  setSpecial(kind: WrapSpecial | null): void {
    if (kind === this.specialKind) return;
    this.specialKind = kind;
    if (!kind) {
      if (this.specialLabel) this.specialLabel.node.active = false;
      return;
    }
    if (!this.specialLabel) {
      const label = createLabel('special', this.node, '', Math.round(this.size * 0.42), new Color(255, 255, 255, 255));
      label.node.setPosition(0, 0);
      label.isBold = true;
      label.enableShadow = true;
      label.shadowColor = new Color(30, 28, 70, 170);
      label.shadowOffset = new Vec2(0, -2);
      label.shadowBlur = 0;
      this.specialLabel = label;
    }
    const label = this.specialLabel;
    label.node.active = true;
    label.string = kind === 'star' ? '★' : kind === 'big' ? '＋' : kind === 'gold' ? '金' : '彩';
    label.color =
      kind === 'rainbow'
        ? new Color(120, 220, 255, 255)
        : kind === 'gold'
          ? new Color(255, 236, 140, 255)
          : new Color(255, 214, 90, 255);
  }

  setPosition(x: number, y: number): void {
    this.node.setPosition(x, y);
  }

  /** 连线或合成选中时放大一点 */
  setHighlight(on: boolean): void {
    this.baseScale = on ? 1.14 : 1;
    Tween.stopAllByTarget(this.node);
    tween(this.node).to(0.08, { scale: new Vec3(this.baseScale, this.baseScale, 1) }).start();
  }

  /** 手指按下时先压扁，抬起或消除后再回弹 */
  press(): void {
    if (this.pressed) return;
    this.pressed = true;
    Tween.stopAllByTarget(this.node);
    tween(this.node)
      .to(0.07, { scale: new Vec3(this.baseScale * 0.9, this.baseScale * 0.86, 1) }, { easing: 'quadOut' })
      .start();
  }

  /** 抬起手指，恢复基准大小；随后如果触发消除，pop 会接管动画 */
  release(): void {
    if (!this.pressed) return;
    this.pressed = false;
    Tween.stopAllByTarget(this.node);
    tween(this.node)
      .to(0.08, { scale: new Vec3(this.baseScale, this.baseScale, 1) }, { easing: 'quadOut' })
      .start();
  }

  destroy(): void {
    Tween.stopAllByTarget(this.node);
    this.node.destroy();
  }

  /** 开局入场：从小弹到大 */
  popIn(delay: number): void {
    this.pressed = false;
    this.baseScale = 1;
    Tween.stopAllByTarget(this.node);
    this.node.setScale(0, 0, 1);
    this.run(tween(this.node).delay(delay).to(0.28, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }));
  }

  /** 消除：先挤压再缩没 */
  pop(): Promise<void> {
    this.pressed = false;
    Tween.stopAllByTarget(this.node);
    return new Promise((resolve) => {
      this.run(
        tween(this.node)
          .to(0.05, { scale: new Vec3(1.18, 0.82, 1) })
          .to(0.1, { scale: new Vec3(0, 0, 1) }, { easing: 'quadIn' })
          .call(() => resolve()),
      );
    });
  }

  /** 下落：加速落下。落地后的挤压由 land 完成 */
  fallTo(x: number, y: number, duration: number): Promise<void> {
    return new Promise((resolve) => {
      this.run(tween(this.node).to(duration, { position: new Vec3(x, y, 0) }, { easing: 'quadIn' }).call(() => resolve()));
    });
  }

  /** 落地：横向变宽纵向变扁，再弹回 */
  land(): Promise<void> {
    return new Promise((resolve) => {
      this.run(
        tween(this.node)
          .to(0.06, { scale: new Vec3(1.16, 0.84, 1) }, { easing: 'quadOut' })
          .to(0.22, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' })
          .call(() => resolve()),
      );
    });
  }

  /** 悬挂泡泡掉落：向下加速并淡出 */
  dropAway(): Promise<void> {
    return new Promise((resolve) => {
      const opacity = this.node.getComponent(UIOpacity) ?? this.node.addComponent(UIOpacity);
      tween(this.node)
        .by(0.5, { position: new Vec3(0, -900, 0) }, { easing: 'quadIn' })
        .start();
      tween(opacity)
        .delay(0.18)
        .to(0.32, { opacity: 0 })
        .call(() => resolve())
        .start();
    });
  }

  /** 点了不够大的群：轻轻晃一下，提示这里不能消 */
  refuse(): void {
    this.pressed = false;
    Tween.stopAllByTarget(this.node);
    this.run(
      tween(this.node)
        .to(0.07, { scale: new Vec3(this.baseScale * 0.86, this.baseScale * 1.12, 1) })
        .to(0.14, { scale: new Vec3(this.baseScale, this.baseScale, 1) }, { easing: 'backOut' }),
    );
  }

  private run(t: Tween<Node>): void {
    t.start();
  }
}
