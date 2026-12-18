import { Button, Color, Graphics, Label, Node, SafeArea, Sprite, Tween, UIOpacity, Vec2, Vec3, Widget, tween } from 'cc';
import { GameMode, MODES } from '../core/config';
import { DAILY_GOALS, DailyGoal } from '../core/daily';
import type { Modifier } from '../core/modifiers';
import type { QuestProgress } from '../core/quests';
import { ArtSet } from './Art';
import {
  ACCENT,
  CARD,
  INK,
  INK_SOFT,
  addTextShadow,
  createButton,
  createGlassPanel,
  createLabel,
  createNode,
  createRoundRect,
  createSprite,
  createStretched,
  hexColor,
} from './ui';

/** 结算面板里的一项统计 */
export interface ResultStat {
  label: string;
  value: string;
}

/** 结算面板的完整数据，由 GameApp 按模式组装 */
export interface ResultView {
  score: number;
  best: number;
  isNew: boolean;
  title: string;
  hint: string;
  stats: ResultStat[];
  /** 下一目标文案：差多少破纪录 / 每日下一颗星 */
  nextGoal: string;
  againText: string;
  dailyStars: number;
  daily: boolean;
  /** 每周挑战：结算里把最高分写成「本周最佳」 */
  weekly?: boolean;
  /** 本局新解锁的成就名，结算后逐个弹 toast */
  achievements?: string[];
  /** 每周挑战 / 连续奖励的额外奖励文案 */
  reward?: string;
}

/** 成就墙上的一个条目 */
export interface AchievementItem {
  id: string;
  name: string;
  desc: string;
  unlocked: boolean;
  /** 解锁奖励主题；没有奖励时为空 */
  themeId?: string;
  themeName?: string;
  /** 当前正在使用的主题 */
  selected?: boolean;
}

export interface AchievementView {
  unlocked: number;
  total: number;
  items: AchievementItem[];
  streakDays: number;
  streakReady: boolean;
  streakClaimed: boolean;
  onClaimStreak: () => void;
  onPickedTheme: (themeId: string) => void;
}

/** 顶部的标题和分数、底部的重新开始按钮、结束面板 */
export class Hud {
  readonly node: Node;
  onRestart: () => void = () => {};
  onDaily: () => void = () => {};
  onWeekly: () => void = () => {};
  onAchievements: () => void = () => {};
  /** 菜单需要最新每日进度时回调，返回一行摘要 */
  dailySummary: () => string = () => '';
  /** 每日三星目标随当天固定词条变化 */
  dailyGoalList: () => readonly DailyGoal[] = () => DAILY_GOALS;
  /** 每周挑战摘要 */
  weeklySummary: () => string = () => '';
  /** 菜单需要某个模式的最佳成绩、游玩次数和精通等级 */
  modeSummary: (mode: GameMode) => string = () => '';
  onModeChange: (mode: GameMode) => void = () => {};
  onMenuOpen: () => void = () => {};
  onToggleSound: (on: boolean) => void = () => {};
  onToggleHaptic: (on: boolean) => void = () => {};

  private art: ArtSet;
  private scoreLabel: Label;
  private bestLabel: Label;
  private restartButton: Node;
  private modeButton: Node;
  private modeLabel: Label;
  private menu: Node | null = null;
  private help: Node | null = null;
  private restartConfirm: Node | null = null;
  /** 开局三选一词条面板 */
  private choices: Node | null = null;
  /** 成就与收藏面板 */
  private achievements: Node | null = null;
  /** 当前强调色，可被主题奖励替换 */
  private accent: Color = ACCENT;
  private weeklyActive = false;
  private statusDanger = false;
  private lastEnergy = 0;
  private lastEnergyMax = 1;
  private achPending: string[] = [];
  private achShowing = false;
  private shooterQueue: Node | null = null;
  private shooterQueueSprites: Sprite[] = [];
  private currentMode: GameMode = 'timed';
  private soundOn = true;
  private hapticOn = true;
  private overlay: Node | null = null;
  private statusLabel: Label;
  private energyGraphics: Graphics;
  private energyBar!: Node;
  private energyFill: Node;
  private readonly energyWidth = 620;
  private readonly energyHeight = 16;
  /** 连击数字，短时间显示后淡出 */
  private comboLabel!: Label;
  private comboOpacity!: UIOpacity;
  private questLabel!: Label;
  private questToast!: Label;
  private questToastOpacity!: UIOpacity;
  private frenzyLabel!: Label;
  private frenzyOpacity!: UIOpacity;
  /** 狂热标签前缀：普通暴走是「狂热双倍」，幕内大招显示「第 N 幕大招」 */
  private frenzyPrefix = '狂热双倍';
  /** 分数滚动的中间值，避免数字瞬间跳变 */
  private readonly scoreValue = { v: 0 };
  /** 当前正在滚向的目标分，避免每帧重复启动滚动 */
  private scoreTarget = 0;
  /** 首次进入的手势引导 */
  private guide: Node | null = null;
  private dailyActive = false;

  constructor(root: Node, art: ArtSet) {
    this.art = art;
    // 整个界面避开刘海和底部横条
    this.node = createStretched('hud', root);
    this.node.addComponent(SafeArea);

    // 顶部玻璃条：让标题和分数从背景里分离出来
    const topGlass = this.panel('top-glass', this.node, 690, 164, false);
    align(topGlass, { left: 24, right: 24, top: 14 });
    topGlass.addComponent(UIOpacity).opacity = 215;

    const top = createNode('top', this.node, 0, 190);
    align(top, { left: 0, right: 0, top: 0 });

    const title = createLabel('title', top, 'POP！解压星球', 34, INK);
    align(title.node, { left: 48, top: 40 });
    addTextShadow(title, new Color(255, 255, 255, 160), new Vec2(0, -2), 0);

    const caption = createLabel('score-caption', top, '得分', 22, INK_SOFT);
    caption.horizontalAlign = Label.HorizontalAlign.RIGHT;
    align(caption.node, { right: 48, top: 42 });

    this.scoreLabel = createLabel('score', top, '0', 58, INK);
    this.scoreLabel.horizontalAlign = Label.HorizontalAlign.RIGHT;
    align(this.scoreLabel.node, { right: 48, top: 66 });
    addTextShadow(this.scoreLabel, new Color(255, 255, 255, 180), new Vec2(0, -3), 4);

    // 当前模式的最高分，重开时保留比较目标
    this.bestLabel = createLabel('best', top, '', 20, INK_SOFT);
    this.bestLabel.horizontalAlign = Label.HorizontalAlign.RIGHT;
    align(this.bestLabel.node, { right: 48, top: 132 });

    // 连击数字放在顶栏和棋盘之间，短时间显示后淡出
    this.comboLabel = createLabel('combo', this.node, '', 42, ACCENT);
    this.comboLabel.node.setPosition(0, 420);
    this.comboOpacity = this.comboLabel.node.addComponent(UIOpacity);
    addTextShadow(this.comboLabel, new Color(255, 255, 255, 190), new Vec2(0, -3), 0);
    this.comboLabel.node.active = false;

    // 限时模式的即时任务：贴在能量条下方、棋盘上沿之上
    this.questLabel = createLabel('quest', this.node, '', 22, INK_SOFT);
    this.questLabel.node.setPosition(0, 380);
    this.questLabel.node.active = false;

    // 任务完成时的加时奖励，居中弹出后上飘
    this.questToast = createLabel('quest-toast', this.node, '', 34, ACCENT);
    this.questToast.node.setPosition(0, 300);
    this.questToastOpacity = this.questToast.node.addComponent(UIOpacity);
    this.questToast.node.active = false;

    // 狂热时刻：暴走后短暂的双倍得分窗口
    this.frenzyLabel = createLabel('frenzy', this.node, '', 30, ACCENT);
    this.frenzyLabel.node.setPosition(0, 470);
    this.frenzyOpacity = this.frenzyLabel.node.addComponent(UIOpacity);
    this.frenzyLabel.node.active = false;

    // 模式状态：限时显示倒计时，步数模式显示剩余步数，禅模式显示不限时
    this.statusLabel = createLabel('status', top, '', 28, INK_SOFT);
    align(this.statusLabel.node, { left: 48, top: 96 });

    // 暴走能量条：消得越多充得越快，满格触发全屏暴走
    const barBg = createRoundRect('energy-bg', this.node, this.energyWidth, this.energyHeight, 8, new Color(43, 45, 91, 45));
    this.energyBar = barBg;
    const barWidget = barBg.addComponent(Widget);
    barWidget.isAlignTop = true;
    barWidget.top = 146;
    barWidget.isAlignHorizontalCenter = true;
    barWidget.horizontalCenter = 0;

    this.energyFill = createNode('energy-fill', barBg, this.energyWidth, this.energyHeight);
    this.energyGraphics = this.energyFill.addComponent(Graphics);

    // 底部两个按钮：切换模式 + 重新开始
    this.modeButton = createButton('mode', this.node, 220, 80, '', 26, CARD, INK, this.art.panel);
    this.modeLabel = this.modeButton.getChildByName('label')!.getComponent(Label)!;
    placeBottom(this.modeButton, -120);
    this.modeButton.on(Button.EventType.CLICK, () => this.openMenu(), this);

    const restart = createButton('restart', this.node, 220, 80, '重新开始', 28, CARD, INK, this.art.panel);
    placeBottom(restart, 120);
    restart.on(Button.EventType.CLICK, () => this.requestRestart(), this);
    this.restartButton = restart;
  }

  setScore(score: number): void {
    if (score <= 0) {
      Tween.stopAllByTarget(this.scoreValue);
      this.scoreValue.v = 0;
      this.scoreTarget = 0;
      this.scoreLabel.string = '0';
      return;
    }
    if (score === this.scoreTarget) return;
    this.scoreTarget = score;
    if (score === this.scoreValue.v && this.scoreLabel.string === String(score)) return;
    Tween.stopAllByTarget(this.scoreValue);
    tween(this.scoreValue)
      .to(
        0.18,
        { v: score },
        {
          easing: 'quadOut',
          onUpdate: () => {
            this.scoreLabel.string = String(Math.round(this.scoreValue.v));
          },
        },
      )
      .call(() => {
        this.scoreValue.v = score;
        this.scoreLabel.string = String(score);
      })
      .start();
  }

  /** 显示连击数字与当前得分倍率；2 连以下不显示，避免普通点击也弹字。停留时间略短于连击窗口 */
  showCombo(combo: number, multiplier = 1, hold = 1.5): void {
    if (combo < 2) return;
    const node = this.comboLabel.node;
    Tween.stopAllByTarget(node);
    Tween.stopAllByTarget(this.comboOpacity);
    node.active = true;
    node.setScale(1.3, 1.3, 1);
    this.comboLabel.string = `${combo} 连击 · 得分 ×${multiplier.toFixed(1)}`;
    this.comboOpacity.opacity = 255;
    tween(node).to(0.16, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    tween(this.comboOpacity)
      .delay(Math.max(0.2, hold))
      .to(0.22, { opacity: 0 })
      .call(() => {
        node.active = false;
      })
      .start();
  }

  hideCombo(): void {
    const node = this.comboLabel.node;
    Tween.stopAllByTarget(node);
    Tween.stopAllByTarget(this.comboOpacity);
    this.comboOpacity.opacity = 0;
    node.active = false;
  }

  /** 刷新当前任务进度；big 任务显示棋盘当前最大群 N/目标 */
  showQuest(progress: QuestProgress, maxGroup = 0): void {
    const { spec, value } = progress;
    if (spec.id === 'big') {
      const current = Math.min(maxGroup, spec.target);
      this.questLabel.string = `目标 · ${spec.label}  最大群 ${current}/${spec.target}   +${spec.timeBonus}s`;
    } else {
      const count = Math.min(spec.target, value);
      this.questLabel.string = `目标 · ${spec.label}  ${count}/${spec.target}   +${spec.timeBonus}s`;
    }
    this.questLabel.node.active = true;
  }

  hideQuest(): void {
    this.questLabel.node.active = false;
    this.questToast.node.active = false;
  }

  /** 任务完成：显示加时和分数奖励，随后自动淡出；未加时时只显示分数 */
  showQuestComplete(seconds: number, score: number): void {
    const timeText = seconds > 0 ? `+${seconds}s  ` : '';
    this.showBanner(`目标完成 ${timeText}+${score}`);
  }

  /** 通用横幅：任务完成、换幕提示、泡泡纸完成一张都复用它 */
  showBanner(text: string): void {
    const node = this.questToast.node;
    Tween.stopAllByTarget(node);
    Tween.stopAllByTarget(this.questToastOpacity);
    node.active = true;
    node.setPosition(0, 300);
    node.setScale(1.18, 1.18, 1);
    this.questToast.string = text;
    this.questToastOpacity.opacity = 255;
    tween(node).to(0.16, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    tween(node).delay(1.1).by(0.5, { position: new Vec3(0, 56, 0) }).start();
    tween(this.questToastOpacity).delay(1.2).to(0.4, { opacity: 0 }).call(() => {
      node.active = false;
    }).start();
  }

  get frenzyVisible(): boolean {
    return this.frenzyLabel.node.active;
  }

  /** 每帧刷新狂热倒计时；left <= 0 时隐藏 */
  setFrenzy(left: number): void {
    if (left <= 0) {
      this.frenzyLabel.node.active = false;
      return;
    }
    this.frenzyLabel.node.active = true;
    this.frenzyLabel.string = `${this.frenzyPrefix} ${left.toFixed(1)}s`;
    this.frenzyLabel.color = this.accent;
    this.frenzyOpacity.opacity = 255;
    // 最后两秒闪烁，提示窗口快结束
    if (left < 2) {
      this.frenzyOpacity.opacity = 150 + Math.round(105 * Math.abs(Math.sin(left * 9)));
    }
  }

  /** 暴走刚触发时的全屏提示，随后由倒计时标签接管 */
  showFrenzyStart(duration: number, label = '狂热双倍'): void {
    const node = this.frenzyLabel.node;
    Tween.stopAllByTarget(node);
    node.active = true;
    node.setScale(1.45, 1.45, 1);
    this.frenzyPrefix = label;
    this.frenzyLabel.string = `${label} ${duration}s · 得分双倍`;
    tween(node).to(0.22, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
  }

  /** 首次进入某个模式的手势引导：卡片 + 脉冲圆圈，不拦截任何触摸 */
  showGuide(text: string): void {
    if (this.guide) return;
    const guide = createNode('guide', this.node, 660, 380);
    guide.setPosition(0, -330);

    // 多行文案（泡泡纸图例）需要更高的卡片，避免文字溢出玻璃底板
    const lines = text.split('\n').length;
    const cardHeight = Math.max(92, 20 + lines * 30);
    const card = this.panel('guide-card', guide, 620, cardHeight, false);
    card.setPosition(0, -50 - (cardHeight - 92) / 2);
    const label = createLabel('guide-text', card, text, lines > 2 ? 21 : 26, INK);
    label.node.setPosition(0, 0);

    const ring = createNode('guide-ring', guide, 140, 140);
    ring.setPosition(0, 100);
    const graphics = ring.addComponent(Graphics);
    graphics.strokeColor = ACCENT;
    graphics.lineWidth = 6;
    graphics.circle(0, 0, 34);
    graphics.stroke();
    ring.setScale(0.7, 0.7, 1);
    tween(ring)
      .to(0.85, { scale: new Vec3(1.7, 1.7, 1) }, { easing: 'quadOut' })
      .call(() => ring.setScale(0.7, 0.7, 1))
      .union()
      .repeatForever()
      .start();

    const arrow = createNode('guide-arrow', guide, 60, 60);
    arrow.setPosition(0, 44);
    const arrowGraphics = arrow.addComponent(Graphics);
    arrowGraphics.fillColor = ACCENT;
    arrowGraphics.moveTo(-13, 10);
    arrowGraphics.lineTo(13, 10);
    arrowGraphics.lineTo(0, -12);
    arrowGraphics.close();
    arrowGraphics.fill();

    this.guide = guide;
  }

  hideGuide(): void {
    if (!this.guide) return;
    this.guide.destroy();
    this.guide = null;
  }

  /** 顶部显示当前模式的最高分 */
  setBest(score: number): void {
    const caption = this.dailyActive ? '今日最佳' : this.weeklyActive ? '本周最佳' : '最高';
    this.bestLabel.string = score > 0 ? `${caption} ${score}` : `${caption} —`;
  }

  /** 切换每日挑战状态；菜单每次打开时通过 dailySummary 读取最新进度 */
  setDaily(active: boolean): void {
    this.dailyActive = active;
  }

  /** 切换每周挑战状态，顶部最佳改成「本周最佳」 */
  setWeekly(active: boolean): void {
    this.weeklyActive = active;
  }

  /** 换配色主题：只改代码里的强调色，不依赖新美术 */
  setAccent(hex: string): void {
    this.accent = hexColor(hex);
    this.comboLabel.color = this.accent;
    this.questToast.color = this.accent;
    this.frenzyLabel.color = this.accent;
    if (this.statusLabel.string.length > 0) {
      this.statusLabel.color = this.statusDanger ? this.accent : INK_SOFT;
    }
    this.setEnergy(this.lastEnergy, this.lastEnergyMax);
  }

  /** 更新模式状态文本，danger 时用强调色（最后 10 秒 / 最后 5 步） */
  setStatus(text: string, danger = false): void {
    this.statusDanger = danger;
    this.statusLabel.string = text;
    this.statusLabel.color = danger ? this.accent : INK_SOFT;
  }

  /** 选择页是否打开，用来暂停倒计时 */
  get menuOpen(): boolean {
    return this.menu !== null;
  }

  /** 结算面板是否打开 */
  get resultOpen(): boolean {
    return this.overlay !== null;
  }

  /** 首次引导是否正在显示 */
  get guideOpen(): boolean {
    return this.guide !== null;
  }

  /** 能量条只在消除模式显示，解压小游戏隐藏 */
  setEnergyVisible(visible: boolean): void {
    this.energyBar.active = visible;
  }

  /** 泡泡射击接下来三发的颜色队列；传空数组隐藏 */
  setShooterQueue(colors: number[]): void {
    if (colors.length === 0) {
      if (this.shooterQueue) this.shooterQueue.active = false;
      return;
    }
    if (!this.shooterQueue) {
      const node = createNode('shooter-queue', this.node, 220, 40);
      node.setPosition(0, 378);
      const caption = createLabel('caption', node, '接下来', 18, INK_SOFT);
      caption.node.setPosition(-72, 0);
      for (let i = 0; i < 3; i++) {
        const sprite = createSprite(`queue-${i}`, node, null, 30, 30);
        sprite.node.setPosition(-18 + i * 40, 0);
        this.shooterQueueSprites.push(sprite);
      }
      this.shooterQueue = node;
    }
    this.shooterQueue.active = true;
    for (let i = 0; i < this.shooterQueueSprites.length; i++) {
      const color = colors[i];
      const sprite = this.shooterQueueSprites[i];
      if (color === undefined) {
        sprite.node.active = false;
        continue;
      }
      sprite.node.active = true;
      sprite.spriteFrame = this.art.bubbles[color] ?? null;
    }
  }

  /** 重新开始确认框是否打开；打开时游戏计时与输入都需要暂停 */
  get confirmOpen(): boolean {
    return this.restartConfirm !== null;
  }

  /** 词条三选一是否打开；打开时计时与输入都需要暂停 */
  get modifierOpen(): boolean {
    return this.choices !== null;
  }

  /** 开局三选一：卡片纵向排列，点选后立即开局 */
  showModifierChoices(choices: Modifier[], onPick: (mod: Modifier) => void): void {
    if (this.choices || this.overlay || this.menu) return;
    this.hideGuide();
    this.hideCombo();
    const overlay = createStretched('modifier-overlay', this.node);
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    this.addDim(overlay);

    const card = this.panel('modifier-card', overlay, 660, 780, false);
    align(card, { center: true });
    card.setScale(0.9, 0.9, 1);
    const cardOpacity = card.addComponent(UIOpacity);
    cardOpacity.opacity = 0;
    tween(cardOpacity).to(0.16, { opacity: 255 }).start();
    tween(card).to(0.22, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const title = createLabel('modifier-title', card, '选择本局词条', 38, INK);
    title.node.setPosition(0, 320);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);
    const sub = createLabel('modifier-sub', card, '三选一 · 本局生效', 22, INK_SOFT);
    sub.node.setPosition(0, 276);

    choices.slice(0, 3).forEach((mod, index) => {
      const button = createButton(`modifier-${mod.id}`, card, 580, 150, '', 26, CARD, INK, this.art.panel);
      button.setPosition(0, 150 - index * 170);
      const name = createLabel('modifier-name', button, mod.name, 28, INK);
      name.node.setPosition(0, 36);
      const desc = createLabel('modifier-desc', button, mod.desc, 20, INK_SOFT);
      desc.node.setPosition(0, -20);
      button.on(
        Button.EventType.CLICK,
        () => {
          this.hideModifierChoices();
          onPick(mod);
        },
        this,
      );
    });

    const tip = createLabel('modifier-tip', card, '每日挑战使用固定词条，普通模式每局随机', 19, INK_SOFT);
    tip.node.setPosition(0, -300);

    this.choices = overlay;
    this.modeButton.active = false;
    this.restartButton.active = false;
  }

  hideModifierChoices(): void {
    if (!this.choices) return;
    this.choices.destroy();
    this.choices = null;
    this.modeButton.active = true;
    this.restartButton.active = true;
  }

  /** 成就解锁 toast：排队显示，节点放在最上层，结算面板打开时也看得到 */
  showAchievement(name: string): void {
    this.showToast(`成就解锁 · ${name}`);
  }

  /** 通用顶部 toast：成就、领取奖励等短提示共用同一条队列 */
  showToast(text: string): void {
    this.achPending.push(text);
    this.pumpAchievements();
  }

  private pumpAchievements(): void {
    if (this.achShowing) return;
    const text = this.achPending.shift();
    if (!text) return;
    this.achShowing = true;
    const node = createNode('ach-toast', this.node);
    node.setSiblingIndex(this.node.children.length - 1);
    node.setPosition(0, 250);
    createRoundRect('ach-toast-bg', node, 500, 64, 32, this.accent);
    const label = createLabel('ach-toast-label', node, text, 22, CARD);
    label.node.setPosition(0, 0);
    const opacity = node.addComponent(UIOpacity);
    opacity.opacity = 0;
    node.setScale(0.9, 0.9, 1);
    tween(opacity).to(0.15, { opacity: 255 }).start();
    tween(node).to(0.2, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    tween(node).delay(1.4).by(0.4, { position: new Vec3(0, 40, 0) }).start();
    tween(opacity).delay(1.5).to(0.35, { opacity: 0 }).call(() => {
      node.destroy();
      this.achShowing = false;
      this.pumpAchievements();
    }).start();
  }

  get achievementsOpen(): boolean {
    return this.achievements !== null;
  }

  /** 成就 / 徽章墙：2 列 × 13 行，26 个条目在 750×1334 内不溢出 */
  openAchievements(view: AchievementView): void {
    if (this.achievements) return;
    const overlay = createStretched('achievements-overlay', this.node);
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    this.addDim(overlay);

    const card = this.panel('achievements-card', overlay, 660, 1020, false);
    align(card, { center: true });
    card.setScale(0.9, 0.9, 1);
    const opacity = card.addComponent(UIOpacity);
    opacity.opacity = 0;
    tween(opacity).to(0.18, { opacity: 255 }).start();
    tween(card).to(0.24, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const title = createLabel('ach-title', card, '成就与收藏', 38, INK);
    title.node.setPosition(0, 468);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);
    const sub = createLabel(
      'ach-sub',
      card,
      `已解锁 ${view.unlocked} / ${view.total} · 点击配色奖励可切换主题`,
      19,
      INK_SOFT,
    );
    sub.node.setPosition(0, 428);

    if (view.streakReady) {
      const claim = createButton(
        'ach-claim',
        card,
        520,
        56,
        '领取连续 7 天奖励：解锁樱粉主题',
        20,
        this.accent,
        CARD,
        this.art.panelAccent,
      );
      claim.setPosition(0, 378);
      claim.on(Button.EventType.CLICK, () => view.onClaimStreak(), this);
    } else {
      const streakText = view.streakClaimed
        ? `连续 ${view.streakDays} 天 · 7 天奖励已领取`
        : `连续 ${view.streakDays} 天 · 距 7 天奖励还差 ${Math.max(0, 7 - view.streakDays)} 天`;
      const streak = createLabel('ach-streak', card, streakText, 19, INK_SOFT);
      streak.node.setPosition(0, 378);
    }

    view.items.forEach((item, index) => {
      const col = index % 2;
      const row = Math.floor(index / 2);
      const x = col === 0 ? -160 : 160;
      const y = 320 - row * 56;
      const cell = createButton(
        `ach-${item.id}`,
        card,
        300,
        50,
        '',
        17,
        CARD,
        item.unlocked ? INK : INK_SOFT,
        this.art.panel,
      );
      cell.setPosition(x, y);
      const name = createLabel('ach-name', cell, item.name, 17, item.unlocked ? INK : INK_SOFT);
      name.node.setPosition(-70, 10);
      name.horizontalAlign = Label.HorizontalAlign.LEFT;
      let status = item.desc;
      if (item.unlocked) {
        if (item.themeName) {
          status = item.selected ? `使用中 · ${item.themeName}` : `点击使用 ${item.themeName}`;
        } else {
          status = '已解锁';
        }
      }
      const statusLabel = createLabel(
        'ach-status',
        cell,
        status,
        12,
        item.unlocked ? this.accent : INK_SOFT,
      );
      statusLabel.node.setPosition(-70, -12);
      statusLabel.horizontalAlign = Label.HorizontalAlign.LEFT;
      if (item.unlocked && item.themeId && !item.selected) {
        cell.on(Button.EventType.CLICK, () => view.onPickedTheme(item.themeId!), this);
      }
    });

    const close = createButton('ach-close', card, 220, 64, '返回', 26, CARD, INK, this.art.panel);
    close.setPosition(0, -452);
    close.on(Button.EventType.CLICK, () => this.closeAchievements(), this);

    this.achievements = overlay;
    this.modeButton.active = false;
    this.restartButton.active = false;
  }

  closeAchievements(): void {
    if (!this.achievements) return;
    this.achievements.destroy();
    this.achievements = null;
    if (!this.menu) {
      this.modeButton.active = true;
      this.restartButton.active = true;
    }
  }

  refreshAchievements(view: AchievementView): void {
    if (!this.achievements) {
      this.openAchievements(view);
      return;
    }
    this.achievements.destroy();
    this.achievements = null;
    this.openAchievements(view);
  }

  /** 分数大于 0 时先确认，避免误触清掉本局成绩 */
  private requestRestart(): void {
    if (this.scoreTarget <= 0) {
      this.onRestart();
      return;
    }
    this.showRestartConfirm();
  }

  private showRestartConfirm(): void {
    if (this.restartConfirm || this.overlay || this.menu) return;
    const overlay = createStretched('restart-confirm', this.node);
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    this.addDim(overlay);

    const card = this.panel('confirm-card', overlay, 540, 320, false);
    align(card, { center: true });
    card.setScale(0.9, 0.9, 1);
    const cardOpacity = card.addComponent(UIOpacity);
    cardOpacity.opacity = 0;
    tween(cardOpacity).to(0.16, { opacity: 255 }).start();
    tween(card).to(0.22, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const title = createLabel('confirm-title', card, '重新开始？', 34, INK);
    title.node.setPosition(0, 68);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);

    const detail = createLabel(
      'confirm-detail',
      card,
      `当前得分 ${this.scoreTarget.toLocaleString()} 会丢失`,
      21,
      INK_SOFT,
    );
    detail.node.setPosition(0, 16);

    const keep = createButton('confirm-keep', card, 220, 70, '继续本局', 24, CARD, INK, this.art.panel);
    keep.setPosition(-120, -80);
    keep.on(Button.EventType.CLICK, () => this.hideRestartConfirm(), this);

    const again = createButton(
      'confirm-again',
      card,
      220,
      70,
      '重新开始',
      24,
      ACCENT,
      CARD,
      this.art.panelAccent,
    );
    again.setPosition(120, -80);
    again.on(
      Button.EventType.CLICK,
      () => {
        this.hideRestartConfirm();
        this.onRestart();
      },
      this,
    );

    this.restartConfirm = overlay;
  }

  hideRestartConfirm(): void {
    if (!this.restartConfirm) return;
    this.restartConfirm.destroy();
    this.restartConfirm = null;
  }

  /** 同步音效/震动开关的显示状态 */
  setAudioSettings(sound: boolean, haptic: boolean): void {
    this.soundOn = sound;
    this.hapticOn = haptic;
  }

  /** 更新模式名，同时记录当前模式供选择面板高亮 */
  setMode(mode: GameMode): void {
    this.currentMode = mode;
    const info = MODES.find((item) => item.id === mode);
    if (info) {
      this.modeLabel.string = this.dailyActive ? '每日挑战' : this.weeklyActive ? '每周挑战' : info.name;
    }
  }

  /** 按比例填充能量条 */
  setEnergy(value: number, max: number): void {
    this.lastEnergy = value;
    this.lastEnergyMax = max;
    const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
    this.energyGraphics.clear();
    if (ratio <= 0) return;
    this.energyGraphics.fillColor = this.accent;
    this.energyGraphics.roundRect(
      -this.energyWidth / 2,
      -this.energyHeight / 2,
      this.energyWidth * ratio,
      this.energyHeight,
      this.energyHeight / 2,
    );
    this.energyGraphics.fill();
  }

  /** 能量满时把条填满并弹一下，配合暴走演出 */
  flashOverdrive(): void {
    this.setEnergy(1, 1);
    this.energyFill.setScale(1, 1, 1);
    tween(this.energyFill)
      .to(0.1, { scale: new Vec3(1.03, 1.8, 1) })
      .to(0.16, { scale: new Vec3(1, 1, 1) })
      .start();
  }

  showResult(view: ResultView): void {
    if (this.overlay) return;
    this.hideCombo();
    this.hideGuide();
    this.hideRestartConfirm();
    // 结算不应和玩法菜单叠在一起
    this.hideMenu();
    const overlay = createStretched('overlay', this.node);
    // 挡住下面的棋盘，不让误触
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    const overlayOpacity = overlay.addComponent(UIOpacity);
    overlayOpacity.opacity = 0;
    tween(overlayOpacity).to(0.18, { opacity: 255 }).start();
    this.addDim(overlay);

    // 卡片背后的装饰泡泡，增加层次
    this.addDecoBubble(overlay, 4, -185, 190, 220, 70);
    this.addDecoBubble(overlay, 2, 195, -145, 180, 60);

    // 750×1334 下卡片高 660，上下各留出安全距离，统计行和按钮不会溢出
    const card = this.panel('card', overlay, 600, 660, false);
    align(card, { center: true });
    card.setScale(0.88, 0.88, 1);
    const cardOpacity = card.addComponent(UIOpacity);
    cardOpacity.opacity = 0;
    tween(cardOpacity).to(0.2, { opacity: 255 }).start();
    tween(card).to(0.28, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const badge = createRoundRect('badge', card, 190, 48, 24, ACCENT);
    badge.setPosition(0, 292);
    const badgeLabel = createLabel('badge-label', badge, '本局得分', 22, CARD);
    badgeLabel.node.setPosition(0, 0);
    addTextShadow(badgeLabel, new Color(120, 20, 50, 55), new Vec2(0, -2), 0);

    const title = createLabel('title', card, view.title, 38, INK);
    title.node.setPosition(0, 238);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);

    const result = createLabel('result', card, view.score.toLocaleString(), 88, INK);
    result.node.setPosition(0, 150);
    addTextShadow(result, new Color(255, 255, 255, 190), new Vec2(0, -4), 2);

    // 本局分数和最高分同时展示，玩家不用切页面对比
    const bestCaption = view.daily ? '今日最佳' : view.weekly ? '本周最佳' : '最高分';
    const bestText = view.best > 0 ? view.best.toLocaleString() : '—';
    const bestLabel = createLabel('best-line', card, `${bestCaption} ${bestText}`, 23, INK_SOFT);
    bestLabel.node.setPosition(0, 74);

    const hint = createLabel('hint', card, view.hint, 21, INK_SOFT);
    hint.node.setPosition(0, 40);

    // 统计最多 6 项，按 3 列自动居中换行
    const stats = view.stats.slice(0, 6);
    for (let row = 0; row * 3 < stats.length; row++) {
      const rowStats = stats.slice(row * 3, row * 3 + 3);
      const startX = -((rowStats.length - 1) * 190) / 2;
      rowStats.forEach((stat, index) => {
        const x = startX + index * 190;
        const y = -2 - row * 58;
        const label = createLabel(`stat-label-${row}-${index}`, card, stat.label, 19, INK_SOFT);
        label.node.setPosition(x, y + 12);
        const value = createLabel(`stat-value-${row}-${index}`, card, stat.value, 27, INK);
        value.node.setPosition(x, y - 18);
      });
    }

    const goal = createLabel('next-goal', card, view.nextGoal, 21, INK_SOFT);
    goal.node.setPosition(0, -114);

    if (view.reward) {
      const reward = createLabel('reward', card, view.reward, 24, this.accent);
      reward.node.setPosition(0, -152);
    } else if (view.daily) {
      const stars = createLabel('daily-stars', card, starText(view.dailyStars), 34, this.accent);
      stars.node.setPosition(0, -152);
    } else if (view.isNew) {
      const record = createLabel('record', card, '新纪录！', 26, this.accent);
      record.node.setPosition(0, -152);
    }

    const again = createButton(
      'again',
      card,
      268,
      80,
      view.againText,
      29,
      ACCENT,
      CARD,
      this.art.panelAccent,
    );
    again.setPosition(-142, -252);
    again.on(Button.EventType.CLICK, () => this.onRestart(), this);

    const switchMode = createButton('switch-mode', card, 268, 80, '换模式', 28, CARD, INK, this.art.panel);
    switchMode.setPosition(142, -252);
    switchMode.on(
      Button.EventType.CLICK,
      () => {
        this.hideGameOver();
        this.openMenu();
      },
      this,
    );

    this.overlay = overlay;
    this.restartButton.active = false;
    this.modeButton.active = false;
    // 新成就 toast 放在结算面板之上，逐个弹出
    for (const name of view.achievements ?? []) this.showAchievement(name);
  }

  hideGameOver(): void {
    if (this.overlay) {
      this.overlay.destroy();
      this.overlay = null;
    }
    this.restartButton.active = true;
    this.modeButton.active = true;
  }

  /** 打开选择页。allowClose=false 用于首次进入，必须选一个玩法 */
  openMenu(allowClose = true): void {
    if (this.menu || this.overlay) return;
    this.hideCombo();
    this.hideGuide();
    this.hideRestartConfirm();
    this.onMenuOpen();
    const overlay = createStretched('menu-overlay', this.node);
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    this.addDim(overlay);

    const card = this.panel('menu-card', overlay, 660, 720, false);
    align(card, { center: true });
    card.setScale(0.9, 0.9, 1);
    const cardOpacity = card.addComponent(UIOpacity);
    cardOpacity.opacity = 0;
    tween(cardOpacity).to(0.18, { opacity: 255 }).start();
    tween(card).to(0.24, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const title = createLabel('menu-title', card, '选择玩法', 38, INK);
    title.node.setPosition(0, 310);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);
    const sub = createLabel('menu-sub', card, '选一个模式开始解压', 22, INK_SOFT);
    sub.node.setPosition(0, 268);

    // 顶部两个开关：关闭后音效/震动会立即停止触发
    const soundToggle = createButton('toggle-sound', overlay, 280, 64, '', 24, CARD, INK, this.art.panel);
    soundToggle.setPosition(-160, 628);
    const soundLabel = soundToggle.getChildByName('label')!.getComponent(Label)!;
    const paintSound = () => {
      soundLabel.string = `音效：${this.soundOn ? '开' : '关'}`;
      soundLabel.color = this.soundOn ? INK : INK_SOFT;
    };
    paintSound();
    soundToggle.on(
      Button.EventType.CLICK,
      () => {
        this.soundOn = !this.soundOn;
        paintSound();
        this.onToggleSound(this.soundOn);
      },
      this,
    );

    const hapticToggle = createButton('toggle-haptic', overlay, 280, 64, '', 24, CARD, INK, this.art.panel);
    hapticToggle.setPosition(160, 628);
    const hapticLabel = hapticToggle.getChildByName('label')!.getComponent(Label)!;
    const paintHaptic = () => {
      hapticLabel.string = `震动：${this.hapticOn ? '开' : '关'}`;
      hapticLabel.color = this.hapticOn ? INK : INK_SOFT;
    };
    paintHaptic();
    hapticToggle.on(
      Button.EventType.CLICK,
      () => {
        this.hapticOn = !this.hapticOn;
        paintHaptic();
        this.onToggleHaptic(this.hapticOn);
      },
      this,
    );

    // 每日 / 每周挑战并排，作为固定种子玩法的两个主入口
    const daily = createButton('menu-daily', card, 300, 92, '', 24, this.accent, CARD, this.art.panelAccent);
    daily.setPosition(-160, 200);
    const dailyTitle = createLabel('daily-title', daily, '每日挑战', 25, CARD);
    dailyTitle.node.setPosition(0, 18);
    const dailyDetail = createLabel('daily-detail', daily, this.dailySummary(), 15, CARD);
    dailyDetail.node.setPosition(0, -20);
    daily.getChildByName('label')!.active = false;
    daily.on(
      Button.EventType.CLICK,
      () => {
        this.hideMenu();
        this.onDaily();
      },
      this,
    );

    const weekly = createButton('menu-weekly', card, 300, 92, '', 24, CARD, INK, this.art.panel);
    weekly.setPosition(160, 200);
    const weeklyTitle = createLabel('weekly-title', weekly, '每周挑战', 25, INK);
    weeklyTitle.node.setPosition(0, 18);
    const weeklyDetail = createLabel('weekly-detail', weekly, this.weeklySummary(), 15, INK_SOFT);
    weeklyDetail.node.setPosition(0, -20);
    weekly.getChildByName('label')!.active = false;
    weekly.on(
      Button.EventType.CLICK,
      () => {
        this.hideMenu();
        this.onWeekly();
      },
      this,
    );

    MODES.forEach((mode, index) => {
      const current = this.currentMode === mode.id;
      const col = index % 2;
      const row = Math.floor(index / 2);
      const button = createButton(
        `menu-${mode.id}`,
        card,
        300,
        140,
        `${current ? '● ' : ''}${mode.name}\n${mode.desc}`,
        mode.id === 'wrap' ? 22 : mode.id === 'shooter' ? 21 : 25,
        current ? ACCENT : CARD,
        current ? CARD : INK,
        current ? this.art.panelAccent : this.art.panel,
      );
      button.setPosition(col === 0 ? -165 : 165, 72 - row * 160);
      // 按钮内追加该模式的最佳成绩、游玩次数与精通等级
      const summary = createLabel(
        `menu-${mode.id}-summary`,
        button,
        this.modeSummary(mode.id),
        17,
        current ? CARD : INK_SOFT,
      );
      summary.node.setPosition(0, -52);
      button.on(
        Button.EventType.CLICK,
        () => {
          this.hideMenu();
          this.onModeChange(mode.id);
        },
        this,
      );
    });

    // 三星目标直接展示在菜单底部，开局前就给出明确追求；三星线随当天词条校准
    const goalCaption = createLabel('daily-goal-caption', card, '今日三星目标', 20, INK_SOFT);
    goalCaption.node.setPosition(0, -196);
    this.dailyGoalList().forEach((goal, index) => {
      const label = createLabel(
        `daily-goal-${index}`,
        card,
        `${'★'.repeat(index + 1)}  ${goal.score.toLocaleString()}`,
        19,
        index === 0 ? INK_SOFT : this.accent,
      );
      label.node.setPosition((index - 1) * 205, -232);
    });

    // 底部：取消 / 成就 / 玩法说明；首次进入必须选模式时保留成就和说明
    if (allowClose) {
      const close = createButton('menu-close', card, 180, 64, '取消', 25, CARD, INK, this.art.panel);
      close.setPosition(-190, -306);
      close.on(Button.EventType.CLICK, () => this.hideMenu(), this);
    }
    const achievements = createButton(
      'menu-achievements',
      card,
      180,
      64,
      '成就',
      25,
      CARD,
      INK,
      this.art.panel,
    );
    achievements.setPosition(allowClose ? 0 : -95, -306);
    achievements.on(Button.EventType.CLICK, () => this.onAchievements(), this);
    const help = createButton('menu-help', card, 180, 64, '玩法说明', 24, CARD, INK, this.art.panel);
    help.setPosition(allowClose ? 190 : 95, -306);
    help.on(Button.EventType.CLICK, () => this.openHelp(), this);

    this.menu = overlay;
    this.modeButton.active = false;
    this.restartButton.active = false;
  }

  /** 玩法说明：四种模式一句话规则 + 泡泡纸特殊泡泡图例 */
  openHelp(): void {
    if (this.help) return;
    const overlay = createStretched('help-overlay', this.node);
    overlay.on(Node.EventType.TOUCH_END, () => {}, this);
    this.addDim(overlay);

    const card = this.panel('help-card', overlay, 640, 800, false);
    align(card, { center: true });
    card.setScale(0.9, 0.9, 1);
    const cardOpacity = card.addComponent(UIOpacity);
    cardOpacity.opacity = 0;
    tween(cardOpacity).to(0.18, { opacity: 255 }).start();
    tween(card).to(0.24, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();

    const title = createLabel('help-title', card, '玩法说明', 36, INK);
    title.node.setPosition(0, 340);
    addTextShadow(title, new Color(255, 255, 255, 170), new Vec2(0, -3), 0);

    const modes = [
      '限时暴走：点 2 个以上同色泡泡，连锁与暴走冲高分',
      '无限泡泡纸：按住拖动连续捏破，捏完一张换新纸',
      '合成升级：点两个相邻同级泡泡合成，满级爆炸',
      '泡泡射击：点上方空位发射，三个同色连成一线消除',
    ];
    modes.forEach((text, index) => {
      const label = createLabel(`help-mode-${index}`, card, text, 21, index === 0 ? INK : INK_SOFT);
      label.node.setPosition(0, 282 - index * 40);
    });

    const legendTitle = createLabel('help-legend-title', card, '泡泡纸特殊泡泡', 24, INK);
    legendTitle.node.setPosition(0, 92);

    const legends = [
      '★ 星星泡泡：炸掉周围 3×3',
      '＋ 十字泡泡：炸掉上下左右四格',
      '● 彩虹泡泡：消掉棋盘上全部同色',
    ];
    legends.forEach((text, index) => {
      const label = createLabel(`help-legend-${index}`, card, text, 22, ACCENT);
      label.node.setPosition(0, 48 - index * 40);
    });

    const tip = createLabel('help-tip', card, '任务完成后可加时；每局结束会显示下一目标', 20, INK_SOFT);
    tip.node.setPosition(0, -92);
    const actTip = createLabel('help-act', card, '限时三幕：40 秒热身 → 40 秒加压 → 40 秒双倍终局', 19, INK_SOFT);
    actTip.node.setPosition(0, -140);
    const modTip = createLabel('help-mod', card, '每局开局三选一词条，每日挑战固定词条', 19, INK_SOFT);
    modTip.node.setPosition(0, -182);
    const goldTip = createLabel('help-gold', card, '限时第三幕刷新金色泡泡，点掉额外加分', 19, INK_SOFT);
    goldTip.node.setPosition(0, -224);

    const close = createButton('help-close', card, 220, 68, '知道了', 26, ACCENT, CARD, this.art.panelAccent);
    close.setPosition(0, -306);
    close.on(Button.EventType.CLICK, () => this.hideHelp(), this);

    this.help = overlay;
  }

  hideHelp(): void {
    if (!this.help) return;
    this.help.destroy();
    this.help = null;
  }

  hideMenu(): void {
    this.hideHelp();
    if (!this.menu) return;
    this.menu.destroy();
    this.menu = null;
    this.modeButton.active = true;
    this.restartButton.active = true;
  }

  /** 优先用玻璃贴图；贴图没加载时退回纯色圆角，避免面板消失 */
  private panel(name: string, parent: Node, width: number, height: number, accent: boolean): Node {
    const frame = accent ? this.art.panelAccent : this.art.panel;
    if (frame) return createGlassPanel(name, parent, width, height, frame).node;
    return createRoundRect(name, parent, width, height, 28, accent ? ACCENT : CARD);
  }

  private addDecoBubble(
    parent: Node,
    color: number,
    x: number,
    y: number,
    size: number,
    opacity: number,
  ): void {
    const frame = this.art.bubbles[color];
    if (!frame) return;
    const sprite = createSprite('deco-bubble', parent, frame, size, size);
    sprite.node.setPosition(x, y, 0);
    sprite.node.addComponent(UIOpacity).opacity = opacity;
  }

  /** 半透明深色遮罩 */
  private addDim(overlay: Node): void {
    const dim = createStretched('dim', overlay);
    const opacity = dim.addComponent(UIOpacity);
    opacity.opacity = 140;
    const sprite = dim.addComponent(Sprite);
    sprite.sizeMode = Sprite.SizeMode.CUSTOM;
    sprite.spriteFrame = this.art.white;
    sprite.color = new Color(30, 32, 70, 255);
  }
}

function starText(stars: number): string {
  const filled = Math.max(0, Math.min(3, stars));
  return '★'.repeat(filled) + '☆'.repeat(3 - filled);
}

interface AlignOptions {
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  center?: boolean;
}

/** 用 Widget 把节点贴到父节点的某个边上。ALWAYS 保证文字长度变化后仍然对齐 */
function align(node: Node, options: AlignOptions): void {
  const widget = node.addComponent(Widget);
  widget.alignMode = Widget.AlignMode.ALWAYS;
  if (options.left !== undefined) {
    widget.isAlignLeft = true;
    widget.left = options.left;
  }
  if (options.right !== undefined) {
    widget.isAlignRight = true;
    widget.right = options.right;
  }
  if (options.top !== undefined) {
    widget.isAlignTop = true;
    widget.top = options.top;
  }
  if (options.bottom !== undefined) {
    widget.isAlignBottom = true;
    widget.bottom = options.bottom;
  }
  if (options.center) {
    widget.isAlignHorizontalCenter = true;
    widget.isAlignVerticalCenter = true;
    widget.horizontalCenter = 0;
    widget.verticalCenter = 0;
  } else if (options.bottom !== undefined) {
    widget.isAlignHorizontalCenter = true;
    widget.horizontalCenter = 0;
  }
}

/** 贴底并水平偏移，用于并排的两个按钮 */
function placeBottom(node: Node, offsetX: number): void {
  const widget = node.addComponent(Widget);
  widget.alignMode = Widget.AlignMode.ALWAYS;
  widget.isAlignBottom = true;
  widget.bottom = 44;
  widget.isAlignHorizontalCenter = true;
  widget.horizontalCenter = offsetX;
}
