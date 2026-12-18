import {
  _decorator,
  Component,
  Game,
  Node,
  ResolutionPolicy,
  Sprite,
  UIOpacity,
  Vec3,
  Widget,
  game,
  sys,
  tween,
  view,
} from 'cc';
import { ArcadeMode, ArcadeTurn, createArcadeMode } from '../core/arcade';
import type { MergeMode, ShooterMode, WrapMode, WrapSpecial } from '../core/arcade';
import { ComboTracker, comboPitchLevel, comboScoreMultiplier, TIMED_COMBO_WINDOW } from '../core/combo';
import { DEFAULT_CONFIG, GameMode, TimedAct, isPopMode, modeInfo, timedActAt } from '../core/config';
import { PopEngine } from '../core/engine';
import {
  Modifier,
  applyModifier,
  dailyModifier,
  modifiersForMode,
  pickModifierChoices,
} from '../core/modifiers';
import { QuestTracker, grantQuestTimeBonus } from '../core/quests';
import {
  DailyGoal,
  DailyState,
  STREAK_REWARD_DAYS,
  claimStreakReward,
  dailyChallenge,
  dailyGoals,
  dailyStars,
  nextDailyReward,
  parseDailyState,
  recordDailyResult,
  serializeDailyState,
  shiftDateKey,
  streakRewardReady,
  todayProgress,
} from '../core/daily';
import {
  ACHIEVEMENTS,
  ACHIEVEMENT_COUNT,
  AchievementState,
  RunSummary,
  parseAchievementState,
  recordAchievementRun,
  serializeAchievementState,
} from '../core/achievements';
import {
  ThemeState,
  parseThemeState,
  selectTheme,
  serializeThemeState,
  themeById,
  unlockTheme,
} from '../core/themes';
import {
  WeeklyState,
  parseWeeklyState,
  recordWeeklyResult,
  serializeWeeklyState,
  weeklyChallenge,
  weeklyConfig,
} from '../core/weekly';
import { masteryOf } from '../core/progress';
import { ArtSet, loadArt } from './Art';
import { BoardView } from './BoardView';
import { FxLayer } from './FxLayer';
import { Haptics } from './Haptics';
import { Hud } from './Hud';
import type { AchievementItem, AchievementView, ResultStat, ResultView } from './Hud';
import { Sfx } from './Sfx';
import { TurnAnimator } from './TurnAnimator';
import { ACCENT, INK_SOFT, createGlassPanel, createSprite, createStretched } from './ui';

const { ccclass } = _decorator;

/** 设计分辨率：宽度固定为 750，高度随屏幕比例变化，750×1334 是 9:16 的基准 */
const DESIGN_WIDTH = 750;
const DESIGN_HEIGHT = 1334;
/** 顶栏和底栏各占的高度，棋盘放在两者之间 */
const TOP_BAR = 190;
const BOTTOM_BAR = 160;

const KEY_SOUND = 'pop.sound';
const KEY_HAPTIC = 'pop.haptic';
/** 每个模式各自记录首次引导是否看过，避免只看过一个模式就错过其他玩法 */
const KEY_GUIDE_PREFIX = 'pop.guide.';
const GUIDE_MODES: readonly GameMode[] = ['timed', 'wrap', 'merge', 'shooter'];
const KEY_BEST_PREFIX = 'pop.best.';
const KEY_PLAYS_PREFIX = 'pop.plays.';
const KEY_DAILY = 'pop.daily.v1';
/** 成就、主题与每周挑战各自独立存档，互不影响 */
const KEY_ACHIEVEMENTS = 'pop.ach.v1';
const KEY_THEMES = 'pop.themes.v1';
const KEY_WEEKLY = 'pop.weekly.v1';
/** 泡泡纸的最佳战绩：最快一张、最多张数 */
const KEY_WRAP_FASTEST = 'pop.wrap.fastest';
const KEY_WRAP_SHEETS = 'pop.wrap.sheets';
const NO_SPECIALS: ReadonlyMap<number, WrapSpecial> = new Map();

/** 读取开关，默认开启；存储不可用时也不影响启动 */
function readToggle(key: string): boolean {
  try {
    return sys.localStorage.getItem(key) !== '0';
  } catch {
    return true;
  }
}

function saveToggle(key: string, on: boolean): void {
  try {
    sys.localStorage.setItem(key, on ? '1' : '0');
  } catch {
    // 存储失败时只影响下次启动的记忆，不影响本次开关
  }
}

/** 读取一次性标记（例如首次引导是否已经看过） */
function readFlag(key: string): boolean {
  try {
    return sys.localStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

function saveFlag(key: string): void {
  try {
    sys.localStorage.setItem(key, '1');
  } catch {
    // 存储失败只会导致下次再引导一次
  }
}

/** 读取某个模式的最高分；存储不可用或数据异常时按 0 处理 */
function readBest(mode: GameMode): number {
  try {
    const raw = sys.localStorage.getItem(KEY_BEST_PREFIX + mode);
    const value = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/** 读取某个模式的累计游玩次数；用于菜单精通等级 */
function readPlays(mode: GameMode): number {
  try {
    const raw = sys.localStorage.getItem(KEY_PLAYS_PREFIX + mode);
    const value = raw === null ? 0 : Number.parseInt(raw, 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function savePlays(mode: GameMode, plays: number): void {
  try {
    sys.localStorage.setItem(KEY_PLAYS_PREFIX + mode, String(plays));
  } catch {
    // 存储失败只影响菜单统计，不阻断结算
  }
}

/** 读取每日挑战存档；损坏或不可用时当作从未参与 */
function readDailyState(): DailyState {
  try {
    return parseDailyState(sys.localStorage.getItem(KEY_DAILY));
  } catch {
    return parseDailyState(null);
  }
}

/** 读取成就存档；坏数据回退成空档，不影响启动 */
function readAchievements(): AchievementState {
  try {
    return parseAchievementState(sys.localStorage.getItem(KEY_ACHIEVEMENTS));
  } catch {
    return parseAchievementState(null);
  }
}

/** 读取主题存档；未解锁任何奖励时只有默认绯红 */
function readThemes(): ThemeState {
  try {
    return parseThemeState(sys.localStorage.getItem(KEY_THEMES));
  } catch {
    return parseThemeState(null);
  }
}

/** 读取每周挑战存档；跨周后由 recordWeeklyResult 自动重置 */
function readWeekly(): WeeklyState {
  try {
    return parseWeeklyState(sys.localStorage.getItem(KEY_WEEKLY));
  } catch {
    return parseWeeklyState(null);
  }
}

/** 统一写存档文本；存储不可用时只丢记忆，不影响本局 */
function saveText(key: string, text: string): void {
  try {
    sys.localStorage.setItem(key, text);
  } catch {
    // 隐私模式或容量不足时静默降级
  }
}

function saveBest(mode: GameMode, score: number): void {
  try {
    sys.localStorage.setItem(KEY_BEST_PREFIX + mode, String(score));
  } catch {
    // 存储失败不阻断结算
  }
}

/** 读取一个数值型战绩（秒数或张数）；缺失或异常时按 0 处理 */
function readNumber(key: string, fallback = 0): number {
  try {
    const raw = sys.localStorage.getItem(key);
    const value = raw === null ? fallback : Number.parseFloat(raw);
    return Number.isFinite(value) && value > 0 ? value : fallback;
  } catch {
    return fallback;
  }
}

function saveNumber(key: string, value: number): void {
  try {
    sys.localStorage.setItem(key, String(value));
  } catch {
    // 存储失败只影响下次菜单展示
  }
}

/** 游戏入口：搭建界面，把逻辑引擎和显示连起来 */
@ccclass('GameApp')
export class GameApp extends Component {
  private engine: PopEngine | null = null;
  private arcade: ArcadeMode | null = null;
  private board: BoardView | null = null;
  private hud: Hud | null = null;
  private animator: TurnAnimator | null = null;
  private fx: FxLayer | null = null;
  private sfx: Sfx | null = null;
  private readonly haptics = new Haptics();
  /** 正在播放一个回合的动画 */
  private busy = false;
  /** 入场动画期间锁定计时和输入，播完才开始本局 */
  private introLocked = false;
  /** 动画期间缓存的一次点击，播完立刻补上，避免连点被吞 */
  private queuedTap = -1;
  /** 菜单打开期间产生的结算，等菜单关闭后再展示 */
  private pendingResult: ResultView | null = null;
  /** 即时反馈玩法的震动节流时间戳 */
  private lastInstantHaptic = 0;
  /** 当前玩法模式 */
  private mode: GameMode = 'timed';
  /** 单局剩余时间（秒），仅限时模式使用 */
  private remaining = 0;
  /** 当前模式的最高分 */
  private best = 0;
  /** 本局是否已经弹出结算，防止 update 每帧重复触发 */
  private finished = false;
  /** 每开一局加一，用来作废上一局还没播完的动画 */
  private session = 0;
  private soundOn = true;
  private hapticOn = true;
  /** 限时模式专用：动画结束后才开始计连击窗口 */
  private readonly timedCombo = new ComboTracker(TIMED_COMBO_WINDOW);
  private quests = new QuestTracker();
  /** 本局已经通过任务累计加时的秒数，用于总上限 */
  private questBonusGranted = 0;
  /** 是否正在玩今日挑战；它复用限时模式，但使用当天固定种子 */
  private daily = false;
  private dailyState: DailyState = readDailyState();
  /** 是否正在玩本周挑战；固定种子 + 本周特殊规则，与每日挑战互斥 */
  private weekly = false;
  private weeklyState: WeeklyState = readWeekly();
  /** 成就与主题全部本地保存，不依赖服务器 */
  private achievementState: AchievementState = readAchievements();
  private themeState: ThemeState = readThemes();
  /** 本局选中的词条；null 表示未选（首次搭建界面时的占位局） */
  private modifier: Modifier | null = null;
  /** 限时模式当前幕，驱动颜色数、得分倍率与特殊泡泡 */
  private act: TimedAct | null = null;
  /** 限时模式已进行的秒数，用作三幕节奏的时间轴 */
  private elapsed = 0;
  /** 等待玩家选完词条再开始的模式 */
  private pendingMode: { mode: GameMode; daily: boolean } | null = null;
  /** 上一幕结束时挂起的幕内大招（等当前演出播完再补发） */
  private pendingUltimate: 1 | 2 | 3 | null = null;
  /** 本局连击倍率上限，随词条变化 */
  private comboMax = DEFAULT_CONFIG.comboBonusMax;
  /** 切到后台时暂停计时，避免回来直接少一大截时间 */
  private hidden = false;
  /** 各模式首次进入的手势引导是否已经看过 */
  private readonly guideSeen = new Set<GameMode>(
    GUIDE_MODES.filter((mode) => readFlag(KEY_GUIDE_PREFIX + mode)),
  );
  /** 首次搭建界面时先不弹引导，等玩家从选择页进入游戏再弹 */
  private initializing = true;

  onLoad(): void {
    view.setDesignResolutionSize(DESIGN_WIDTH, DESIGN_HEIGHT, ResolutionPolicy.FIXED_WIDTH);
    game.on(Game.EVENT_HIDE, this.handleHide, this);
    game.on(Game.EVENT_SHOW, this.handleShow, this);
    const sfx = new Sfx(this.node);
    this.sfx = sfx;
    this.soundOn = readToggle(KEY_SOUND);
    this.hapticOn = readToggle(KEY_HAPTIC);
    sfx.enabled = this.soundOn;
    this.haptics.enabled = this.hapticOn;
    void sfx.load();
    loadArt().then((art) => this.setup(art, sfx));
  }

  onDestroy(): void {
    game.off(Game.EVENT_HIDE, this.handleHide, this);
    game.off(Game.EVENT_SHOW, this.handleShow, this);
  }

  private handleHide(): void {
    this.hidden = true;
    this.sfx?.suspend();
  }

  private handleShow(): void {
    this.hidden = false;
    this.queuedTap = -1;
  }

  private setup(art: ArtSet, sfx: Sfx): void {
    const root = this.node;

    const background = createStretched('background', root);
    const bgSprite = background.addComponent(Sprite);
    bgSprite.sizeMode = Sprite.SizeMode.CUSTOM;
    bgSprite.spriteFrame = art.background;
    this.addAmbientBubbles(root, art);

    const side = Math.min(
      DESIGN_WIDTH - 60,
      view.getVisibleSize().height - TOP_BAR - BOTTOM_BAR,
    );
    const board = new BoardView(root, side, DEFAULT_CONFIG.rows, DEFAULT_CONFIG.cols, art);
    // 棋盘底下垫一层玻璃托盘，让泡泡和背景之间多一层空间
    if (art.panel) {
      const tray = createGlassPanel('board-tray', board.node, side + 26, side + 26, art.panel);
      tray.node.setSiblingIndex(0);
      tray.node.addComponent(UIOpacity).opacity = 175;
    }
    // 棋盘在顶栏和底栏之间垂直居中
    const widget = board.node.addComponent(Widget);
    widget.isAlignHorizontalCenter = true;
    widget.isAlignVerticalCenter = true;
    widget.horizontalCenter = 0;
    widget.verticalCenter = (TOP_BAR - BOTTOM_BAR) / 2;

    const hud = new Hud(root, art);
    const animator = new TurnAnimator(
      board,
      () => hud.setScore(this.engine?.score ?? 0),
      art,
      sfx,
      this.haptics,
    );
    animator.onOverdrive = () => {
      // 暴走瞬间把能量条充满并弹一下
      hud.flashOverdrive();
    };
    animator.onReshuffle = () => {
      const engine = this.engine;
      if (!engine) return;
      board.clear();
      board.sync(engine.board, true);
    };

    this.board = board;
    this.hud = hud;
    this.animator = animator;

    hud.setAudioSettings(this.soundOn, this.hapticOn);
    // 收藏主题只改 HUD 强调色，不新增美术资源
    hud.setAccent(themeById(this.themeState.selected).accent);
    hud.onToggleSound = (on) => {
      this.soundOn = on;
      sfx.enabled = on;
      saveToggle(KEY_SOUND, on);
    };
    hud.onToggleHaptic = (on) => {
      this.hapticOn = on;
      this.haptics.enabled = on;
      saveToggle(KEY_HAPTIC, on);
    };
    this.fx = new FxLayer(board.node, art);
    board.onCellTap = (index) => void this.handleTap(index);
    board.onCellDrag = (index) => void this.handleTap(index);
    board.onCellAim = (index) => this.updateAim(index);
    hud.onRestart = () => {
      sfx.play('button', 0.6);
      this.haptics.vibrate('light');
      // 重新开始时沿用当前挑战状态：每日/每周挑战继续用同一个固定种子
      this.newGame(this.mode, this.daily, this.weekly);
    };
    hud.onModeChange = (mode) => {
      sfx.play('button', 0.6);
      this.haptics.vibrate('light');
      this.newGame(mode, false, false);
    };
    hud.onDaily = () => {
      sfx.play('button', 0.6);
      this.haptics.vibrate('medium');
      this.newGame('timed', true, false);
    };
    hud.onWeekly = () => {
      sfx.play('button', 0.6);
      this.haptics.vibrate('medium');
      this.newGame('timed', false, true);
    };
    hud.onAchievements = () => {
      sfx.play('button', 0.6);
      this.openAchievements();
    };
    hud.dailySummary = () => this.dailySummary();
    hud.dailyGoalList = () => this.currentDailyGoals();
    hud.weeklySummary = () => this.weeklySummary();
    hud.modeSummary = (mode) => this.modeSummary(mode);
    hud.onMenuOpen = () => {
      // 菜单打开后不再回放入场/动画期间缓存的点击
      this.queuedTap = -1;
      this.board?.clearAim();
      this.hud?.hideGuide();
    };
    this.newGame();
    // 进入小游戏先展示玩法选择页
    hud.openMenu(false);
    this.initializing = false;
  }

  /** 新开一局：普通模式先选词条，每日/每周挑战使用固定种子与固定规则 */
  private newGame(mode: GameMode = this.mode, daily = this.daily, weekly = this.weekly): void {
    if (!this.board || !this.hud) return;
    this.session++;
    this.busy = true;
    this.introLocked = true;
    this.queuedTap = -1;
    this.pendingResult = null;
    this.finished = false;
    this.mode = mode;
    this.daily = mode === 'timed' && daily;
    // 每日与每周互斥：同一天先选了每日挑战时，每周挑战让位
    this.weekly = mode === 'timed' && weekly && !this.daily;
    this.timedCombo.reset();
    this.quests.reset();
    this.questBonusGranted = 0;
    this.hud.hideMenu();
    this.hud.hideGameOver();
    this.hud.hideRestartConfirm();
    this.hud.hideCombo();
    this.hud.hideGuide();
    this.hud.hideModifierChoices();
    this.board.clearAim();
    this.pendingMode = { mode, daily: this.daily };

    // 首次搭建界面时的占位局不弹选择，等玩家从玩法选择页进入具体模式再弹
    if (this.initializing) {
      this.startGame(mode, this.daily, null);
      return;
    }
    if (this.daily) {
      this.startGame(mode, true, dailyModifier(dailyChallenge().key));
      return;
    }
    // 每周挑战由本周规则替代词条，直接开局
    if (this.weekly) {
      this.pendingMode = null;
      this.startGame(mode, false, null);
      return;
    }
    const choices = pickModifierChoices(
      (Date.now() ^ (this.session * 2654435761)) >>> 0,
      3,
      modifiersForMode(mode),
    );
    this.hud.showModifierChoices(choices, (mod) => {
      const pending = this.pendingMode;
      if (!pending) return;
      this.pendingMode = null;
      this.startGame(pending.mode, pending.daily, mod);
    });
  }

  /** 选完词条后真正开局：把词条折算进配置并创建引擎/解压玩法 */
  private startGame(mode: GameMode, daily: boolean, mod: Modifier | null): void {
    const { board, hud } = this;
    if (!board || !hud) return;
    this.busy = true;
    this.introLocked = true;
    this.queuedTap = -1;
    this.finished = false;
    this.modifier = mod;
    this.act = null;
    this.elapsed = 0;
    this.pendingUltimate = null;
    hud.hideModifierChoices();

    const info = modeInfo(mode);
    // 每周挑战用本周规则覆盖默认配置，其余模式按词条折算
    const cfg = this.weekly
      ? weeklyConfig()
      : applyModifier({ ...DEFAULT_CONFIG, timeLimit: info.timeLimit }, mod);
    this.comboMax = cfg.comboBonusMax;

    if (isPopMode(mode)) {
      this.arcade = null;
      const seed = this.daily
        ? dailyChallenge().seed
        : this.weekly
          ? weeklyChallenge().seed
          : Date.now() >>> 0;
      this.engine = new PopEngine(cfg, seed, mod);
      this.act = timedActAt(0, cfg.colors, cfg.timeLimit);
      this.engine.setAct(this.act);
      hud.setEnergyVisible(true);
      hud.setEnergy(this.engine.energy, this.engine.cfg.energyMax);
      hud.showQuest(this.quests.current, 0);
      hud.setShooterQueue([]);
      hud.setFrenzy(0);
    } else {
      this.engine = null;
      this.arcade = createArcadeMode(mode, cfg, Date.now() >>> 0, mod);
      hud.setEnergyVisible(false);
      hud.setEnergy(0, 1);
      hud.hideQuest();
      hud.setFrenzy(0);
      hud.setShooterQueue(mode === 'shooter' ? (this.arcade as ShooterMode).nextColors(3) : []);
    }

    this.remaining = isPopMode(mode) ? cfg.timeLimit : info.timeLimit;
    if (this.daily) {
      this.best = todayProgress(this.dailyState, dailyChallenge().key).best;
    } else if (this.weekly) {
      const key = weeklyChallenge().key;
      this.best = this.weeklyState.key === key ? this.weeklyState.best : 0;
    } else {
      this.best = readBest(mode);
    }
    hud.setDaily(this.daily);
    hud.setWeekly(this.weekly);
    hud.setMode(mode);
    hud.setScore(0);
    hud.setBest(this.best);
    this.refreshStatus();
    board.clear();
    board.highlight([]);
    board.setDragMode(mode === 'wrap');
    board.setSpecials(NO_SPECIALS);
    const state = this.engine ? this.engine.board : this.arcade!.board;
    board.sync(state, true);
    if (this.weekly) {
      const challenge = weeklyChallenge();
      hud.showBanner(`${challenge.rule.name} · ${challenge.rule.desc}`);
    } else if (mod) {
      hud.showBanner(`${mod.name} · ${mod.desc}`);
    }

    const session = this.session;
    const introDuration = board.introDuration;
    this.scheduleOnce(() => {
      if (session === this.session) {
        this.busy = false;
        this.introLocked = false;
        // 入场期间的误触不带到第一个回合
        this.queuedTap = -1;
      }
    }, introDuration);
    if (!this.initializing) this.maybeShowGuide();
  }

  /** 顶部状态：消除模式显示幕次与倒计时，解压玩法用各自的模式文本 */
  private refreshStatus(): void {
    const { hud, arcade, act } = this;
    if (!hud) return;
    if (arcade) {
      const status = arcade.status();
      hud.setStatus(status.text, status.danger);
      return;
    }
    const prefix = act ? `${act.short} · ` : '';
    hud.setStatus(`${prefix}${Math.max(0, Math.ceil(this.remaining))}s`, this.remaining <= 10);
  }

  /** 按已进行时间推进三幕；换幕时补发上一幕大招并更新引擎参数 */
  private syncAct(): void {
    const { engine, hud } = this;
    if (!engine || !hud) return;
    // 时间延长类词条会等比放宽三幕，保持每幕时长接近；补时阶段单独成一档
    const next = timedActAt(this.elapsed, engine.cfg.colors, engine.cfg.timeLimit);
    const keyOf = (act: TimedAct): string => `${act.index}${act.overtime ? 'o' : ''}`;
    if (this.act && keyOf(this.act) === keyOf(next)) return;

    // 上一幕结束时能量还没满：记下来，等当前演出结束后补一发幕内大招
    if (this.act) this.pendingUltimate = this.act.index;

    this.act = next;
    engine.setAct(next);
    hud.setEnergy(engine.energy, engine.cfg.energyMax);
    hud.showBanner(`${next.name} · ${next.hint}`);
    this.sfx?.play('chain', 0.9);
    this.haptics.vibrate('medium');
    this.refreshStatus();
  }

  /** 补发上一幕的幕内大招 */
  private flushPendingUltimate(): void {
    const actIndex = this.pendingUltimate;
    this.pendingUltimate = null;
    if (actIndex === null) return;
    this.triggerActUltimate(actIndex);
  }

  /** 幕内大招：清屏、结算分数，并在 HUD 与音效上明确这是本幕的计划内大招 */
  private triggerActUltimate(actIndex: 1 | 2 | 3): void {
    const { engine, hud, board } = this;
    if (!engine || !hud) return;
    const forced = engine.forceOverdrive(actIndex);
    if (!forced) return;
    hud.showBanner(`第${actIndex}幕 幕内大招！`);
    hud.setEnergy(0, engine.cfg.energyMax);
    hud.setScore(engine.score);
    hud.showFrenzyStart(engine.cfg.frenzyDuration, `第${actIndex}幕大招`);
    board?.sync(engine.board, true);
    board?.setSpecials(engine.specials());
    this.fx?.overdriveBurst(new Vec3(0, 0, 0));
    this.fx?.shake(14);
    this.fx?.floatText(new Vec3(0, 0, 0), '幕内大招！', 56, ACCENT);
    this.sfx?.play('super');
    this.haptics.vibrate('heavy');
  }

  /** 倒计时按真实时间流逝，动画期间也不停表；选择页和结算期间暂停 */
  update(dt: number): void {
    const { engine, hud, arcade } = this;
    if (!hud) return;
    // 切到后台时完全不推进计时，回来后也不会被一帧的大 dt 吃掉时间
    if (this.hidden) return;
    if (hud.menuOpen) {
      this.queuedTap = -1;
      return;
    }
    if (hud.confirmOpen) {
      this.queuedTap = -1;
      return;
    }
    // 选词条期间暂停计时与玩法，选完才真正开始
    if (hud.modifierOpen) {
      this.queuedTap = -1;
      return;
    }
    if (this.pendingResult) {
      this.flushPendingResult();
      return;
    }
    // 入场动画期间输入锁着，计时也不应该先跑
    if (this.introLocked) return;
    // 首次引导还没消失时先不开始计时，让新玩家看完再玩
    if (hud.guideOpen) {
      this.queuedTap = -1;
      return;
    }

    // 一帧最多推进 0.1 秒，避免卡顿或回前台时瞬间掉大量时间
    const step = Math.min(dt, 0.1);

    if (arcade) {
      if (!arcade.over) {
        arcade.update(step);
        // 泡泡纸的凹坑回弹由逻辑层计时，这里把新泡泡用快速弹入补到棋盘上
        if (this.mode === 'wrap' && this.board) {
          this.board.sync(arcade.board, true, true);
          this.board.setSpecials(arcade.specials?.() ?? NO_SPECIALS);
        }
        // 动画期间分数等演出结束再跳，倒计时保持实时
        if (!this.busy) hud.setScore(arcade.score);
        this.refreshStatus();
      }
      // 60 秒冲刺结束（泡泡纸不再因为捏完一张而结束）
      if (arcade.over) this.finishArcade();
      return;
    }

    if (!engine || engine.isOver) return;

    // 换幕时挂起的补发大招：等动画结束再放，避免和上一回合的演出打架
    if (!this.busy && this.pendingUltimate !== null) this.flushPendingUltimate();

    // 三幕按真实进行时间推进（任务加时进入补时，补时不再双倍）
    this.elapsed += step;
    this.syncAct();

    // 狂热时间只算玩家可操作的时间，动画演出期间冻结，避免大招被动画吃掉
    if (!this.busy) {
      engine.update(step);
      if (engine.frenzyLeft > 0) {
        hud.setFrenzy(engine.frenzyLeft);
      } else if (hud.frenzyVisible) {
        hud.setFrenzy(0);
      }
    }

    this.remaining = Math.max(0, this.remaining - step);
    this.refreshStatus();
    // 动画期间先不结束：这一回合的任务可能奖励加时，等结算后再判断
    if (this.remaining <= 0 && !this.busy) {
      // 第三幕结束仍未蓄满能量时，结算前补一发幕内大招
      this.flushPendingUltimate();
      engine.endRun('time');
      this.showRunResult(engine.score, `本局消除 ${engine.totalPopped} 个`, '时间到');
    }
  }

  private async handleTap(index: number): Promise<void> {
    const { engine, arcade, board, hud, animator } = this;
    if (!board || !hud || !animator) return;
    // 菜单或重开确认框打开时暂停玩法，任何点击都不进入游戏
    if (hud.menuOpen || hud.confirmOpen) return;
    // 动画期间统一缓存最后一次点击，合成/射击与限时模式共用同一套补打逻辑
    if (this.busy) {
      if (!this.introLocked) this.queuedTap = index;
      return;
    }
    if (this.mode === 'timed' && this.remaining <= 0) return;

    if (arcade) {
      if (arcade.over) return;
      this.board?.clearAim();
      const turn = arcade.tap(index);
      if (!turn) {
        // 泡泡纸拖过凹坑是正常情况，不发声也不震动
        if (this.mode !== 'wrap') {
          this.sfx?.play('tap', 0.3);
          this.haptics.vibrate('light');
          board.highlight(arcade.selection?.() ?? []);
        }
        // 射击无落点会直接把棋盘判满，这里立即结算，不依赖下一帧
        if (arcade.over) this.finishArcade();
        return;
      }
      board.highlight([]);
      this.dismissGuide();
      if (arcade.id === 'shooter') {
        hud.setShooterQueue((arcade as ShooterMode).nextColors(3));
      }
      const didPop = turn.popped.length > 0 || (turn.dropped?.length ?? 0) > 0;
      const combo = turn.combo ?? 1;
      if (didPop) {
        hud.showCombo(combo, comboScoreMultiplier(combo, this.comboMax));
      }
      await this.playArcadeTurn(turn, combo);
      return;
    }

    if (!engine || engine.isOver) return;

    const session = this.session;
    const cols = engine.cfg.cols;
    const row = Math.floor(index / cols);
    const col = index % cols;

    this.dismissGuide();
    // 连击从本次回合动画开始前计一次；窗口在动画结束后才重新计时
    const combo = this.timedCombo.hit(this.now());
    const multiplier = comboScoreMultiplier(combo, engine.cfg.comboBonusMax);
    // 刚触发暴走的这一回合仍按普通倍率结算，下一回合才享受狂热双倍
    const result = engine.tap(row, col, multiplier);
    if (!result) {
      // 无效点击撤销本次连击计数，且不改变上一次有效消除的时间
      this.timedCombo.undoHit();
      this.sfx?.play('tap', 0.3);
      this.haptics.vibrate('light');
      board.refuse(index);
      return;
    }

    hud.showCombo(combo, multiplier, TIMED_COMBO_WINDOW - 0.7);
    this.sfx?.play('tap', 0.5);
    this.sfx?.playCombo(comboPitchLevel(combo), 0.35);
    this.busy = true;
    await animator.play(result, () => session !== this.session, combo);
    if (session !== this.session) return;
    this.busy = false;
    this.timedCombo.refresh(this.now());
    hud.setEnergy(engine.energy, engine.cfg.energyMax);
    // 第三幕刷出的特殊泡泡跟着棋盘一起刷新标记
    board.setSpecials(engine.specials());

    // 即时任务：只统计限时模式，完成后按低时间门槛和总上限加时并更新下一个目标
    const completed = this.quests.record({
      popped: result.popped,
      chains: result.chains,
      initialGroup: result.initialGroup,
    });
    for (const quest of completed) {
      const bonus = grantQuestTimeBonus(
        this.remaining,
        quest.timeBonus,
        this.questBonusGranted,
        engine.cfg.questBonusThreshold,
        engine.cfg.questBonusCap,
      );
      this.remaining += bonus.seconds;
      this.questBonusGranted = bonus.granted;
      engine.score += quest.scoreBonus;
      hud.showQuestComplete(bonus.seconds, quest.scoreBonus);
      this.sfx?.play('chain', 0.9);
      this.haptics.vibrate('medium');
    }
    hud.showQuest(this.quests.current, this.maxGroupSize());
    hud.setScore(engine.score);
    if (result.overdrive) {
      hud.showFrenzyStart(
        engine.cfg.frenzyDuration,
        `第${this.act?.index ?? 1}幕大招`,
      );
    }
    this.refreshStatus();

    // 无棋可走优先按「结束」处理；否则检查动画期间耗尽的时间是否被任务加时救回
    if (engine.isOver || this.remaining <= 0) {
      if (!engine.isOver) engine.endRun('time');
      this.queuedTap = -1;
      this.showRunResult(
        engine.score,
        `本局消除 ${engine.totalPopped} 个`,
        engine.endReason === 'dead' ? '无棋可走' : '时间到',
      );
      return;
    }

    // 任务加时可能把已经到 0 的时间拉回来：本局继续，不弹结算
    // 演出期间如果打开了菜单，丢弃缓存点击，避免菜单背后继续操作
    if (hud.menuOpen || hud.confirmOpen) {
      this.queuedTap = -1;
      return;
    }
    this.pumpQueuedTap();
  }

  /** 补打动画期间缓存的最后一次点击；限时、合成、射击共用 */
  private pumpQueuedTap(): void {
    const { hud } = this;
    if (this.finished || this.busy || !hud || hud.menuOpen || hud.confirmOpen || hud.modifierOpen) {
      this.queuedTap = -1;
      return;
    }
    const next = this.queuedTap;
    this.queuedTap = -1;
    if (next >= 0) void this.handleTap(next);
  }

  /** 解压玩法统一播放：发射 → 消除 → 掉落 → 下补 → 同步 */
  private async playArcadeTurn(turn: ArcadeTurn, combo = 1): Promise<void> {
    const { board, hud, arcade } = this;
    if (!board || !hud || !arcade) return;
    if (turn.wrap) {
      this.playWrapTurn(turn, combo);
      return;
    }
    if (arcade.instant) {
      this.playInstantTurn(turn, combo);
      return;
    }
    const session = this.session;
    this.busy = true;
    board.highlight([]);

    if (turn.shot) {
      this.sfx?.play('tap', 0.4);
      this.haptics.vibrate('light');
      await board.shoot(turn.shot.color, turn.shot.to);
      if (session !== this.session) return;
    }

    if (turn.popped.length > 0) {
      const center = this.centroid(turn.popped);
      const strong = turn.popped.length >= 4;
      if (center && this.fx) {
        if (strong) {
          this.fx.rainbowBurst(center);
          this.fx.shake(8);
          this.sfx?.playCombo(comboPitchLevel(combo), 0.6);
          this.sfx?.play('super');
          this.haptics.vibrate('heavy');
        } else {
          this.fx.popBurst(center, turn.popped.length >= 2);
          this.sfx?.playCombo(comboPitchLevel(combo), 0.8);
          this.haptics.vibrate('light');
        }
        if (turn.gained > 0) {
          this.fx.floatText(center, `+${turn.gained}`, strong ? 46 : 34, INK_SOFT);
        }
      }
      await board.playPop(turn.popped);
      if (session !== this.session) return;
    }

    if (turn.dropped && turn.dropped.length > 0) {
      const center = this.centroid(turn.dropped);
      if (center && this.fx) {
        this.fx.floatText(center, `掉落 ${turn.dropped.length} 个`, 34, INK_SOFT);
      }
      await board.drop(turn.dropped);
      if (session !== this.session) return;
    }

    if (turn.fall.length > 0) await board.playFall(turn.fall);
    if (session !== this.session) return;
    board.sync(arcade.board, true);
    this.busy = false;
    hud.setScore(arcade.score);
    if (arcade.id === 'shooter') {
      hud.setShooterQueue((arcade as ShooterMode).nextColors(3));
    }
    this.refreshStatus();
    if (arcade.over) this.finishArcade();
    else this.pumpQueuedTap();
  }

  /** 无限泡泡纸：捏破留凹坑，下一帧由 sync 把回弹的新泡泡弹出来 */
  private playWrapTurn(turn: ArcadeTurn, combo: number): void {
    const { board, hud, arcade } = this;
    if (!board || !hud || !arcade || !turn.wrap) return;
    const info = turn.wrap;

    if (turn.popped.length > 0) {
      for (const index of turn.popped.slice(0, 18)) this.fx?.dent(board.localPositionOf(index));
      const center = this.centroid(turn.popped);
      if (center && this.fx) {
        if (info.special === 'rainbow') {
          this.fx.rainbowBurst(center);
          this.fx.shake(6);
        } else if (info.special) {
          this.fx.popBurst(center, true);
          this.fx.shake(4);
        } else {
          this.fx.popBurst(center, turn.popped.length >= 4);
        }
        if (info.special || turn.popped.length >= 4) {
          this.fx.floatText(center, `+${turn.gained}`, info.special ? 44 : 32, INK_SOFT);
        }
        if (info.combo >= 3 && info.combo % 5 === 0) this.fx.comboRipple(center, info.combo);
      }
      if (info.special) {
        this.sfx?.play('super');
        this.haptics.vibrate('heavy');
      } else {
        this.sfx?.playCombo(comboPitchLevel(combo), 0.5);
        const now = Date.now();
        if (now - this.lastInstantHaptic >= 120) {
          this.lastInstantHaptic = now;
          this.haptics.vibrate('light');
        }
      }
      board.instantPop(turn.popped);
      board.setSpecials(arcade.specials?.() ?? NO_SPECIALS);
    }

    hud.setScore(arcade.score);
    this.refreshStatus();

    if (info.sheetCleared) {
      const center = this.centroid(turn.popped);
      if (center && this.fx) {
        this.fx.rainbowBurst(center);
        this.fx.shake(10);
        this.fx.floatText(center, `第 ${info.sheetIndex} 张完成！`, 48, ACCENT);
      }
      // 捏满一张只庆祝并自动换纸，本局继续累计，直到 60 秒冲刺结束
      hud.showBanner(`第 ${info.sheetIndex} 张 · ${info.sheetTime.toFixed(1)} 秒 · 继续！`);
      this.sfx?.play('super');
      this.haptics.vibrate('heavy');
      // 清掉旧纸，下一帧 sync 会把新一张快速弹入
      board.clear();
      board.setSpecials(NO_SPECIALS);
    }
  }

  /** 即时反馈玩法：不锁输入、不播下落动画，补位泡泡直接刷新出来 */
  private playInstantTurn(turn: ArcadeTurn, combo = 1): void {
    const { board, hud, arcade } = this;
    if (!board || !hud || !arcade) return;
    if (turn.popped.length > 0) {
      const center = this.centroid(turn.popped);
      if (center && this.fx) {
        this.fx.popBurst(center, false);
        if (turn.gained > 0) this.fx.floatText(center, `+${turn.gained}`, 34, INK_SOFT);
      }
      this.sfx?.playCombo(comboPitchLevel(combo), 0.5);
      board.instantPop(turn.popped);
    }
    board.sync(arcade.board, false);
    hud.setScore(arcade.score);
    this.refreshStatus();
    const now = Date.now();
    if (now - this.lastInstantHaptic >= 120) {
      this.lastInstantHaptic = now;
      this.haptics.vibrate('light');
    }
    if (arcade.over) this.finishArcade();
  }

  private centroid(cells: number[]): Vec3 | null {
    if (!this.board || cells.length === 0) return null;
    const sum = new Vec3();
    for (const index of cells) sum.add(this.board.localPositionOf(index));
    return sum.multiplyScalar(1 / cells.length);
  }

  /** 连击使用的时间戳，统一用秒，和 ComboTracker 的窗口保持一致 */
  private now(): number {
    return Date.now() / 1000;
  }

  /** 第一次成功消除后收起当前模式的引导，之后该模式不再弹出 */
  private dismissGuide(): void {
    if (this.guideSeen.has(this.mode)) return;
    this.guideSeen.add(this.mode);
    saveFlag(KEY_GUIDE_PREFIX + this.mode);
    this.hud?.hideGuide();
  }

  private maybeShowGuide(): void {
    if (this.guideSeen.has(this.mode) || !this.hud || this.hud.menuOpen || this.hud.resultOpen) return;
    this.hud.showGuide(this.guideText(this.mode));
  }

  private guideText(mode: GameMode): string {
    switch (mode) {
      case 'wrap':
        return '按住拖动，连续捏破\n★ 星星：炸掉周围 3×3\n＋ 十字：炸掉上下左右\n● 彩虹：消掉全部同色';
      case 'merge':
        return '点两个相邻同级泡泡合成';
      case 'shooter':
        return '点上方空位发射泡泡';
      default:
        return '点 2 个以上同色泡泡';
    }
  }

  /** 泡泡射击瞄准：把点击格换算成实际落点，驱动棋盘虚线与颜色预览 */
  private updateAim(index: number): void {
    const { arcade, board, hud } = this;
    if (!arcade || arcade.id !== 'shooter' || !board) return;
    if (index < 0 || this.busy || this.finished || hud?.menuOpen || hud?.confirmOpen) {
      board.clearAim();
      return;
    }
    const shooter = arcade as ShooterMode;
    const landing = shooter.landingAt(index);
    if (landing < 0) {
      board.clearAim();
      return;
    }
    board.showAim(landing, shooter.nextColors(1)[0]);
  }

  /** 当前棋盘上最大的同色群，供 big 任务 HUD 显示 N/目标 */
  private maxGroupSize(): number {
    const engine = this.engine;
    if (!engine) return 0;
    const { rows, cols } = engine.cfg;
    let best = 0;
    for (let row = 0; row < rows; row++) {
      for (let col = 0; col < cols; col++) {
        if (engine.board.cells[row * cols + col] === 0) continue;
        const size = engine.groupAt(row, col).length;
        if (size > best) best = size;
      }
    }
    return best;
  }

  private finishArcade(): void {
    const { arcade, hud } = this;
    // 动画播放中先不结算，等这一回合播完再弹
    if (!arcade || !hud || this.busy || this.finished) return;
    this.queuedTap = -1;
    this.board?.clearAim();
    this.showRunResult(arcade.score, arcade.resultHint(), arcade.resultTitle);
  }

  /** 结算：更新并保存最高分，结算面板同时展示本局分数和最高分 */
  private showRunResult(score: number, hint: string, title: string): void {
    const { hud } = this;
    if (!hud || this.finished || this.pendingResult) return;

    // 完成一局后累加该模式游玩次数，菜单的精通等级据此计算
    savePlays(this.mode, readPlays(this.mode) + 1);
    this.queuedTap = -1;
    this.board?.clearAim();
    // 泡泡纸的「最快一张 / 最多张数」在结算时立即落盘，三项最佳成绩都能保留
    if (this.mode === 'wrap') this.saveWrapRecords();

    // 最高分在终局时立即落盘，避免玩家在菜单里直接切模式而丢记录
    let isNew = score > this.best;
    let stars = 0;
    let weeklyCleared = false;
    let reward = '';
    if (this.daily) {
      // 每日挑战只更新今天的最佳与星级，不污染普通限时模式的最高分
      const today = dailyChallenge();
      const goals = this.currentDailyGoals();
      const next = recordDailyResult(
        this.dailyState,
        today.key,
        shiftDateKey(today.key, -1),
        score,
        goals,
      );
      this.dailyState = next;
      // 结算展示本局星级；存档里的 todayStars 仍保留历史最高星
      stars = dailyStars(score, goals);
      isNew = score > this.best;
      this.best = todayProgress(next, today.key).best;
      saveText(KEY_DAILY, serializeDailyState(next));
    } else if (this.weekly) {
      // 每周挑战：目标达成后立即解锁本周奖励主题，并记录已领取
      const challenge = weeklyChallenge();
      const before = this.weeklyState.key === challenge.key ? this.weeklyState.best : 0;
      const recorded = recordWeeklyResult(this.weeklyState, challenge.key, score, challenge.target);
      this.weeklyState = recorded.state;
      weeklyCleared = recorded.cleared;
      isNew = score > before;
      this.best = recorded.state.best;
      saveText(KEY_WEEKLY, serializeWeeklyState(recorded.state));
      if (recorded.cleared) {
        const theme = themeById(challenge.rewardTheme);
        this.themeState = unlockTheme(this.themeState, challenge.rewardTheme);
        saveText(KEY_THEMES, serializeThemeState(this.themeState));
        reward = `本周目标达成 · 解锁「${theme.name}」主题`;
      } else {
        reward = `本周最佳 ${recorded.state.best.toLocaleString()} / 目标 ${challenge.target.toLocaleString()}`;
      }
    } else if (isNew) {
      this.best = score;
      saveBest(this.mode, score);
    }

    // 成就与主题奖励全部本地结算：解锁后立即持久化，重启仍保留
    const recordedRun = recordAchievementRun(
      this.achievementState,
      this.buildRunSummary(score, stars, weeklyCleared),
    );
    this.achievementState = recordedRun.state;
    let themed = false;
    for (const def of recordedRun.unlocked) {
      if (!def.theme) continue;
      this.themeState = unlockTheme(this.themeState, def.theme);
      themed = true;
    }
    saveText(KEY_ACHIEVEMENTS, serializeAchievementState(this.achievementState));
    if (themed) saveText(KEY_THEMES, serializeThemeState(this.themeState));

    const unlockedNames = recordedRun.unlocked.map((def) =>
      def.theme ? `${def.name}（${themeById(def.theme).name}主题）` : def.name,
    );

    const view = this.buildResultView(
      score,
      hint,
      title,
      isNew,
      stars,
      unlockedNames,
      reward,
    );
    // 选择页打开时不叠结算，等玩家关掉菜单后再展示
    if (hud.menuOpen) {
      this.pendingResult = view;
      return;
    }
    this.finished = true;
    this.sfx?.play('gameover', 0.9);
    hud.setBest(this.best);
    hud.showResult(view);
  }

  /** 把本局数据整理成成就系统需要的累计统计 */
  private buildRunSummary(score: number, stars: number, weeklyCleared: boolean): RunSummary {
    const summary: RunSummary = {
      mode: this.mode,
      score,
      dateKey: dailyChallenge().key,
      daily: this.daily,
      dailyStars: stars,
      streak: this.dailyState.streak,
      weekly: this.weekly,
      weeklyClear: weeklyCleared,
    };
    const engine = this.engine;
    if (engine) {
      summary.overdrives = engine.overdriveCount;
      summary.bestChain = engine.bestChain;
      summary.popped = engine.totalPopped;
      return summary;
    }
    const arcade = this.arcade;
    if (!arcade) return summary;
    if (arcade.id === 'wrap') {
      const wrap = arcade as WrapMode;
      summary.bestChain = wrap.bestCombo;
      summary.popped = wrap.count;
      summary.wrapSheets = wrap.sheets;
      summary.fastestSheet = wrap.fastestSheet;
    } else if (arcade.id === 'merge') {
      const merge = arcade as MergeMode;
      summary.bestChain = merge.bestCombo;
      summary.mergeMaxLevel = merge.maxLevel;
      summary.mergeLevel5 = merge.level5Merges;
    } else {
      const shooter = arcade as ShooterMode;
      summary.bestChain = shooter.bestCombo;
      summary.popped = shooter.cleared;
    }
    return summary;
  }

  /** 按当前模式组装结算面板：分数、统计和下一目标 */
  private buildResultView(
    score: number,
    hint: string,
    title: string,
    isNew: boolean,
    stars: number,
    achievements: string[],
    reward: string,
  ): ResultView {
    let nextGoal: string;
    if (this.weekly) {
      const challenge = weeklyChallenge();
      const gap = Math.max(0, challenge.target - score);
      nextGoal = gap > 0
        ? `距本周目标还差 ${gap.toLocaleString()} 分 · 下周规则轮换`
        : '本周目标已达成 · 下周规则轮换';
    } else if (this.mode === 'wrap') {
      const fastest = readNumber(KEY_WRAP_FASTEST, 0);
      const sheets = readNumber(KEY_WRAP_SHEETS, 0);
      nextGoal =
        `最快 ${fastest > 0 ? `${fastest.toFixed(1)}s` : '—'} · 最多 ${sheets} 张 · ` +
        `最高 ${this.best.toLocaleString()}`;
    } else if (this.daily) {
      const goals = this.currentDailyGoals();
      const next = goals[stars];
      const gap = this.best > score ? `刷新最佳差 ${(this.best - score).toLocaleString()} · ` : '';
      nextGoal = next
        ? `${gap}下一颗星 ${next.score.toLocaleString()} 分`
        : `${gap}今日三星达成！`;
    } else if (isNew) {
      nextGoal = '刷新纪录！下一局继续挑战';
    } else {
      const gap = Math.max(0, this.best - score);
      nextGoal = gap > 0 ? `距最高分还差 ${gap.toLocaleString()} 分` : '下一局目标：打破自己的纪录';
    }

    return {
      score,
      best: this.best,
      isNew,
      title: this.daily ? '今日挑战完成' : this.weekly ? '每周挑战完成' : title,
      hint,
      stats: this.currentStats(),
      nextGoal,
      againText: '再来一局',
      dailyStars: stars,
      daily: this.daily,
      weekly: this.weekly,
      achievements,
      reward: reward || undefined,
    };
  }

  /** 结算统计：限时模式展示消除/连锁/暴走/操作，解压模式展示本模式关键数据 */
  private currentStats(): ResultStat[] {
    const engine = this.engine;
    if (engine) {
      return [
        { label: '消除', value: `${engine.totalPopped}` },
        { label: '最大连锁', value: `${engine.bestChain}` },
        { label: '暴走', value: `${engine.overdriveCount} 次` },
        { label: '操作', value: `${engine.moves} 步` },
        this.weekly
          ? { label: '本周规则', value: weeklyChallenge().rule.name }
          : { label: '词条', value: this.modifier?.name ?? '无' },
      ];
    }
    const arcade = this.arcade;
    if (!arcade) return [];
    if (arcade.id === 'wrap') {
      const wrap = arcade as WrapMode;
      const fastest = wrap.fastestSheet;
      return [
        { label: '张数', value: `${wrap.sheets} 张` },
        { label: '最快一张', value: fastest > 0 ? `${fastest.toFixed(1)}s` : '—' },
        { label: '最高连击', value: `${wrap.bestCombo}` },
        { label: '操作', value: `${wrap.count} 次` },
      ];
    }
    if (arcade.id === 'merge') {
      const merge = arcade as MergeMode;
      return [
        { label: '合成', value: `${merge.merges} 次` },
        { label: '五级合成', value: `${merge.level5Merges} 次` },
        { label: '最高连击', value: `${merge.bestCombo}` },
        { label: '用时', value: `${merge.elapsed.toFixed(0)}s` },
      ];
    }
    const shooter = arcade as ShooterMode;
    return [
      { label: '发射', value: `${shooter.shots} 次` },
      { label: '消除', value: `${shooter.cleared} 个` },
      { label: '最高连击', value: `${shooter.bestCombo}` },
      { label: '用时', value: `${shooter.elapsed.toFixed(0)}s` },
    ];
  }

  /** 今天的三星目标：随当天固定词条校准，同一天所有玩家一致 */
  private currentDailyGoals(): readonly DailyGoal[] {
    return dailyGoals(dailyModifier(dailyChallenge().key).id);
  }

  /** 菜单上的每日挑战摘要：今日星级、连续天数与 7 天奖励状态 */
  private dailySummary(): string {
    const today = dailyChallenge();
    const progress = todayProgress(this.dailyState, today.key);
    const playedToday = this.dailyState.lastDate === today.key;
    const playedYesterday = this.dailyState.lastDate === shiftDateKey(today.key, -1);
    const streak = playedToday || playedYesterday ? this.dailyState.streak : 0;
    const rewardText = streakRewardReady(this.dailyState)
      ? '7 天奖励可领'
      : streak > 0
        ? `明日：${nextDailyReward(streak)}`
        : '今天还没玩';
    return `今日 ${progress.stars}/3★ · 连续 ${streak} 天 · ${rewardText}`;
  }

  /** 菜单上的每周挑战摘要：本周规则、目标与达成状态 */
  private weeklySummary(): string {
    const challenge = weeklyChallenge();
    const current = this.weeklyState.key === challenge.key;
    const best = current ? this.weeklyState.best : 0;
    const status = current && this.weeklyState.claimed
      ? '已达成'
      : best > 0
        ? `最佳 ${best.toLocaleString()}`
        : '未挑战';
    return `${challenge.rule.name} · ${status} / ${challenge.target.toLocaleString()}`;
  }

  /** 打开成就与收藏面板：徽章墙 + 连续奖励 + 主题切换 */
  private openAchievements(): void {
    const hud = this.hud;
    if (!hud || hud.achievementsOpen) return;
    hud.openAchievements(this.buildAchievementsView());
  }

  private buildAchievementsView(): AchievementView {
    const owned = new Set(this.achievementState.unlocked);
    const items: AchievementItem[] = ACHIEVEMENTS.map((def) => {
      const theme = def.theme ? themeById(def.theme) : null;
      return {
        id: def.id,
        name: def.name,
        desc: def.desc,
        unlocked: owned.has(def.id),
        themeId: theme?.id,
        themeName: theme?.name,
        selected: theme ? this.themeState.selected === theme.id : false,
      };
    });
    const today = dailyChallenge();
    const active = this.dailyState.lastDate === today.key ||
      this.dailyState.lastDate === shiftDateKey(today.key, -1);
    return {
      unlocked: owned.size,
      total: ACHIEVEMENT_COUNT,
      items,
      streakDays: active ? this.dailyState.streak : 0,
      streakReady: streakRewardReady(this.dailyState),
      streakClaimed: this.dailyState.claimedStreak >= STREAK_REWARD_DAYS,
      onClaimStreak: () => this.claimStreak(),
      onPickedTheme: (id) => this.pickTheme(id),
    };
  }

  /** 领取连续 7 天奖励：解锁樱粉主题并立即持久化 */
  private claimStreak(): void {
    if (!streakRewardReady(this.dailyState)) return;
    this.dailyState = claimStreakReward(this.dailyState);
    this.themeState = unlockTheme(this.themeState, 'sakura');
    saveText(KEY_DAILY, serializeDailyState(this.dailyState));
    saveText(KEY_THEMES, serializeThemeState(this.themeState));
    this.sfx?.play('super');
    this.haptics.vibrate('heavy');
    this.hud?.setAccent(themeById(this.themeState.selected).accent);
    this.hud?.refreshAchievements(this.buildAchievementsView());
    this.hud?.showToast('奖励领取 · 樱粉主题已解锁');
  }

  /** 切换收藏主题：只改 HUD 强调色 */
  private pickTheme(id: string): void {
    const next = selectTheme(this.themeState, id);
    if (next === this.themeState) return;
    this.themeState = next;
    saveText(KEY_THEMES, serializeThemeState(next));
    this.sfx?.play('button', 0.5);
    this.hud?.setAccent(themeById(next.selected).accent);
    this.hud?.refreshAchievements(this.buildAchievementsView());
  }

  /** 菜单模式按钮第二行：最佳成绩、游玩次数和精通等级 */
  private modeSummary(mode: GameMode): string {
    const best = readBest(mode);
    const plays = readPlays(mode);
    const bestText = best > 0 ? best.toLocaleString() : '—';
    if (mode === 'wrap') {
      // 泡泡纸同时展示三项最佳：最快一张、最多张数、最高总分
      const fastest = readNumber(KEY_WRAP_FASTEST, 0);
      const sheets = readNumber(KEY_WRAP_SHEETS, 0);
      const fastestText = fastest > 0 ? `${fastest.toFixed(1)}s` : '—';
      return `最佳 ${bestText} · 最多 ${sheets} 张 · 最快 ${fastestText}`;
    }
    return `最佳 ${bestText} · ${plays} 局 · ${masteryOf(plays)}`;
  }

  /** 结算时刷新泡泡纸的最快一张与最多张数纪录 */
  private saveWrapRecords(): void {
    const wrap = this.arcade as WrapMode | null;
    if (!wrap || wrap.sheetTimes.length === 0) return;
    const fastest = wrap.fastestSheet;
    const prevFastest = readNumber(KEY_WRAP_FASTEST, 0);
    if (fastest > 0 && (prevFastest <= 0 || fastest < prevFastest)) {
      saveNumber(KEY_WRAP_FASTEST, fastest);
    }
    if (wrap.sheets > readNumber(KEY_WRAP_SHEETS, 0)) {
      saveNumber(KEY_WRAP_SHEETS, wrap.sheets);
    }
  }

  private flushPendingResult(): void {
    const pending = this.pendingResult;
    const { hud } = this;
    if (!pending || !hud) return;
    this.pendingResult = null;
    this.finished = true;
    this.sfx?.play('gameover', 0.9);
    hud.setBest(this.best);
    hud.showResult(pending);
  }

  /** 背景里的漂浮泡泡，给画面增加一点纵深和呼吸感 */
  private addAmbientBubbles(root: Node, art: ArtSet): void {
    const specs = [
      { color: 4, x: -300, y: 430, size: 210, opacity: 55, drift: 18, duration: 4.2 },
      { color: 2, x: 310, y: 300, size: 150, opacity: 45, drift: 14, duration: 3.4 },
      { color: 1, x: -280, y: -390, size: 190, opacity: 40, drift: 16, duration: 3.8 },
      { color: 3, x: 320, y: -430, size: 170, opacity: 38, drift: 12, duration: 4.6 },
    ];
    for (const spec of specs) {
      const frame = art.bubbles[spec.color];
      if (!frame) continue;
      const sprite = createSprite('ambient-bubble', root, frame, spec.size, spec.size);
      sprite.node.setPosition(spec.x, spec.y, 0);
      sprite.node.addComponent(UIOpacity).opacity = spec.opacity;
      tween(sprite.node)
        .to(
          spec.duration,
          { position: new Vec3(spec.x, spec.y + spec.drift, 0) },
          { easing: 'sineInOut' },
        )
        .to(
          spec.duration,
          { position: new Vec3(spec.x, spec.y - spec.drift, 0) },
          { easing: 'sineInOut' },
        )
        .union()
        .repeatForever()
        .start();
    }
  }
}
