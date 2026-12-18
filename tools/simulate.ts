import { createArcadeMode } from '../assets/scripts/core/arcade';
import type { WrapMode } from '../assets/scripts/core/arcade';
import { findGroups } from '../assets/scripts/core/board';
import { COMBO_WINDOW, ComboTracker, comboScoreMultiplier } from '../assets/scripts/core/combo';
import {
  DEFAULT_CONFIG,
  GameConfig,
  ModeInfo,
  MODES,
  TIMED_QUESTS,
  timedActAt,
} from '../assets/scripts/core/config';
import { PopEngine, TurnResult } from '../assets/scripts/core/engine';
import { MODIFIERS, Modifier, applyModifier, dailyModifier } from '../assets/scripts/core/modifiers';
import { QuestTracker, grantQuestTimeBonus } from '../assets/scripts/core/quests';
import { Rng } from '../assets/scripts/core/rng';
import { dateKey, dailyThreeStar } from '../assets/scripts/core/daily';
import { WEEKLY_RULES } from '../assets/scripts/core/weekly';

type Strategy = 'greedy' | 'random';

interface Variant {
  name: string;
  cfg: GameConfig;
  /** 本行使用的词条；null 表示无词条 */
  mod?: Modifier | null;
}

interface TimedRecord {
  taps: number;
  score: number;
  blastScore: number;
  leftover: number;
  overdrives: number;
  chain2: number;
  chain3: number;
  popped: number;
  /** 真实单局时长（秒）：操作时间 + 回合动画 + 入场 */
  seconds: number;
  /** 玩家可操作时间（秒），狂热覆盖率以此为分母 */
  actionSeconds: number;
  /** 狂热实际消耗的可操作时间（秒） */
  frenzySeconds: number;
  /** 每次完成的 big 任务从出现到完成等待了多少步 */
  bigWaits: number[];
  questsDone: number;
  timeBonus: number;
  /** 三幕各自的得分，用于检查终局高潮是否成立 */
  actScores: [number, number, number];
  /** 三幕各自触发的幕内大招次数 */
  actOverdrives: [number, number, number];
  ending: 'time' | 'dead' | 'unfinished';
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
  /** 每幕平均大招次数，正常情况下应接近 1 / 1 / 1 */
  overdrivePerAct: [number, number, number];
  secondsAvg: number;
  frenzyShare: number;
  bigWaitP50: number;
  bigWaitP90: number;
  bigWaitCount: number;
  chain2: number;
  chain3: number;
  poppedPerTap: number;
  questsDone: number;
  timeBonus: number;
  /** 三幕得分占比，单位 % */
  actShare: [number, number, number];
  endings: Record<TimedRecord['ending'], number>;
}

const GAMES = 300;
const MAX_TAPS = 1000;
/** 入场动画时长（秒），这段时间不计入倒计时 */
const INTRO_SECONDS = 0.6;

/** 玩家每步的观察与操作时间（秒），两种策略共用，避免策略本身影响操作速度 */
const ACTION_SECONDS = 1;

const timedCfg: GameConfig = { ...DEFAULT_CONFIG, timeLimit: 120 };

const variants: Variant[] = [
  {
    name: '旧版基线（有限棋盘/无暴走）',
    cfg: { ...DEFAULT_CONFIG, refill: false, energyMax: 1e9 },
  },
  { name: '限时暴走（本轮数值）', cfg: timedCfg },
];

/** 粗略估算一回合动画时长，用于真实单局时长；狂热在动画期间冻结，与游戏内一致 */
function animationSeconds(result: TurnResult): number {
  let seconds = 0;
  for (const event of result.events) {
    if (event.kind === 'pop') {
      seconds += 0.14 + Math.min(0.18, event.cells.length * 0.01);
    } else if (event.kind === 'fall') {
      seconds += 0.1 + Math.min(0.16, event.moves.length * 0.005);
    } else if (event.kind === 'overdrive') {
      seconds += 0.55;
    } else if (event.kind === 'reshuffle') {
      seconds += 0.45;
    }
  }
  return Math.min(2.4, seconds);
}

/** 一局：每步先推进 engine.update，再点击；任务加时和连击倍率与游戏内一致 */
function playOne(engine: PopEngine, strategy: Strategy, rng: Rng): TimedRecord {
  const cols = engine.cfg.cols;
  const minTap = engine.cfg.minTap;
  const cfg = engine.cfg;
  const quests = new QuestTracker(TIMED_QUESTS, cfg.bigQuestDowngradeSteps);
  const combo = new ComboTracker(COMBO_WINDOW);
  const actionTime = ACTION_SECONDS;

  let taps = 0;
  let popped = 0;
  let chain2 = 0;
  let chain3 = 0;
  let blastScore = 0;
  let seconds = INTRO_SECONDS;
  let actionSeconds = 0;
  let frenzySeconds = 0;
  let elapsed = 0;
  let remaining = cfg.timeLimit;
  let questBonus = 0;
  let questsDone = 0;
  const bigWaits: number[] = [];
  let bigStart: number | null = quests.current.spec.id === 'big' ? 0 : null;
  const actScores: [number, number, number] = [0, 0, 0];
  engine.setAct(timedActAt(0, cfg.colors, cfg.timeLimit));
  let actKey = '1';

  while (engine.state === 'playing' && taps < MAX_TAPS && remaining > 0) {
    // 1. 玩家观察/决策时间：狂热与暴走冷却随时间推进
    elapsed += actionTime;
    seconds += actionTime;
    actionSeconds += actionTime;
    frenzySeconds += Math.min(engine.frenzyLeft, actionTime);
    engine.update(actionTime);
    remaining = Math.max(0, remaining - actionTime);
    if (remaining <= 0) break;

    // 2. 推进三幕：换幕时若上一幕还没放大招，自动补一发保证每幕都有高潮
    const act = timedActAt(elapsed, cfg.colors, cfg.timeLimit);
    const nextKey = `${act.index}${act.overtime ? 'o' : ''}`;
    if (nextKey !== actKey) {
      const prevIndex = Number(actKey[0]) as 1 | 2 | 3;
      if (engine.actOverdrives[prevIndex - 1] === 0) {
        const forced = engine.forceOverdrive(prevIndex);
        if (forced) {
          actScores[prevIndex - 1] += forced.score;
          blastScore += forced.blastScore;
          popped += forced.popped;
        }
      }
      actKey = nextKey;
    }
    engine.setAct(act);
    const actIndex = act.index;

    // 3. 选一个可点的群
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

    const specBefore = quests.current.spec;
    if (specBefore.id === 'big' && bigStart === null) bigStart = taps;

    const comboCount = combo.hit(elapsed);
    const multiplier = comboScoreMultiplier(comboCount, cfg.comboBonusMax);
    const target = best[0];
    const beforeScore = engine.score;
    const result = engine.tap((target / cols) | 0, target % cols, multiplier);
    if (result === null) {
      combo.undoHit();
      break;
    }
    taps++;
    popped += result.popped;
    blastScore += result.blastScore;
    if (result.maxChain >= 2) chain2++;
    if (result.maxChain >= 3) chain3++;

    // 4. 回合动画：时间继续流逝，但狂热按游戏内规则冻结
    const animation = animationSeconds(result);
    elapsed += animation;
    seconds += animation;
    remaining = Math.max(0, remaining - animation);
    combo.refresh(elapsed);

    // 5. 即时任务：完成任务后按低时间门槛与总上限加时
    const completed = quests.record({
      popped: result.popped,
      chains: result.chains,
      initialGroup: result.initialGroup,
    });
    let completedBig = false;
    for (const quest of completed) {
      questsDone++;
      const bonus = grantQuestTimeBonus(
        remaining,
        quest.timeBonus,
        questBonus,
        cfg.questBonusThreshold,
        cfg.questBonusCap,
      );
      questBonus = bonus.granted;
      remaining += bonus.seconds;
      engine.score += quest.scoreBonus;
      if (quest.id === 'big') {
        completedBig = true;
        if (bigStart !== null) bigWaits.push(taps - bigStart);
        bigStart = null;
      }
    }
    // 本回合（含任务奖励分）计入点击时所在的那一幕
    actScores[actIndex - 1] += engine.score - beforeScore;

    // 6. big 任务超时降档/换任务后重新计时
    const specAfter = quests.current.spec;
    if (!completedBig && specBefore !== specAfter) {
      bigStart = specAfter.id === 'big' ? taps : null;
    } else if (specAfter.id === 'big' && bigStart === null) {
      bigStart = taps;
    }
  }

  // 收尾：第三幕结束仍未蓄满能量时，补一发幕内大招再结算
  if (engine.act.index === 3 && engine.actOverdrives[2] === 0) {
    const forced = engine.forceOverdrive(3);
    if (forced) {
      actScores[2] += forced.score;
      blastScore += forced.blastScore;
      popped += forced.popped;
    }
  }

  let leftover = 0;
  for (let i = 0; i < engine.board.cells.length; i++) {
    if (engine.board.cells[i] !== 0) leftover++;
  }
  const ending: TimedRecord['ending'] =
    engine.state !== 'playing' ? 'dead' : remaining <= 0 ? 'time' : 'unfinished';

  return {
    taps,
    score: engine.score,
    blastScore,
    leftover,
    overdrives: engine.overdriveCount,
    chain2,
    chain3,
    popped,
    seconds,
    actionSeconds,
    frenzySeconds,
    bigWaits,
    questsDone,
    timeBonus: questBonus,
    actScores,
    actOverdrives: [...engine.actOverdrives] as [number, number, number],
    ending,
  };
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(p * sorted.length)));
  return sorted[idx];
}

function simulate(variant: Variant, strategy: Strategy, games = GAMES): Summary {
  const records: TimedRecord[] = [];
  const rng = new Rng(strategy === 'greedy' ? 1 : 2024);
  for (let seed = 1; seed <= games; seed++) {
    const engine = new PopEngine(variant.cfg, seed * 7919, variant.mod ?? null);
    records.push(playOne(engine, strategy, rng));
  }

  const taps = records.map((r) => r.taps).sort((a, b) => a - b);
  const scores = records.map((r) => r.score).sort((a, b) => a - b);
  const waits = records.flatMap((r) => r.bigWaits).sort((a, b) => a - b);
  const sum = (pick: (r: TimedRecord) => number) => records.reduce((acc, r) => acc + pick(r), 0);
  const totalTaps = sum((r) => r.taps);
  const totalOverdrives = sum((r) => r.overdrives);
  const totalScore = sum((r) => r.score);
  const totalAction = sum((r) => r.actionSeconds);

  const endings: Summary['endings'] = { time: 0, dead: 0, unfinished: 0 };
  for (const record of records) endings[record.ending]++;

  const actTotals: [number, number, number] = [
    sum((r) => r.actScores[0]),
    sum((r) => r.actScores[1]),
    sum((r) => r.actScores[2]),
  ];
  const actSum = actTotals[0] + actTotals[1] + actTotals[2];

  return {
    games: records.length,
    tapsAvg: totalTaps / records.length,
    tapsP50: percentile(taps, 0.5),
    scoreAvg: totalScore / records.length,
    scoreP50: percentile(scores, 0.5),
    blastShare: totalScore > 0 ? (100 * sum((r) => r.blastScore)) / totalScore : 0,
    leftoverAvg: sum((r) => r.leftover) / records.length,
    overdriveAvg: totalOverdrives / records.length,
    overdrivePerAct: [
      sum((r) => r.actOverdrives[0]) / records.length,
      sum((r) => r.actOverdrives[1]) / records.length,
      sum((r) => r.actOverdrives[2]) / records.length,
    ],
    secondsAvg: sum((r) => r.seconds) / records.length,
    frenzyShare: totalAction > 0 ? (100 * sum((r) => r.frenzySeconds)) / totalAction : 0,
    bigWaitP50: percentile(waits, 0.5),
    bigWaitP90: percentile(waits, 0.9),
    bigWaitCount: waits.length,
    chain2: sum((r) => r.chain2) / Math.max(1, totalTaps),
    chain3: sum((r) => r.chain3) / Math.max(1, totalTaps),
    poppedPerTap: sum((r) => r.popped) / Math.max(1, totalTaps),
    questsDone: sum((r) => r.questsDone) / records.length,
    timeBonus: sum((r) => r.timeBonus) / records.length,
    actShare: actSum > 0
      ? [
          (100 * actTotals[0]) / actSum,
          (100 * actTotals[1]) / actSum,
          (100 * actTotals[2]) / actSum,
        ]
      : [0, 0, 0],
    endings,
  };
}

const pct = (part: number, total: number): string => `${((100 * part) / total).toFixed(0)}%`;
const fmt = (value: number, digits = 1): string => value.toFixed(digits);

function rowFor(name: string, s: Summary): string {
  const waitText = s.bigWaitCount > 0 ? `${s.bigWaitP50}/${s.bigWaitP90} 步` : '—';
  const actText = s.actShare.map((value) => value.toFixed(0)).join(' / ');
  const overdriveText =
    `${fmt(s.overdriveAvg, 2)}（${s.overdrivePerAct.map((value) => fmt(value, 1)).join(' / ')}）`;
  return (
    `| ${name} | ${fmt(s.tapsAvg)} / ${s.tapsP50} | ${fmt(s.secondsAvg)} 秒 | ` +
    `${fmt(s.scoreAvg, 0)} / ${s.scoreP50} | ${overdriveText} | ` +
    `${fmt(s.blastShare)}% | ${fmt(s.frenzyShare)}% | ${actText}% | ${waitText} | ` +
    `${fmt(s.questsDone)} / +${fmt(s.timeBonus)}s | ` +
    `${pct(s.endings.time, s.games)} 时间到 | ${fmt(s.poppedPerTap)} |`
  );
}

function printTable(strategy: Strategy): Summary {
  console.log(`\n### 策略：${strategy === 'greedy' ? '贪心（每次点最大群）' : '随机（模拟普通玩家）'}\n`);
  console.log(
    '| 模式 | 步数 均值/中位 | 真实时长 | 得分 均值/中位 | 暴走 总（第1/2/3幕） | 暴走得分占比 | ' +
    '狂热覆盖 | 三幕得分占比 | big 等待 p50/p90 | 任务/加时 | 结束原因 | 消除/步 |',
  );
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');

  let last: Summary | null = null;
  for (const variant of variants) {
    const s = simulate(variant, strategy);
    last = s;
    console.log(rowFor(variant.name, s));
  }
  return last!;
}

console.log(
  `网格 ${DEFAULT_CONFIG.rows}×${DEFAULT_CONFIG.cols}，${DEFAULT_CONFIG.colors} 色，` +
  `${GAMES} 局/行，步数上限 ${MAX_TAPS}`,
);
const popInfo = MODES.find((mode) => mode.kind === 'pop')!;
console.log(
  `消除模式：${popInfo.name}=${popInfo.timeLimit}s；能量上限 ${timedCfg.energyMax}，` +
  `单回合能量上限 ${timedCfg.energyGainCap}，暴走冷却 ${timedCfg.overdriveCooldown}s，` +
  `狂热 ${timedCfg.frenzyDuration}s`,
);
console.log(
  `三幕结构：0–40s 五色热身 / 40–80s 第六色加压 / 80–120s 得分能量双倍 + 特殊泡泡；` +
  `超过 120s 进入补时，补时按普通倍率结算`,
);
console.log(
  `幕内大招：每幕开始重置能量，每幕最多一次；能量满时触发，换幕时仍未满则自动补发`,
);
console.log(
  `任务加时：剩余 <${timedCfg.questBonusThreshold}s 才加时，单局最多 +${timedCfg.questBonusCap}s；` +
  `big 任务 ${timedCfg.bigQuestDowngradeSteps} 步未达标自动降档`,
);
console.log(
  `真实时长 = 入场 ${INTRO_SECONDS}s + 操作时间（${ACTION_SECONDS}s/步）+ 回合动画；` +
  `狂热覆盖分母为可操作时间`,
);

const greedySummary = printTable('greedy');
const randomSummary = printTable('random');

/** 词条抽样：每个词条单独跑一局，检查词条能形成明显不同的节奏 */
function printModifiers(): void {
  const games = 80;
  console.log(`\n### 词条抽样（贪心策略，每词条 ${games} 局）\n`);
  console.log('| 词条 | 得分 均值 | 暴走 总（第1/2/3幕） | 狂热覆盖 | 三幕得分占比 | 说明 |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const rng = new Rng(6);
  for (const mod of MODIFIERS) {
    const cfg = applyModifier(timedCfg, mod);
    const records: TimedRecord[] = [];
    for (let seed = 1; seed <= games; seed++) {
      const engine = new PopEngine(cfg, seed * 7919, mod);
      records.push(playOne(engine, 'greedy', rng));
    }
    const total = records.reduce((acc, r) => acc + r.score, 0);
    const overdrives = records.reduce((acc, r) => acc + r.overdrives, 0) / games;
    const perAct = [0, 1, 2].map(
      (i) => records.reduce((acc, r) => acc + r.actOverdrives[i as 0 | 1 | 2], 0) / games,
    );
    const action = records.reduce((acc, r) => acc + r.actionSeconds, 0);
    const frenzy = records.reduce((acc, r) => acc + r.frenzySeconds, 0);
    const actTotals = [0, 1, 2].map((i) =>
      records.reduce((acc, r) => acc + r.actScores[i as 0 | 1 | 2], 0),
    );
    const actSum = actTotals.reduce((a, b) => a + b, 0) || 1;
    console.log(
      `| ${mod.name} | ${fmt(total / games, 0)} | ` +
      `${fmt(overdrives, 2)}（${perAct.map((value) => fmt(value, 1)).join(' / ')}） | ` +
      `${fmt(action > 0 ? (100 * frenzy) / action : 0)}% | ` +
      `${actTotals.map((v) => fmt((100 * v) / actSum, 0)).join(' / ')}% | ${mod.desc} |`,
    );
  }
}

printModifiers();

/** 每日挑战：同一天所有玩家使用同一个固定词条，单独抽一局验证三幕与大招节奏 */
function printDaily(): void {
  const key = dateKey();
  const mod = dailyModifier(key);
  console.log(`\n### 每日挑战（${key} 固定词条：${mod.name}）\n`);
  console.log('| 策略 | 得分 均值 | 暴走 总（第1/2/3幕） | 三幕得分占比 | 单局时长 |');
  console.log('| --- | --- | --- | --- | --- |');
  for (const strategy of ['greedy', 'random'] as Strategy[]) {
    const s = simulate({ name: `daily-${strategy}`, cfg: applyModifier(timedCfg, mod), mod }, strategy);
    const overdriveText =
      `${fmt(s.overdriveAvg, 2)}（${s.overdrivePerAct.map((value) => fmt(value, 1)).join(' / ')}）`;
    console.log(
      `| ${strategy === 'greedy' ? '贪心' : '随机'} | ${fmt(s.scoreAvg, 0)} | ${overdriveText} | ` +
      `${s.actShare.map((value) => `${fmt(value, 0)}%`).join(' / ')} | ${fmt(s.secondsAvg)} 秒 |`,
    );
  }
}

printDaily();

/** 每日三星线校准：同时看随机与贪心分布，保证三星率落在 10%–20% */
function printStarCalibration(): void {
  const lines = [30000, 32000, 34000, 36000, 40000, 45000, 50000];
  const games = 80;
  console.log(`\n### 每日三星线校准（每词条随机 / 贪心各 ${games} 局）\n`);
  console.log(
    `| 固定词条 | 随机 p50 / p75 / p90 | 贪心 p50 / p75 / p90 | 三星线 | 随机三星率 | 贪心三星率 | ` +
    `${lines.map((line) => `${line / 1000}k`).join(' | ')} |`,
  );
  console.log(`| --- | --- | --- | --- | --- | --- | ${lines.map(() => '---').join(' | ')} |`);
  const rng = new Rng(11);
  const greedyRng = new Rng(12);
  const pools: Array<Modifier | null> = [null, ...MODIFIERS];
  const rates: number[][] = lines.map(() => []);
  const randomRates: number[] = [];
  const greedyRates: number[] = [];
  for (const mod of pools) {
    const cfg = applyModifier(timedCfg, mod);
    const randomScores: number[] = [];
    const greedyScores: number[] = [];
    for (let seed = 1; seed <= games; seed++) {
      const randomEngine = new PopEngine(cfg, seed * 7919, mod);
      randomScores.push(playOne(randomEngine, 'random', rng).score);
      const greedyEngine = new PopEngine(cfg, seed * 7919, mod);
      greedyScores.push(playOne(greedyEngine, 'greedy', greedyRng).score);
    }
    randomScores.sort((a, b) => a - b);
    greedyScores.sort((a, b) => a - b);
    const goal = dailyThreeStar(mod?.id);
    const randomRate = (100 * randomScores.filter((score) => score >= goal).length) / games;
    const greedyRate = (100 * greedyScores.filter((score) => score >= goal).length) / games;
    randomRates.push(randomRate);
    greedyRates.push(greedyRate);
    const row = lines.map((line) => {
      const rate = (100 * randomScores.filter((score) => score >= line).length) / games;
      rates[lines.indexOf(line)].push(rate);
      return `${fmt(rate, 0)}%`;
    });
    console.log(
      `| ${mod ? mod.name : '无词条'} | ${percentile(randomScores, 0.5)} / ` +
      `${percentile(randomScores, 0.75)} / ${percentile(randomScores, 0.9)} | ` +
      `${percentile(greedyScores, 0.5)} / ${percentile(greedyScores, 0.75)} / ` +
      `${percentile(greedyScores, 0.9)} | ${goal.toLocaleString()} | ` +
      `${fmt(randomRate, 0)}% | ${fmt(greedyRate, 0)}% | ${row.join(' | ')} |`,
    );
  }
  console.log(
    `\n各分数线（随机策略）的三星率范围：` +
    lines.map((line, index) => {
      const list = rates[index];
      return `${line / 1000}k ${fmt(Math.min(...list), 0)}%–${fmt(Math.max(...list), 0)}%`;
    }).join('，'),
  );
  console.log(
    `\n按词条校准后的三星率：随机 ${fmt(Math.min(...randomRates), 0)}%–${fmt(Math.max(...randomRates), 0)}%，` +
    `贪心 ${fmt(Math.min(...greedyRates), 0)}%–${fmt(Math.max(...greedyRates), 0)}%` +
    `（验收目标：随机 10%–20%）`,
  );
}

printStarCalibration();

/** 每周规则校准：同一目标在 6 条规则下的达标率要接近，避免某周过难或过易 */
function printWeeklyCalibration(): void {
  const games = 60;
  console.log(`\n### 每周规则分数分布（随机策略，每规则 ${games} 局）\n`);
  console.log('| 规则 | p50 | p75 | p90 | 目标 | 达标率 |');
  console.log('| --- | --- | --- | --- | --- | --- |');
  const rng = new Rng(21);
  for (const rule of WEEKLY_RULES) {
    const cfg = rule.apply({ ...timedCfg });
    const scores: number[] = [];
    for (let seed = 1; seed <= games; seed++) {
      const engine = new PopEngine(cfg, seed * 6151);
      scores.push(playOne(engine, 'random', rng).score);
    }
    scores.sort((a, b) => a - b);
    const target = rule.target;
    const rate = (100 * scores.filter((score) => score >= target).length) / games;
    console.log(
      `| ${rule.name} | ${percentile(scores, 0.5)} | ${percentile(scores, 0.75)} | ` +
      `${percentile(scores, 0.9)} | ${target.toLocaleString()} | ${fmt(rate, 0)}% |`,
    );
  }
}

printWeeklyCalibration();

/** 解压玩法抽样：用简单策略跑一局，验证模式能推进、有得分、能结束 */
function playArcade(
  info: ModeInfo,
  seed: number,
): { taps: number; score: number; seconds: number; ending: string; sheets: number; fastest: number } {
  const cfg = { ...DEFAULT_CONFIG, timeLimit: info.timeLimit };
  const mode = createArcadeMode(info.id, cfg, seed)!;
  const rng = new Rng(seed * 31 + 7);
  // 泡泡纸是按住拖动连续捏，步长按更快的拖动节奏估算
  const step = info.id === 'wrap' ? 0.12 : info.id === 'shooter' ? 0.8 : 0.5;
  const maxTaps = 1200;
  let taps = 0;
  let seconds = 0;

  while (!mode.over && taps < maxTaps) {
    // 每步先推进模式自己的计时，再操作，和游戏循环保持一致
    mode.update(step);
    seconds += step;
    if (mode.over) break;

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
  }

  const wrap = info.id === 'wrap' ? (mode as WrapMode) : null;
  const ending = mode.over ? mode.resultTitle : '采样结束';
  return {
    taps,
    score: mode.score,
    seconds,
    ending,
    sheets: wrap?.sheets ?? 0,
    fastest: wrap?.fastestSheet ?? 0,
  };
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

function printArcade(): { sheets: number; fastest: number } {
  console.log('\n### 解压玩法抽样（简单策略，200 局/行）\n');
  console.log('| 模式 | 操作次数 | 时长 | 得分 均值 | 得分 中位 | 张数 均值 | 最快一张 | 结束 |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- |');
  const infoList = MODES.filter((mode) => mode.kind === 'arcade');
  let wrapSheets = 0;
  let wrapFastest = 0;
  for (const info of infoList) {
    const records = Array.from({ length: 200 }, (_, i) => playArcade(info, i + 1));
    const avg = (pick: (r: (typeof records)[number]) => number) =>
      records.reduce((sum, record) => sum + pick(record), 0) / records.length;
    const scores = records.map((r) => r.score).sort((a, b) => a - b);
    const wrapRow = info.id === 'wrap';
    const sheetsText = wrapRow ? fmt(avg((r) => r.sheets)) : '—';
    const fastestText = wrapRow ? `${fmt(avg((r) => r.fastest))}s` : '—';
    if (wrapRow) {
      wrapSheets = avg((r) => r.sheets);
      wrapFastest = avg((r) => r.fastest);
    }
    console.log(
      `| ${info.name} | ${fmt(avg((r) => r.taps))} | ${fmt(avg((r) => r.seconds))} 秒 | ` +
      `${fmt(avg((r) => r.score), 0)} | ${percentile(scores, 0.5)} | ${sheetsText} | ${fastestText} | ` +
      `${pct(records.filter((r) => r.ending === '时间到').length, records.length)} 时间到 / ` +
      `${pct(records.filter((r) => r.ending === '棋盘满了').length, records.length)} 棋盘满 / ` +
      `${pct(records.filter((r) => r.ending === '冲刺结束').length, records.length)} 冲刺 / ` +
      `${pct(records.filter((r) => r.ending === '采样结束').length, records.length)} 采样 |`,
    );
  }
  return { sheets: wrapSheets, fastest: wrapFastest };
}

const wrapSummary = printArcade();

console.log('\n### 验收参考（贪心策略，本轮数值）');
console.log(
  `- 幕内大招：总 ${fmt(greedySummary.overdriveAvg, 2)} 次/局` +
  `（每幕 ${greedySummary.overdrivePerAct.map((value) => fmt(value, 2)).join(' / ')}，目标接近 1 / 1 / 1）`,
);
console.log(
  `- 狂热覆盖：${fmt(greedySummary.frenzyShare)}%` +
  `（每幕大招后 ${timedCfg.frenzyDuration} 秒，目标 25%–40%）`,
);
console.log(`- 单局时长：${fmt(greedySummary.secondsAvg)} 秒（目标 110–150 秒）`);
console.log(
  `- 三幕得分占比：${greedySummary.actShare.map((value) => `${fmt(value, 0)}%`).join(' / ')}` +
  `（贪心）/ ${randomSummary.actShare.map((value) => `${fmt(value, 0)}%`).join(' / ')}（随机）` +
  `，目标约 30% / 32% / 38%（第三幕 35%–50%，补时按普通倍率结算）`,
);
// 逐幕得分速率：第二幕必须不低于第一幕，否则玩家会觉得「更难但更慢」
const rateOf = (s: Summary): [number, number, number] => {
  const span = s.secondsAvg / 3;
  return s.actShare.map((share, i) => (share / 100) * s.scoreAvg / Math.max(1, span)) as
    [number, number, number];
};
for (const [name, s] of [['贪心', greedySummary], ['随机', randomSummary]] as const) {
  const rate = rateOf(s);
  const grow = rate[1] >= rate[0];
  console.log(
    `- 每幕得分速率（${name}，分/秒）：${rate.map((value) => fmt(value, 2)).join(' / ')}` +
    ` → 第二幕${grow ? '≥' : '<'}第一幕${grow ? '（通过）' : '（不通过：这一幕在降速）'}`,
  );
}
console.log(`- big 任务等待 p90：${greedySummary.bigWaitP90} 步`);

// 大招保底：把能量上限调高到无法靠充能触发，验证换幕时仍会自动补发
const fallback = simulate(
  { name: '大招保底', cfg: { ...timedCfg, energyMax: 5000 } },
  'greedy',
  60,
);
console.log(
  `- 大招保底（能量上限 5000，无法靠充能触发）：每幕 ` +
  `${fallback.overdrivePerAct.map((value) => fmt(value, 2)).join(' / ')} 次/局`,
);
console.log(
  `- 泡泡纸：${fmt(wrapSummary.sheets)} 张/局，最快一张 ${fmt(wrapSummary.fastest)} 秒` +
  `（60 秒冲刺，捏满一张自动换纸）`,
);
