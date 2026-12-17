# POP！解压星球

抖音小游戏：9×9 棋盘，包含限时暴走、无限泡泡纸、合成升级、泡泡射击四种玩法。

## 环境

- Cocos Creator 3.8.8
- Node.js 22
- 发布目标：抖音小游戏，竖屏

## 常用命令

```bash
npm install          # 安装依赖
npm test             # 运行 vitest 单元测试
npm run typecheck    # 类型检查（core + Cocos 层）
npm run sim          # 规则模拟统计（三幕占比 / 词条 / 泡泡纸张数）
npm run art          # 重新生成泡泡/背景贴图
npm run audio        # 重新生成点击/消除/连锁等 WAV 音效
npm run build:douyin # 命令行构建抖音小游戏
```

`build:douyin` 默认使用 macOS 上的 Cocos Creator 3.8.8 安装路径，其他环境请改 `package.json` 中的命令。

## 目录

```
assets/
  main.scene              入口场景，Canvas 上挂载 GameApp
  resources/art/          泡泡、背景、玻璃面板、白色遮罩贴图
  resources/audio/        点击、消除、连锁、超级消除等音效
  scripts/core/           纯逻辑，不依赖 cc，可脱离编辑器测试
  scripts/game/           Cocos 视图层：棋盘、动画、HUD
tests/                    vitest 单元测试
tools/                    贴图生成、规则模拟
build-configs/            抖音小游戏构建配置
settings/                 Cocos 项目设置
```

`build/`、`library/`、`temp/`、`profiles/`、`node_modules/` 为生成目录，不纳入版本库。根目录 `NewProject/` 是新建项目时的残留，仅含 Cocos 生成的 library/temp/profiles，可安全删除。

## 当前状态

- 四种模式：限时暴走（三幕结构 + 连锁 + 暴走）、无限泡泡纸（60 秒冲刺，捏完一张自动换纸）、合成升级（相邻同级合成）、泡泡射击（发射三消，带瞄准虚线与颜色队列）。
- 开局词条：12 个词条（能量、巨群、连锁、彩虹、加时、六色等），普通模式每局随机三选一，每日挑战使用当天固定词条；`npm run sim` 可按词条分别跑数据。
- 限时三幕：0–40 秒五色热身、40–80 秒第六色加压、80–120 秒得分/能量双倍并刷新特殊泡泡；HUD 显示当前幕，时间延长类词条会等比放宽幕次边界，任务加时进入补时并按普通倍率结算，避免分数全部堆到第三幕。
- 幕内大招：每幕开始重置能量，每幕最多触发一次；能量满时触发，换幕仍未满则自动补发，触发后进入 8 秒狂热，HUD 与音效以「第 N 幕大招」提示；`npm run sim` 输出每幕大招次数与总次数。
- 无限泡泡纸按「张」记录：结算显示张数、每张用时与最快一张，菜单同时保留最快一张 / 最多张数 / 最高总分三项最佳。
- `npm test`：133 个用例通过（本轮新增 5 个）；`npm run typecheck` 通过。
- `npm run sim` 当前参考：幕内大招 3.00 次/局（每幕 1/1/1，大招后狂热 8 秒），狂热覆盖约 28%，三幕得分占比约 36% / 21% / 43%，单局约 125 秒，泡泡纸约 6.8 张/局；补时与大招保底结果也会一并输出。
- 抖音小游戏构建产物约 2.6MB（2026-12-05），appid 已写入 `build-configs/bytedance-mini-game.json`。
- 9 个音效、振动封装、碎片粒子和彩虹冲击；泡泡、背景与 HUD 为玻璃质感视觉。
- 最高分、各模式游玩次数/精通等级、音效/震动开关、分模式首次引导、后台暂停已实现；重开在分数大于 0 时二次确认。
- 四模式已在抖音开发者工具模拟器完成冒烟验证，真机听感、振动与性能仍待验证。
- 抖音登录/分享/排行榜、隐私合规与上架材料尚未接入，验收状态详见 [TODO.md](./TODO.md)。
- 第一阶段设计文档：[.trae/documents/pop-planet-phase1-core-gameplay.md](./.trae/documents/pop-planet-phase1-core-gameplay.md)。
