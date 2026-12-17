import { Color, Graphics, Node, UIOpacity, Vec3, tween } from 'cc';
import { ArtSet } from './Art';
import { createLabel, createNode, createSprite } from './ui';

/** 泡泡的五种主色，用于普通消除的碎片 */
const BUBBLE_COLORS = [
  new Color(255, 107, 107, 255),
  new Color(255, 206, 84, 255),
  new Color(106, 219, 133, 255),
  new Color(96, 181, 255, 255),
  new Color(190, 132, 255, 255),
];

/** 彩虹爆炸的七色 */
const RAINBOW = [
  new Color(255, 107, 107, 255),
  new Color(255, 169, 77, 255),
  new Color(255, 212, 59, 255),
  new Color(106, 219, 133, 255),
  new Color(77, 208, 225, 255),
  new Color(96, 181, 255, 255),
  new Color(190, 132, 255, 255),
];

/** 消除时的即时反馈：飘字、碎片粒子和彩虹爆炸 */
export class FxLayer {
  private boardNode: Node;
  private art: ArtSet;

  constructor(boardNode: Node, art: ArtSet) {
    this.boardNode = boardNode;
    this.art = art;
  }

  /** 在棋盘某个位置弹出文字并向上飘走。anchor 是棋盘内的局部坐标 */
  floatText(anchor: Vec3, text: string, fontSize: number, color: Color): void {
    const label = createLabel('float', this.boardNode, text, fontSize, color);
    const node = label.node;
    node.setSiblingIndex(this.boardNode.children.length - 1);
    node.setPosition(anchor.x, anchor.y, 0);
    const opacity = node.addComponent(UIOpacity);
    tween(node)
      .to(0.65, { position: new Vec3(anchor.x, anchor.y + 64, 0) }, { easing: 'quadOut' })
      .start();
    tween(opacity)
      .delay(0.25)
      .to(0.4, { opacity: 0 })
      .call(() => node.destroy())
      .start();
  }

  /** 普通消除 / 连锁消除的碎片爆裂，strong 时数量更多、飞得更远 */
  popBurst(anchor: Vec3, strong: boolean): void {
    this.burst(anchor, BUBBLE_COLORS, strong ? 20 : 10, strong ? 120 : 70);
  }

  /** 超级消除：彩虹碎片 + 彩色冲击环 + 中心亮点 */
  rainbowBurst(anchor: Vec3): void {
    this.burst(anchor, RAINBOW, 64, 260);
    this.core(anchor);
    RAINBOW.forEach((color, index) => this.ring(anchor, color, 30 + index * 12, index * 0.012));
  }

  /** 暴走：比超级消除更猛的全屏彩虹爆裂 */
  overdriveBurst(anchor: Vec3): void {
    this.burst(anchor, RAINBOW, 110, 420);
    this.core(anchor);
    RAINBOW.forEach((color, index) => this.ring(anchor, color, 50 + index * 26, index * 0.02));
  }

  /** 泡泡纸捏破后的凹坑：一个压扁的暗色椭圆，随后补位泡泡会弹起 */
  dent(anchor: Vec3): void {
    const node = createNode('fx-dent', this.boardNode, 70, 40);
    node.setPosition(anchor.x, anchor.y, 0);
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = new Color(34, 36, 82, 60);
    graphics.ellipse(0, -4, 26, 9);
    graphics.fill();
    graphics.strokeColor = new Color(255, 255, 255, 70);
    graphics.lineWidth = 2;
    graphics.ellipse(0, -4, 26, 9);
    graphics.stroke();

    const opacity = node.addComponent(UIOpacity);
    tween(node).to(0.28, { scale: new Vec3(1.16, 0.72, 1) }, { easing: 'quadOut' }).start();
    tween(opacity)
      .to(0.28, { opacity: 0 })
      .call(() => node.destroy())
      .start();
  }

  /** 连击涟漪：连击数越高，彩色冲击环越大 */
  comboRipple(anchor: Vec3, combo: number): void {
    const color = RAINBOW[combo % RAINBOW.length];
    this.ring(anchor, color, 20 + Math.min(combo, 24) * 2, 0);
  }

  /** 棋盘短促震动，配合暴走使用 */
  shake(power = 12): void {
    const node = this.boardNode;
    const base = node.position.clone();
    tween(node)
      .to(0.04, { position: new Vec3(base.x + power, base.y, 0) })
      .to(0.04, { position: new Vec3(base.x - power * 0.8, base.y + power * 0.4, 0) })
      .to(0.04, { position: new Vec3(base.x + power * 0.6, base.y - power * 0.4, 0) })
      .to(0.08, { position: base })
      .start();
  }

  private burst(anchor: Vec3, colors: Color[], count: number, power: number): void {
    if (!this.art.white) return;
    for (let i = 0; i < count; i++) {
      const size = 6 + Math.random() * 10;
      const sprite = createSprite('fx-particle', this.boardNode, this.art.white, size, size);
      const node = sprite.node;
      node.setPosition(anchor.x, anchor.y, 0);
      node.angle = Math.random() * 360;
      sprite.color = colors[i % colors.length];

      const opacity = node.addComponent(UIOpacity);
      const angle = Math.random() * Math.PI * 2;
      const distance = power * (0.35 + Math.random() * 0.85);
      const duration = 0.3 + Math.random() * 0.3;
      const target = new Vec3(
        anchor.x + Math.cos(angle) * distance,
        anchor.y + Math.sin(angle) * distance,
        0,
      );

      tween(node)
        .to(
          duration,
          {
            position: target,
            angle: node.angle + (Math.random() * 420 - 210),
            scale: new Vec3(0.2, 0.2, 1),
          },
          { easing: 'quadOut' },
        )
        .start();
      tween(opacity)
        .delay(duration * 0.3)
        .to(duration * 0.7, { opacity: 0 })
        .call(() => node.destroy())
        .start();
    }
  }

  /** 中心的白色亮点，快速放大并消失 */
  private core(anchor: Vec3): void {
    const node = createNode('fx-core', this.boardNode, 80, 80);
    node.setPosition(anchor.x, anchor.y, 0);
    const graphics = node.addComponent(Graphics);
    graphics.fillColor = new Color(255, 255, 255, 255);
    graphics.circle(0, 0, 26);
    graphics.fill();

    const opacity = node.addComponent(UIOpacity);
    tween(node)
      .to(0.28, { scale: new Vec3(2.4, 2.4, 1) }, { easing: 'quadOut' })
      .start();
    tween(opacity)
      .to(0.28, { opacity: 0 })
      .call(() => node.destroy())
      .start();
  }

  /** 一圈彩色冲击波 */
  private ring(anchor: Vec3, color: Color, radius: number, delay: number): void {
    const node = createNode('fx-ring', this.boardNode, 400, 400);
    node.setPosition(anchor.x, anchor.y, 0);
    const graphics = node.addComponent(Graphics);
    graphics.strokeColor = color;
    graphics.lineWidth = 8;
    graphics.circle(0, 0, radius);
    graphics.stroke();

    const opacity = node.addComponent(UIOpacity);
    tween(node)
      .delay(delay)
      .to(0.5, { scale: new Vec3(2.6, 2.6, 1) }, { easing: 'quadOut' })
      .start();
    tween(opacity)
      .delay(delay)
      .to(0.5, { opacity: 0 })
      .call(() => node.destroy())
      .start();
  }
}
