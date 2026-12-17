import { AudioClip, AudioSource, Node, resources } from 'cc';

export type SfxName =
  | 'tap'
  | 'pop'
  | 'chain'
  | 'super'
  | 'gameover'
  | 'button'
  | 'combo_1'
  | 'combo_2'
  | 'combo_3';

const NAMES: SfxName[] = ['tap', 'pop', 'chain', 'super', 'gameover', 'button', 'combo_1', 'combo_2', 'combo_3'];

/** 音效播放器：从 resources/audio 加载，失败时静默降级 */
export class Sfx {
  /** 关闭后所有播放请求都会被忽略，而不只是界面变灰 */
  enabled = true;
  private source: AudioSource | null = null;
  private clips = new Map<SfxName, AudioClip>();

  constructor(parent: Node) {
    const node = new Node('sfx');
    node.setParent(parent);
    try {
      this.source = node.addComponent(AudioSource);
      this.source.playOnAwake = false;
      this.source.volume = 1;
    } catch (err) {
      // 音频模块未启用时不要影响游戏启动
      console.warn('[POP] 音频模块不可用', err);
    }
  }

  async load(): Promise<void> {
    if (!this.source) return;
    await Promise.all(
      NAMES.map(
        (name) =>
          new Promise<void>((resolve) => {
            resources.load(`audio/${name}`, AudioClip, (err, clip) => {
              if (err || !clip) {
                console.warn('[POP] 音效加载失败', name, err);
              } else {
                this.clips.set(name, clip);
              }
              resolve();
            });
          }),
      ),
    );
  }

  play(name: SfxName, volume = 1): void {
    if (!this.enabled) return;
    const clip = this.clips.get(name);
    if (!clip || !this.source) return;
    try {
      this.source.playOneShot(clip, volume);
    } catch (err) {
      console.warn('[POP] 音效播放失败', name, err);
    }
  }

  /** 按连击档位播放升调的 pop；0 档沿用原始音效 */
  playCombo(level: number, volume = 1): void {
    if (level <= 0) {
      this.play('pop', volume);
      return;
    }
    const name = (`combo_${Math.min(3, Math.floor(level))}`) as SfxName;
    this.play(name, volume);
  }

  /** 切到后台时停掉正在播放的音效，回到前台不会自动重播 */
  suspend(): void {
    try {
      this.source?.stop();
    } catch {
      // 音频模块不可用时忽略
    }
  }
}
