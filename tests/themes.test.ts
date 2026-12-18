import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THEME_ID,
  EMPTY_THEME_STATE,
  THEMES,
  parseThemeState,
  selectTheme,
  serializeThemeState,
  themeById,
  unlockTheme,
} from '../assets/scripts/core/themes';

describe('主题收藏', () => {
  it('默认只有绯红主题且可以正常选中', () => {
    expect(EMPTY_THEME_STATE.unlocked).toEqual([DEFAULT_THEME_ID]);
    expect(EMPTY_THEME_STATE.selected).toBe(DEFAULT_THEME_ID);
    expect(themeById('not-exist').id).toBe(DEFAULT_THEME_ID);
    // 每个主题都有合法的十六进制强调色
    for (const theme of THEMES) {
      expect(theme.accent).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('解锁后才能切换，重复解锁不会重复写入', () => {
    let state = { ...EMPTY_THEME_STATE, unlocked: [...EMPTY_THEME_STATE.unlocked] };
    expect(selectTheme(state, 'mint')).toBe(state);
    state = unlockTheme(state, 'mint');
    expect(state.unlocked).toContain('mint');
    expect(unlockTheme(state, 'mint')).toBe(state);
    expect(selectTheme(state, 'mint').selected).toBe('mint');
    expect(selectTheme(state, 'not-exist')).toBe(state);
    expect(unlockTheme(state, 'not-exist')).toBe(state);
  });

  it('主题存档可以持久化，未知主题与非法选中会回退', () => {
    const state = selectTheme(unlockTheme({ ...EMPTY_THEME_STATE, unlocked: ['rose'] }, 'ocean'), 'ocean');
    const parsed = parseThemeState(serializeThemeState(state));
    expect(parsed).toEqual(state);

    const bad = parseThemeState(JSON.stringify({ unlocked: ['ocean', 'nope'], selected: 'nope' }));
    expect(bad.unlocked).toEqual(['rose', 'ocean']);
    expect(bad.selected).toBe('rose');
    expect(parseThemeState('not json').selected).toBe('rose');
  });
});
