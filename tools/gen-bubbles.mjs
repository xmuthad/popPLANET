// 生成贴图：果冻泡泡、分层背景、玻璃面板、纯白图。零依赖，用 Node 内置 zlib 写 PNG
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BUBBLE_SIZE = 256;
const PANEL_SIZE = 144;
const BG_WIDTH = 375;
const BG_HEIGHT = 812;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'art');

// 五种泡泡：主体色、最亮色、边缘色
const PALETTE = [
  { body: [255, 117, 117], light: [255, 190, 180], edge: [206, 45, 70] },
  { body: [255, 205, 92], light: [255, 238, 165], edge: [224, 143, 18] },
  { body: [108, 222, 139], light: [190, 250, 205], edge: [30, 158, 84] },
  { body: [98, 184, 255], light: [185, 226, 255], edge: [28, 102, 216] },
  { body: [192, 136, 255], light: [228, 196, 255], edge: [124, 64, 210] },
];

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};
const mix = (a, b, t) => a + (b - a) * t;
const mixRgb = (a, b, t) => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

/** 在 rgba 底色上叠加一层颜色，alpha 为 0~1 */
function over(base, color, alpha) {
  const a = clamp01(alpha);
  if (a <= 0) return base;
  const outA = a + base[3] * (1 - a);
  if (outA <= 0) return [0, 0, 0, 0];
  return [
    (color[0] * a + base[0] * base[3] * (1 - a)) / outA,
    (color[1] * a + base[1] * base[3] * (1 - a)) / outA,
    (color[2] * a + base[2] * base[3] * (1 - a)) / outA,
    outA,
  ];
}

/** 圆角矩形有符号距离：负数在内部 */
function sdRoundRect(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

function writePixel(pixels, index, color) {
  pixels[index] = Math.round(clamp01(color[0] / 255) * 255);
  pixels[index + 1] = Math.round(clamp01(color[1] / 255) * 255);
  pixels[index + 2] = Math.round(clamp01(color[2] / 255) * 255);
  pixels[index + 3] = Math.round(clamp01(color[3]) * 255);
}

function renderBubble(palette) {
  const pixels = Buffer.alloc(BUBBLE_SIZE * BUBBLE_SIZE * 4);
  const c = (BUBBLE_SIZE - 1) / 2;
  const radius = BUBBLE_SIZE * 0.46;

  for (let y = 0; y < BUBBLE_SIZE; y++) {
    for (let x = 0; x < BUBBLE_SIZE; x++) {
      const index = (y * BUBBLE_SIZE + x) * 4;
      const dx = (x - c) / radius;
      const dy = (y - c) / radius;
      const dist = Math.hypot(dx, dy);
      let color = [0, 0, 0, 0];

      // 外圈柔和投影，让泡泡从背景里浮起来
      const shadowDist = Math.hypot(x - c - 5, y - c + 10) - radius * 0.99;
      const shadowAlpha = 0.2 * clamp01(1 - Math.max(shadowDist, 0) / 18);
      color = over(color, palette.edge.map((v) => v * 0.55), shadowAlpha);

      const coverage = clamp01(0.5 - (Math.hypot(x - c, y - c) - radius));
      if (coverage <= 0) {
        writePixel(pixels, index, color);
        continue;
      }

      // 球体主体：中心亮、边缘饱和，左上受光
      const rimT = smooth((dist - 0.55) / 0.45);
      let rgb = mixRgb(palette.body, palette.edge, rimT);
      const light = clamp01((-dx * 0.55 - dy * 0.8 + 0.45) / 1.45);
      const shade = 0.84 + 0.3 * light;
      rgb = rgb.map((v) => v * shade);
      rgb = mixRgb(rgb, palette.light, smooth(1 - dist / 0.75) * 0.18);
      color = over(color, rgb, coverage * 0.94);

      // 右下边缘反光，像玻璃壳
      const rimLight =
        smooth(1 - Math.abs(dist - 0.9) / 0.09) *
        clamp01((dx * 0.45 + dy * 0.75 + 0.15) / 0.9);
      color = over(color, [255, 255, 255], rimLight * 0.36);

      // 左下暗面，增加体积
      const darkSide =
        smooth(1 - Math.abs(dist - 0.86) / 0.12) *
        clamp01((-dx * 0.5 + dy * 0.7 + 0.2) / 1.0);
      color = over(color, palette.edge, darkSide * 0.14);

      // 左上主高光：椭圆形
      const hx = (dx + 0.38) / 0.34;
      const hy = (dy + 0.42) / 0.24;
      const highlight = smooth(1 - Math.max(Math.hypot(hx, hy) - 0.55, 0) / 0.45);
      color = over(color, [255, 255, 255], highlight * 0.78);

      // 小圆点高光
      const sx = (dx + 0.12) / 0.06;
      const sy = (dy + 0.62) / 0.06;
      const sparkle = smooth(1 - Math.hypot(sx, sy));
      color = over(color, [255, 255, 255], sparkle * 0.95);

      // 轮廓线：让边缘更清晰
      const edgeLine = smooth(1 - Math.abs(dist - 0.985) / 0.018);
      color = over(color, mixRgb(palette.edge, [255, 255, 255], 0.16), edgeLine * 0.5);

      writePixel(pixels, index, color);
    }
  }
  return pixels;
}

function renderPanel(accent) {
  const pixels = Buffer.alloc(PANEL_SIZE * PANEL_SIZE * 4);
  const c = (PANEL_SIZE - 1) / 2;
  const half = 60;
  const radius = 24;
  const padding = 12;

  for (let y = 0; y < PANEL_SIZE; y++) {
    for (let x = 0; x < PANEL_SIZE; x++) {
      const index = (y * PANEL_SIZE + x) * 4;
      let color = [0, 0, 0, 0];

      // 柔和投影
      const shadowDist = sdRoundRect(x, y, c, c + 6, half, half, radius);
      const shadowAlpha = 0.2 * clamp01(1 - Math.max(shadowDist, 0) / 15);
      color = over(color, accent ? [120, 40, 70] : [40, 50, 80], shadowAlpha);

      const bodyDist = sdRoundRect(x, y, c, c, half, half, radius);
      const coverage = clamp01(0.5 - bodyDist);
      if (coverage > 0) {
        const t = smooth((y - padding) / (PANEL_SIZE - padding * 2));
        const top = accent ? [255, 178, 192] : [255, 255, 255];
        const bottom = accent ? [255, 105, 135] : [226, 238, 255];
        color = over(color, mixRgb(top, bottom, t), coverage * 0.95);

        // 白色外描边
        const border = clamp01(1 - Math.abs(bodyDist + 1.2) / 1.4);
        color = over(color, [255, 255, 255], border * (accent ? 0.5 : 0.62));

        // 内侧细高光
        const inner = clamp01(1 - Math.abs(bodyDist + 4) / 1.6);
        color = over(color, [255, 255, 255], inner * 0.18);

        // 顶部玻璃反光
        const gloss = clamp01((48 - y) / 48) * coverage * (accent ? 0.28 : 0.34);
        color = over(color, [255, 255, 255], gloss);

        // 底部轻微冷色
        if (y > PANEL_SIZE * 0.7) {
          const tint = smooth((y - PANEL_SIZE * 0.7) / (PANEL_SIZE * 0.3)) * coverage;
          color = over(color, accent ? [255, 150, 110] : [180, 210, 255], tint * 0.07);
        }
      }

      // 顶部一条细长高光
      const line =
        clamp01(1 - Math.abs(y - 24) / 2.2) * clamp01(1 - Math.abs(x - c) / 34) * 0.35;
      color = over(color, [255, 255, 255], line);

      writePixel(pixels, index, color);
    }
  }
  return pixels;
}

function renderBackground(width, height) {
  const pixels = Buffer.alloc(width * height * 4);
  const stops = [
    { at: 0, rgb: [188, 225, 255] },
    { at: 0.35, rgb: [218, 229, 255] },
    { at: 0.68, rgb: [243, 222, 255] },
    { at: 1, rgb: [255, 227, 236] },
  ];
  const glows = [
    { x: 0.16, y: 0.1, r: 0.58, color: [255, 255, 255], alpha: 0.38 },
    { x: 0.86, y: 0.2, r: 0.42, color: [255, 224, 244], alpha: 0.24 },
    { x: 0.1, y: 0.8, r: 0.52, color: [204, 214, 255], alpha: 0.28 },
    { x: 0.82, y: 0.92, r: 0.46, color: [255, 210, 225], alpha: 0.22 },
  ];

  let seed = 0x9e3779b9;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };

  const bokeh = [];
  for (let i = 0; i < 22; i++) {
    bokeh.push({
      x: rand() * width,
      y: rand() * height,
      r: 10 + rand() * 34,
      color: i % 3 === 0 ? [255, 220, 240] : i % 3 === 1 ? [220, 232, 255] : [255, 255, 255],
      alpha: 0.035 + rand() * 0.055,
    });
  }

  for (let y = 0; y < height; y++) {
    const t = y / (height - 1);
    let i = 0;
    while (i < stops.length - 2 && t > stops[i + 1].at) i++;
    const a = stops[i];
    const b = stops[i + 1];
    const k = (t - a.at) / (b.at - a.at);
    const base = mixRgb(a.rgb, b.rgb, k);

    for (let x = 0; x < width; x++) {
      const index = (y * width + x) * 4;
      let rgb = base.slice();

      for (const glow of glows) {
        const d = Math.hypot(x / width - glow.x, (y / height - glow.y) * 0.72);
        const alpha = smooth(1 - d / glow.r) * glow.alpha;
        rgb = mixRgb(rgb, glow.color, alpha);
      }

      for (const bubble of bokeh) {
        const d = Math.hypot(x - bubble.x, y - bubble.y);
        const fill = smooth(1 - d / bubble.r) * bubble.alpha;
        rgb = mixRgb(rgb, bubble.color, fill);
        const rim =
          smooth(1 - Math.abs(d - bubble.r * 0.78) / (bubble.r * 0.14)) * bubble.alpha * 1.7;
        rgb = mixRgb(rgb, [255, 255, 255], rim);
      }

      const vignetteDist = Math.hypot((x / width - 0.5) * 1.15, (y / height - 0.5) * 0.92);
      const vignette = smooth((vignetteDist - 0.55) / 0.45);
      rgb = rgb.map((v) => v * (1 - 0.14 * vignette));

      const grain = (rand() - 0.5) * 3;
      pixels[index] = Math.round(clamp01((rgb[0] + grain) / 255) * 255);
      pixels[index + 1] = Math.round(clamp01((rgb[1] + grain) / 255) * 255);
      pixels[index + 2] = Math.round(clamp01((rgb[2] + grain) / 255) * 255);
      pixels[index + 3] = 255;
    }
  }
  return pixels;
}

const crcTable = new Int32Array(256).map((_, n) => {
  let crc = n;
  for (let k = 0; k < 8; k++) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc;
});

function crc32(buf) {
  let crc = -1;
  for (const byte of buf) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData));
  return Buffer.concat([length, typeAndData, crc]);
}

function encodePng(pixels, width, height) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    pixels.copy(raw, y * stride + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function writeImage(name, pixels, width, height) {
  const file = join(OUT_DIR, name);
  writeFileSync(file, encodePng(pixels, width, height));
  console.log(`已生成 ${name} ${width}×${height}`);
}

mkdirSync(OUT_DIR, { recursive: true });
PALETTE.forEach((palette, index) => {
  writeImage(
    `bubble_${index + 1}.png`,
    renderBubble(palette),
    BUBBLE_SIZE,
    BUBBLE_SIZE,
  );
});
writeImage('bg.png', renderBackground(BG_WIDTH, BG_HEIGHT), BG_WIDTH, BG_HEIGHT);
writeImage('panel.png', renderPanel(false), PANEL_SIZE, PANEL_SIZE);
writeImage('panel_accent.png', renderPanel(true), PANEL_SIZE, PANEL_SIZE);
writeImage('white.png', Buffer.alloc(4 * 4 * 4, 255), 4, 4);
