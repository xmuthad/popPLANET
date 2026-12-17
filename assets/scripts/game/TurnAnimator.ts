import { Vec3 } from 'cc';
import { comboPitchLevel } from '../core/combo';
import { TurnResult } from '../core/engine';
import { ArtSet } from './Art';
import { BoardView } from './BoardView';
import { FxLayer } from './FxLayer';
import { Haptics } from './Haptics';
import { Sfx } from './Sfx';
import { INK, INK_SOFT, ACCENT } from './ui';

/** 按顺序播放一个回合：消除 → 下落 → 消除 …… */
export class TurnAnimator {
  private board: BoardView;
  private fx: FxLayer;
  private onScore: () => void;
  private sfx: Sfx;
  private haptics: Haptics;
  /** 暴走发生时通知外部（能量条、加时、音效等） */
  onOverdrive: () => void = () => {};
  /** 需要把逻辑棋盘重新同步到画面（死局重排） */
  onReshuffle: () => void = () => {};

  constructor(board: BoardView, onScore: () => void, art: ArtSet, sfx: Sfx, haptics: Haptics) {
    this.board = board;
    this.onScore = onScore;
    this.fx = new FxLayer(board.node, art);
    this.sfx = sfx;
    this.haptics = haptics;
  }

  /** shouldStop 返回 true 时立即停止，用于重开新局 */
  async play(result: TurnResult, shouldStop: () => boolean, combo = 1): Promise<void> {
    for (const event of result.events) {
      if (shouldStop()) return;
      if (event.kind === 'fall') {
        await this.board.playFall(event.moves);
        continue;
      }
      if (event.kind === 'reshuffle') {
        this.onReshuffle();
        continue;
      }
      if (event.kind === 'overdrive') {
        const center = this.centroid(event.cells);
        this.fx.overdriveBurst(center);
        this.fx.shake();
        this.sfx.play('super');
        this.haptics.vibrate('heavy');
        this.fx.floatText(center, `暴走 +${Math.round(event.score * result.scoreMultiplier)}`, 56, ACCENT);
        this.onOverdrive();
        await this.board.playPop(event.cells);
        continue;
      }

      const center = this.centroid(event.cells);
      const pitch = comboPitchLevel(combo + event.chain - 1);
      if (event.isSuper) {
        this.fx.rainbowBurst(center);
        this.sfx.playCombo(pitch, 0.5);
        this.sfx.play('super');
        this.haptics.vibrate('heavy');
      } else if (event.chain > 1) {
        this.fx.popBurst(center, true);
        this.sfx.playCombo(pitch, 0.8);
        this.sfx.play('chain', 0.85);
        this.haptics.vibrate('medium');
      } else {
        this.fx.popBurst(center, false);
        this.sfx.playCombo(pitch, 0.8);
        this.haptics.vibrate('light');
      }

      const shownScore = Math.round(event.score * result.scoreMultiplier);
      this.fx.floatText(
        center,
        event.chain > 1 ? `+${shownScore}  ×${event.chain}` : `+${shownScore}`,
        event.chain > 1 ? 46 : 34,
        event.chain > 1 ? INK : INK_SOFT,
      );
      this.onScore();
      await this.board.playPop(event.cells);
    }
  }

  private centroid(cells: number[]): Vec3 {
    const sum = new Vec3();
    for (const i of cells) sum.add(this.board.localPositionOf(i));
    return sum.multiplyScalar(1 / Math.max(cells.length, 1));
  }
}
