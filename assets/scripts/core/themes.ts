/** 代码内配色主题：奖励与收藏都不依赖新增美术资源 */
export interface ThemeDef {
  id: string;
  name: string;
  /** HUD 强调色，十六进制 */
  accent: string;
}

export const THEMES: readonly ThemeDef[] = [
  { id: 'rose', name: '绯红', accent: '#ff7a8a' },
  { id: 'mint', name: '薄荷', accent: '#3ecfa2' },
  { id: 'ocean', name: '海盐', accent: '#4aa8ff' },
  { id: 'peach', name: '蜜桃', accent: '#ff9a62' },
  { id: 'lemon', name: '柠檬', accent: '#f2c94c' },
  { id: 'grape', name: '葡萄', accent: '#a06bff' },
  { id: 'ink', name: '墨蓝', accent: '#5b6cff' },
  { id: 'sakura', name: '樱粉', accent: '#ff9ecf' },
  { id: 'coral', name: '珊瑚', accent: '#ff6f61' },
];

export const DEFAULT_THEME_ID = 'rose';

export function themeById(id: string | null | undefined): ThemeDef {
  return THEMES.find((theme) => theme.id === id) ?? THEMES[0];
}

export interface ThemeState {
  unlocked: string[];
  selected: string;
}

export const EMPTY_THEME_STATE: ThemeState = {
  unlocked: [DEFAULT_THEME_ID],
  selected: DEFAULT_THEME_ID,
};

export function parseThemeState(raw: string | null): ThemeState {
  if (!raw) return { ...EMPTY_THEME_STATE, unlocked: [...EMPTY_THEME_STATE.unlocked] };
  try {
    const data = JSON.parse(raw) as Partial<ThemeState>;
    const valid = new Set(THEMES.map((theme) => theme.id));
    const unlocked = Array.isArray(data.unlocked)
      ? Array.from(new Set([DEFAULT_THEME_ID, ...data.unlocked.filter((id): id is string => typeof id === 'string' && valid.has(id))]))
      : [DEFAULT_THEME_ID];
    const selected = typeof data.selected === 'string' && unlocked.includes(data.selected)
      ? data.selected
      : DEFAULT_THEME_ID;
    return { unlocked, selected };
  } catch {
    return { ...EMPTY_THEME_STATE, unlocked: [...EMPTY_THEME_STATE.unlocked] };
  }
}

export function serializeThemeState(state: ThemeState): string {
  return JSON.stringify(state);
}

/** 解锁一个主题；已解锁时原样返回，避免重复写档 */
export function unlockTheme(state: ThemeState, id: string): ThemeState {
  if (!THEMES.some((theme) => theme.id === id) || state.unlocked.includes(id)) return state;
  return { ...state, unlocked: [...state.unlocked, id] };
}

/** 只有已解锁主题才能设为当前配色 */
export function selectTheme(state: ThemeState, id: string): ThemeState {
  if (!state.unlocked.includes(id)) return state;
  return { ...state, selected: id };
}
