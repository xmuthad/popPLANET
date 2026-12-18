import { Button, Color, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform, Vec2, Widget } from 'cc';

/** 文字和按钮的主色 */
export const INK = new Color(43, 45, 91, 255);
export const INK_SOFT = new Color(43, 45, 91, 150);
export const CARD = new Color(255, 255, 255, 255);
export const ACCENT = new Color(255, 122, 138, 255);

/** 把 #rrggbb 转成 Color，用于运行时切换配色主题 */
export function hexColor(hex: string): Color {
  const value = hex.replace('#', '');
  const r = Number.parseInt(value.slice(0, 2), 16) || 0;
  const g = Number.parseInt(value.slice(2, 4), 16) || 0;
  const b = Number.parseInt(value.slice(4, 6), 16) || 0;
  return new Color(r, g, b, 255);
}

export function createNode(name: string, parent?: Node, width = 0, height = 0): Node {
  const node = new Node(name);
  node.layer = Layers.Enum.UI_2D;
  node.addComponent(UITransform).setContentSize(width, height);
  if (parent) node.setParent(parent);
  return node;
}

/** 贴满父节点的节点 */
export function createStretched(name: string, parent: Node): Node {
  const node = createNode(name, parent);
  const widget = node.addComponent(Widget);
  widget.isAlignLeft = widget.isAlignRight = widget.isAlignTop = widget.isAlignBottom = true;
  widget.left = widget.right = widget.top = widget.bottom = 0;
  return node;
}

export function createSprite(
  name: string,
  parent: Node,
  spriteFrame: SpriteFrame | null,
  width: number,
  height: number,
): Sprite {
  const node = createNode(name, parent, width, height);
  const sprite = node.addComponent(Sprite);
  sprite.type = Sprite.Type.SIMPLE;
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  sprite.trim = false;
  sprite.spriteFrame = spriteFrame;
  return sprite;
}

/** 九宫格玻璃面板，宽度和高度可以随 Widget 拉伸 */
export function createGlassPanel(
  name: string,
  parent: Node,
  width: number,
  height: number,
  frame: SpriteFrame | null,
): Sprite {
  const sprite = createSprite(name, parent, frame, width, height);
  sprite.type = Sprite.Type.SLICED;
  sprite.sizeMode = Sprite.SizeMode.CUSTOM;
  return sprite;
}

/** 给文字加一层柔和阴影，避免贴在玻璃上看不清 */
export function addTextShadow(
  label: Label,
  color: Color = new Color(30, 32, 70, 45),
  offset: Vec2 = new Vec2(0, -3),
  blur = 2,
): void {
  label.enableShadow = true;
  label.shadowColor = color;
  label.shadowOffset = offset;
  label.shadowBlur = blur;
}

export function createLabel(
  name: string,
  parent: Node,
  text: string,
  fontSize: number,
  color: Color = INK,
): Label {
  const node = createNode(name, parent);
  const label = node.addComponent(Label);
  label.string = text;
  label.fontSize = fontSize;
  label.lineHeight = Math.round(fontSize * 1.3);
  label.isBold = true;
  label.color = color;
  label.horizontalAlign = Label.HorizontalAlign.CENTER;
  label.verticalAlign = Label.VerticalAlign.CENTER;
  label.overflow = Label.Overflow.NONE;
  return label;
}

export function createRoundRect(
  name: string,
  parent: Node,
  width: number,
  height: number,
  radius: number,
  color: Color,
): Node {
  const node = createNode(name, parent, width, height);
  const graphics = node.addComponent(Graphics);
  graphics.fillColor = color;
  graphics.roundRect(-width / 2, -height / 2, width, height, radius);
  graphics.fill();
  return node;
}

/** 圆角按钮：按下时整体缩小一点 */
export function createButton(
  name: string,
  parent: Node,
  width: number,
  height: number,
  text: string,
  fontSize: number,
  fill: Color = ACCENT,
  textColor: Color = CARD,
  frame: SpriteFrame | null = null,
): Node {
  const node = frame
    ? createGlassPanel(name, parent, width, height, frame).node
    : createRoundRect(name, parent, width, height, height / 2, fill);
  const label = createLabel('label', node, text, fontSize, textColor);
  label.node.setPosition(0, 0);
  label.enableShadow = true;
  label.shadowColor = new Color(0, 0, 0, 30);
  label.shadowOffset = new Vec2(0, -2);
  label.shadowBlur = 0;

  const button = node.addComponent(Button);
  button.transition = Button.Transition.SCALE;
  button.zoomScale = 0.92;
  button.duration = 0.08;
  return node;
}
