/** 模式精通等级：按累计游玩次数划分，菜单上展示进度感 */
export type Mastery = '青铜' | '白银' | '黄金';

export const SILVER_PLAYS = 5;
export const GOLD_PLAYS = 15;

export function masteryOf(plays: number): Mastery {
  if (plays >= GOLD_PLAYS) return '黄金';
  if (plays >= SILVER_PLAYS) return '白银';
  return '青铜';
}

/** 距离下一等级还差多少局；已经黄金时返回 null */
export function nextMastery(plays: number): { level: Mastery; remaining: number } | null {
  if (plays >= GOLD_PLAYS) return null;
  if (plays >= SILVER_PLAYS) return { level: '黄金', remaining: GOLD_PLAYS - plays };
  return { level: '白银', remaining: SILVER_PLAYS - plays };
}
