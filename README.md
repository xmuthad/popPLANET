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
npm run sim          # 规则模拟统计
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

- 四种模式：限时暴走（经典同色群消除 + 连锁 + 暴走）、无限泡泡纸（拖动连捏 + 特殊泡泡）、合成升级（相邻同级合成）、泡泡射击（发射三消，带瞄准虚线与颜色队列）。
- `npm test`：105 个用例通过（本轮新增 6 个）；`npm run typecheck` 通过。
- 抖音小游戏构建产物约 2.6MB（2026-12-05），appid 已写入 `build-configs/bytedance-mini-game.json`。
- 9 个音效、振动封装、碎片粒子和彩虹冲击；泡泡、背景与 HUD 为玻璃质感视觉。
- 最高分、各模式游玩次数/精通等级、音效/震动开关、分模式首次引导、后台暂停已实现；重开在分数大于 0 时二次确认。
- 四模式已在抖音开发者工具模拟器完成冒烟验证，真机听感、振动与性能仍待验证。
- 抖音登录/分享/排行榜、隐私合规与上架材料尚未接入，验收状态详见 [TODO.md](./TODO.md)。
- 第一阶段设计文档：[.trae/documents/pop-planet-phase1-core-gameplay.md](./.trae/documents/pop-planet-phase1-core-gameplay.md)。
