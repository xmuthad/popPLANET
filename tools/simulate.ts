import { createArcadeMode } from '../assets/scripts/core/arcade';
import { findGroups } from '../assets/scripts/core/board';
import { DEFAULT_CONFIG, GameConfig, ModeInfo, MODES } from '../assets/scripts/core/config';
import { PopEngine } from '../assets/scripts/core/engine';
import { Rng } from '../assets/scripts/core/rng';

type Strategy = 'greedy' | 'random';

interface Variant {
  name: string;
  cfg: GameConfig;
}

interface GameRecord {
  taps: number;
  score: number;
  blastScore: number;
  leftover: number;
  overdrives: number;
  chain2: number;
  chain3: number;
  popped: number;
  active: number;
  ending: 'time' | 'unfinished';
}

interface Summary {
  games: number;
  tapsAvg: number;
  tapsP50: number;
  scoreAvg: number;
  scoreP50: number;
  blastShare: number;
  leftoverAvg: number;
  overdriveAvg: number;
  overdriveGap: number;
  chain2: number;
  chain3: number;
  poppedPerTap: number;
  endings: Record<GameRecord['ending'], number>;
}

const GAMES = 300;
const MAX_TAPS = 1000;
/** 每次点击消耗的有效游戏时间（秒），用于把真实 120 秒换算成操作次数 */
const SECONDS_PER_TAP = 2.5;

const timedCfg: GameConfig = { ...DEFAULT_CONFIG, timeLimit: 120 };

const variants: Variant[] = [
  {
    name: '旧版基线（有限棋盘/无暴走）',
    cfg: { ...DEFAULT_CONFIG, refill: false, energyMax: 1e9 },
  },
  { name: '限时暴走', cfg: timedCfg },
];

/** 一局：按策略选群点击，直到时间到 / 采样结束 */
function playOne(engine: PopEngine, strategy: Strategy, rng: Rng): GameRecord {
  const cols = engine.cfg.cols;
  const minTap = engine.cfg.minTap;
  let taps = 0;
  let popped = 0;
  let chain2 = 0;
  let chain3 = 0;
  let blastScore = 0;
  let remaining = engine.cfg.timeLimit;

  while (engine.state === 'playing' && taps < MAX_TAPS && remaining > 0) {
    const groups = findGroups(engine.board);
    let best: number[] = [];
    if (strategy === 'greedy') {
      for (const group of groups) {
        if (group.length > best.length) best = group;
      }
    } else {
      const valid = groups.filter((group) => group.length >= minTap);
      best = valid.length > 0 ? valid[rng.int(valid.length)] : [];
    }
    if (best.length < minTap) break;

    const target = best[0];
    const result = engine.tap((target / cols) | 0, target % cols);
    if (result === null) break;

    taps++;
    popped += result.popped;
    blastScore += result.blastScore;
    if (result.maxChain >= 2) chain2++;
    if (result.maxChain >= 3) chain3++;
    remaining -= SECONDS_PER_TAP;
  }

  let leftover = 0;
  for (let i = 0; i < engine.board.cells.length; i++) {
    if (engine.board.cells[i] !== 0) leftover++;
  }

  return {
    taps,
    score: engine.score,
    blastScore,
    leftover,
    overdrives: engine.overdriveCount,
    chain2,
    chain3,
    popped,
    active: taps * SECONDS_PER_TAP,
    ending: remaining <= 0 ? 'time' : 'unfinished',
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx];
}

function simulate(variant: Variant, strategy: Strategy): Summary {
  const records: GameRecord[] = [];
  const rng = new Rng(strategy === 'greedy' ? 1 : 2024);
  for (let seed = 1; seed <= GAMES; seed++) {
    const engine = new PopEngine(variant.cfg, seed * 7919);
    records.push(playOne(engine, strategy, rng));
  }

  const taps = records.map((r) => r.taps).sort((a, b) => a - b);
  const scores = records.map((r) => r.score).sort((a, b) => a - b);
  const sum = (pick: (r: GameRecord) => number) => records.reduce((acc, r) => acc + pick(r), 0);
  const totalTaps = sum((r) => r.taps);
  const totalOverdrives = sum((r) => r.overdrives);
  const totalScore = sum((r) => r.score);

  const endings: Summary['endings'] = { time: 0, unfinished: 0 };
  for (const record of records) endings[record.ending]++;

  return {
    games: records.length,
    tapsAvg: totalTaps / records.length,
    tapsP50: percentile(taps, 0.5),
    scoreAvg: totalScore / records.length,
    scoreP50: percentile(scores, 0.5),
    blastShare: totalScore > 0 ? (100 * sum((r) => r.blastScore)) / totalScore : 0,
    leftoverAvg: sum((r) => r.leftover) / records.length,
    overdriveAvg: totalOverdrives / records.length,
    overdriveGap: totalOverdrives > 0 ? sum((r) => r.active) / totalOverdrives : 0,
    chain2: sum((r) => r.chain2) / totalTaps,
    chain3: sum((r) => r.chain3) / totalTaps,
    poppedPerTap: sum((r) => r.popped) / totalTaps,
    endings,
  };
}

const pct = (part: number, total: number): string => `${((100 * part) / total).toFixed(0)}%`;
const fmt = (value: number, digits = 1): string => value.toFixed(digits);

function printTable(strategy: Strategy): void {
  console.log(`\n### 策略：${strategy === 'greedy' ? '贪心（每次点最大群）' : '随机（模拟普通玩家）'}\n`);
  console.log(
    '| 模式 | 步数 均值 | 中位 | 有效时长 | 得分 均值 | 得分 中位 | 暴走次数 | 暴走间隔 | ' +
    '暴走占比 | 结束原因 | 平均剩余 | ≥2/≥3 连 | 消除/步 |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');

  for (const variant of variants) {
    const s = simulate(variant, strategy);
    console.log(
      `| ${variant.name} | ${fmt(s.tapsAvg)} | ${s.tapsP50} | ${fmt(s.tapsAvg * SECONDS_PER_TAP)} 秒 | ` +
      `${fmt(s.scoreAvg, 0)} | ${s.scoreP50} | ${fmt(s.overdriveAvg, 2)} | ` +
      `${s.overdriveAvg > 0 ? `${fmt(s.overdriveGap)} 秒` : '—'} | ` +
      `${fmt(s.blastShare)}% | ${pct(s.endings.time, s.games)} 时间到 | ${fmt(s.leftoverAvg)} | ` +
      `${fmt(s.chain2 * 100)}% / ${fmt(s.chain3 * 100)}% | ${fmt(s.poppedPerTap)} |`,
    );
  }
}

console.log(
  `网格 ${DEFAULT_CONFIG.rows}×${DEFAULT_CONFIG.cols}，${DEFAULT_CONFIG.colors} 色，` +
  `${GAMES} 局/行，步数上限 ${MAX_TAPS}`,
);
const popInfo = MODES.find((mode) => mode.kind === 'pop')!;
console.log(
  `消除模式：${popInfo.name}=${popInfo.timeLimit}s（真实倒计时，每步按 ${SECONDS_PER_TAP}s 估算）；` +
  `暴走能量上限 ${DEFAULT_CONFIG.energyMax}`,
);

printTable('greedy');
printTable('random');

/** 解压玩法抽样：用简单策略跑一局，验证模式能推进、有得分、能结束 */
function playArcade(info: ModeInfo, seed: number): { taps: number; score: number; seconds: number; ending: string } {
  const cfg = { ...DEFAULT_CONFIG, timeLimit: info.timeLimit };
  const mode = createArcadeMode(info.id, cfg, seed)!;
  const rng = new Rng(seed * 31 + 7);
  const step = info.id === 'wrap' ? 0.3 : info.id === 'shooter' ? 0.8 : 0.5;
  const maxTaps = 600;
  let taps = 0;
  let seconds = 0;

  while (!mode.over && taps < maxTaps) {
    if (info.id === 'wrap') {
      const active: number[] = [];
      for (let i = 0; i < mode.board.cells.length; i++) {
        if (mode.board.cells[i] > 0) active.push(i);
      }
      if (active.length === 0) break;
      mode.tap(active[rng.int(active.length)]);
    } else if (info.id === 'merge') {
      const pair = findMergePair(mode.board.cells, cfg.cols);
      if (!pair) break;
      mode.tap(pair[0]);
      mode.tap(pair[1]);
    } else {
      // shooter：随机挑一列，向棋盘下方两排发射
      const row = cfg.rows - 3 + rng.int(3);
      mode.tap(row * cfg.cols + rng.int(cfg.cols));
    }

    taps++;
    seconds += step;
    mode.update(step);
  }

  const ending = mode.over ? mode.resultTitle : '采样结束';
  return { taps, score: mode.score, seconds, ending };
}

function findMergePair(cells: Int8Array, cols: number): [number, number] | null {
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === 0 || cells[i] >= 5) continue;
    const row = Math.floor(i / cols);
    const col = i % cols;
    if (col + 1 < cols && cells[i + 1] === cells[i]) return [i, i + 1];
    if (row + 1 < Math.floor(cells.length / cols) && cells[i + cols] === cells[i]) return [i, i + cols];
  }
  return null;
}

function printArcade(): void {
  console.log('\n### 解压玩法抽样（简单策略，200 局/行）\n');
  console.log('| 模式 | 操作次数 | 时长 | 得分 均值 | 得分 中位 | 结束 |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const infoList = MODES.filter((mode) => mode.kind === 'arcade');
  for (const info of infoList) {
    const records = Array.from({ length: 200 }, (_, i) => playArcade(info, i + 1));
    const avg = (pick: (r: (typeof records)[number]) => number) =>
      records.reduce((sum, record) => sum + pick(record), 0) / records.length;
    const scores = records.map((r) => r.score).sort((a, b) => a - b);
    console.log(
      `| ${info.name} | ${fmt(avg((r) => r.taps))} | ${fmt(avg((r) => r.seconds))} 秒 | ` +
      `${fmt(avg((r) => r.score), 0)} | ${percentile(scores, 0.5)} | ` +
      `${pct(records.filter((r) => r.ending === '时间到').length, records.length)} 时间到 / ` +
      `${pct(records.filter((r) => r.ending === '棋盘满了').length, records.length)} 棋盘满 / ` +
      `${pct(records.filter((r) => r.ending === '本张完成').length, records.length)} 本张 / ` +
      `${pct(records.filter((r) => r.ending === '采样结束').length, records.length)} 采样 |`,
    );
  }
}

printArcade();
