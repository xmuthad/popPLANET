// 生成零依赖的 WAV 音效：点击、消除、连锁、超级消除、结束、按钮
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SAMPLE_RATE = 22050;
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'resources', 'audio');

let seed = 0x12345678;
function noise() {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return (seed / 0xffffffff) * 2 - 1;
}

/** 渲染一段采样，并做归一化、首尾淡入淡出 */
function render(duration, fn) {
  const count = Math.ceil(duration * SAMPLE_RATE);
  const out = new Float32Array(count);
  let peak = 0;
  for (let i = 0; i < count; i++) {
    const value = fn(i / SAMPLE_RATE, i);
    out[i] = value;
    peak = Math.max(peak, Math.abs(value));
  }
  const gain = peak > 0 ? 0.8 / peak : 1;
  const fade = Math.max(1, Math.floor(SAMPLE_RATE * 0.003));
  for (let i = 0; i < count; i++) {
    let value = out[i] * gain;
    if (i < fade) value *= i / fade;
    if (i > count - fade) value *= (count - i) / fade;
    out[i] = value;
  }
  return out;
}

function writeWav(name, samples) {
  const dataSize = samples.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i]));
    buffer.writeInt16LE(Math.round(value * 32767), 44 + i * 2);
  }
  writeFileSync(join(OUT_DIR, `${name}.wav`), buffer);
  console.log(`${name}.wav  ${(buffer.length / 1024).toFixed(1)} KB`);
}

function tap() {
  let phase = 0;
  return render(0.06, (t) => {
    const freq = 1300 - 500 * (t / 0.06);
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const env = Math.exp(-t / 0.016);
    return (Math.sin(phase) * 0.4 + noise() * 0.08 * Math.exp(-t / 0.004)) * env;
  });
}

function pop(pitch = 1) {
  let phase = 0;
  return render(0.2, (t) => {
    const freq = (180 + 460 * Math.exp(-t / 0.05)) * pitch;
    phase += (2 * Math.PI * freq) / SAMPLE_RATE;
    const body = Math.sin(phase) * 0.55 * Math.exp(-t / 0.07);
    const click = noise() * 0.12 * Math.exp(-t / 0.01);
    return body + click;
  });
}

function chain() {
  const notes = [659.25, 880, 1174.66, 1567.98];
  return render(0.42, (t) => {
    let value = 0;
    for (let n = 0; n < notes.length; n++) {
      const start = n * 0.055;
      if (t < start) continue;
      const lt = t - start;
      const env = Math.min(1, lt / 0.006) * Math.exp(-lt / 0.11);
      value +=
        (Math.sin(2 * Math.PI * notes[n] * lt) + 0.35 * Math.sin(4 * Math.PI * notes[n] * lt)) *
        0.16 *
        env;
    }
    return value;
  });
}

function superPop() {
  const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
  return render(1.05, (t) => {
    let value = 0;
    for (let n = 0; n < notes.length; n++) {
      const start = n * 0.04;
      if (t < start) continue;
      const lt = t - start;
      const env = Math.min(1, lt / 0.012) * Math.exp(-lt / 0.42);
      value +=
        (Math.sin(2 * Math.PI * notes[n] * lt) +
          0.28 * Math.sin(4 * Math.PI * notes[n] * lt) +
          0.12 * Math.sin(6 * Math.PI * notes[n] * lt)) *
        0.12 *
        env;
    }
    value += Math.sin(2 * Math.PI * 130.81 * t) * 0.22 * Math.exp(-t / 0.5);
    value += noise() * 0.03 * Math.exp(-t / 0.25) * (0.5 + 0.5 * Math.sin(2 * Math.PI * 8 * t));
    return value;
  });
}

function gameover() {
  const notes = [392, 329.63, 261.63, 196];
  return render(0.75, (t) => {
    let value = 0;
    for (let n = 0; n < notes.length; n++) {
      const start = n * 0.12;
      if (t < start) continue;
      const lt = t - start;
      const env = Math.min(1, lt / 0.01) * Math.exp(-lt / 0.16);
      value +=
        (Math.sin(2 * Math.PI * notes[n] * lt) + 0.2 * Math.sin(6 * Math.PI * notes[n] * lt)) *
        0.22 *
        env;
    }
    return value;
  });
}

function button() {
  let phase = 0;
  return render(0.05, (t) => {
    phase += (2 * Math.PI * 1500) / SAMPLE_RATE;
    return Math.sin(phase) * 0.32 * Math.exp(-t / 0.012);
  });
}

mkdirSync(OUT_DIR, { recursive: true });
writeWav('tap', tap());
writeWav('pop', pop());
writeWav('chain', chain());
writeWav('super', superPop());
writeWav('gameover', gameover());
writeWav('button', button());

// 连击音高阶梯：在 pop 基础上逐级升高，供 Sfx.playCombo 使用
writeWav('combo_1', pop(1.12));
writeWav('combo_2', pop(1.24));
writeWav('combo_3', pop(1.36));
