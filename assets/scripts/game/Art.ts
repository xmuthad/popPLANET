import { ImageAsset, SpriteFrame, Texture2D, resources } from 'cc';

/** 运行时用到的全部贴图。颜色 1..N 对应 bubbles[1..N] */
export interface ArtSet {
  bubbles: (SpriteFrame | null)[];
  background: SpriteFrame | null;
  white: SpriteFrame | null;
  /** 白色玻璃面板，运行时设成九宫格 */
  panel: SpriteFrame | null;
  /** 强调色玻璃面板，运行时设成九宫格 */
  panelAccent: SpriteFrame | null;
}

const BUBBLE_COUNT = 5;

function toSpriteFrame(image: ImageAsset): SpriteFrame {
  const texture = new Texture2D();
  texture.image = image;
  const frame = new SpriteFrame();
  frame.texture = texture;
  return frame;
}

function loadFrame(path: string): Promise<SpriteFrame | null> {
  return new Promise((resolve) => {
    resources.load(path, ImageAsset, (err, image) => {
      if (err || !image) {
        console.error('[POP] 贴图加载失败', path, err);
        resolve(null);
        return;
      }
      resolve(toSpriteFrame(image));
    });
  });
}

/** 按 resources/art 下的路径加载贴图。失败时对应位置为 null */
export async function loadArt(): Promise<ArtSet> {
  const paths: string[] = [];
  for (let i = 1; i <= BUBBLE_COUNT; i++) paths.push(`art/bubble_${i}`);
  paths.push('art/bg', 'art/white', 'art/panel', 'art/panel_accent');

  const frames = await Promise.all(paths.map((path) => loadFrame(path)));
  const [background, white, panel, panelAccent] = frames.slice(BUBBLE_COUNT);
  sliceNine(panel);
  sliceNine(panelAccent);
  return {
    bubbles: [null, ...frames.slice(0, BUBBLE_COUNT)],
    background,
    white,
    panel,
    panelAccent,
  };
}

/** 玻璃面板贴图按九宫格切分，四角保持原样，中间拉伸 */
function sliceNine(frame: SpriteFrame | null): void {
  if (!frame) return;
  // 九宫格面板不能进动态合图，否则切片 UV 会失效
  frame.packable = false;
  frame.insetLeft = 36;
  frame.insetRight = 36;
  frame.insetTop = 36;
  frame.insetBottom = 36;
}
