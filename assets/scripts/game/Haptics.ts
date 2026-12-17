export type HapticLevel = 'light' | 'medium' | 'heavy';

interface TtVibrate {
  vibrateShort?: (options?: { type?: string }) => void;
  vibrateLong?: (options?: Record<string, unknown>) => void;
}

interface WebNavigator {
  vibrate?: (pattern: number | number[]) => boolean;
}

/** 振动反馈：抖音优先用 tt 接口，浏览器退化为 navigator.vibrate */
export class Haptics {
  /** 关闭后直接返回，不调用任何振动接口 */
  enabled = true;

  vibrate(level: HapticLevel = 'light'): void {
    if (!this.enabled) return;
    try {
      const tt = (globalThis as { tt?: TtVibrate }).tt;
      if (tt) {
        if (level === 'heavy' && tt.vibrateLong) {
          tt.vibrateLong({});
          return;
        }
        if (tt.vibrateShort) {
          tt.vibrateShort({ type: level });
          return;
        }
      }

      const nav = (globalThis as { navigator?: WebNavigator }).navigator;
      if (nav?.vibrate) {
        nav.vibrate(level === 'heavy' ? 30 : level === 'medium' ? 18 : 10);
      }
    } catch {
      // 不支持振动的环境直接忽略
    }
  }
}
