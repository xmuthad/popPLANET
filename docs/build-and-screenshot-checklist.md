# 本地构建与截图清单

## 云端构建状态

| 项目 | 结果 | 说明 |
| --- | --- | --- |
| Cocos Creator 编辑器 | 缺失 | `/Applications`、`/opt`、`/usr/local`、`/home` 下均未找到 `CocosCreator` 可执行文件 |
| Cocos CLI | 缺失 | `which CocosCreator cocos` 无结果 |
| `npm run build:douyin` | 无法执行 | 脚本指向 `/Applications/Cocos/Creator/3.8.8/...`，本环境为 Linux，退出码 127 |
| Web 构建 | 无法执行 | 仓库只有 `build-configs/web-mobile.json` 配置，仍需 Creator 生成 `build/web-mobile` |
| 现有构建产物 | 无 | 仓库与工作区均无 `build/` 目录 |

结论：本环境无法产出可安装/可预览构建，也不能据此截图；以下步骤需在本地 macOS（或装有 Creator 的机器）执行。

## 版本与前置要求

- Cocos Creator **3.8.8**（必须与 `package.json` 的 `creator.version` 一致，补丁版本不同可能触发资源重导入）。
- Node.js 22（当前验证使用 v22.23.4）。
- 首次打开 Creator 需要登录 Cocos 账号；命令行构建同样依赖本机已登录的编辑器授权。
- 抖音小游戏构建还需要：抖音开发者工具（用于真机预览），以及 `build-configs/bytedance-mini-game.json` 中的 appid `tt7c4e0af3e23d97a001`。
- 若同时需要 Web 预览：任意静态文件服务器即可（如 `python3 -m http.server`），无需额外依赖。

## 本地构建步骤（macOS）

1. 安装并启动 Cocos Dashboard，安装 Creator 3.8.8。
2. 用 Creator 打开项目根目录，等待首次资源导入完成（生成 `library/`、`temp/`）。
3. 构建 Web（用于截图/浏览器验收，最快）：
   - 菜单 `项目 -> 构建发布`，平台选 `Web Mobile`，导入 `build-configs/web-mobile.json`，方向 portrait，执行构建。
   - 或命令行：
     ```bash
     /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
       --project "$(pwd)" --build "configPath=./build-configs/web-mobile.json"
     ```
   - 产物：`build/web-mobile/`（入口 `index.html`）。
   - 预览：
     ```bash
     cd build/web-mobile && python3 -m http.server 8080
     # 浏览器打开 http://localhost:8080
     ```
4. 构建抖音小游戏（用于真机）：
   ```bash
   /Applications/Cocos/Creator/3.8.8/CocosCreator.app/Contents/MacOS/CocosCreator \
     --project "$(pwd)" --build "configPath=./build-configs/bytedance-mini-game.json"
   ```
   - 产物：`build/bytedance-mini-game/`。
   - 用抖音开发者工具「导入项目」指向该目录，生成真机预览二维码。
5. 构建后自检：`build/` 体积、入口文件存在、控制台无脚本报错、`750×1334` 竖屏无裁切。

## 截图清单（本地补）

统一要求：竖屏 750×1334；另补一张 1080×2400 长屏检查安全区。截图存到 `.screenshots/`（已在 `.gitignore` 中忽略，避免污染仓库），文件名建议按下表。

| 编号 | 界面/状态 | 进入方式 | 重点检查 | 建议文件名 |
| --- | --- | --- | --- | --- |
| 01 | 玩法选择菜单 | 启动后默认打开 | 每日/每周按钮并排、今日三星目标、成就入口、开关不溢出 | `01-menu.png` |
| 02 | 词条三选一 | 菜单选「限时暴走」 | 三张卡片纵向排列、文字不截断、点选后立即开局 | `02-modifiers.png` |
| 03 | 第一幕 | 限时模式 0–40 秒 | 状态栏「第一幕」、倒计时、能量条 | `03-act1.png` |
| 04 | 第二幕 | 限时模式 40–80 秒 | 换幕横幅「第二幕 · 加压」、六色棋盘 | `04-act2.png` |
| 05 | 第三幕 | 限时模式 80–120 秒 | 「第三幕 · 终局」、双倍提示、特殊泡泡 | `05-act3.png` |
| 06 | 加时赛 | 第三幕结束触发任务加时 | 状态栏「加时赛」、得分不再双倍 | `06-overtime.png` |
| 07 | 泡泡射击瞄准 | 菜单选「泡泡射击」后点上方空位 | 虚线落点、颜色预览、顶部三发队列 | `07-shooter-aim.png` |
| 08 | 限时结算 | 限时模式结束 | 分数/最高分/统计/下一目标/成就 toast | `08-result-timed.png` |
| 09 | 泡泡纸结算 | 无限泡泡纸 60 秒结束 | 张数、每张用时、最快一张 | `09-result-wrap.png` |
| 10 | 合成结算 | 合成升级 90 秒结束 | 合成次数、五级合成、连击 | `10-result-merge.png` |
| 11 | 射击结算 | 泡泡射击结束 | 发射/消除/连击/用时 | `11-result-shooter.png` |
| 12 | 每日挑战结算 | 菜单「每日挑战」结束 | 三颗星显示、今日最佳、下一颗星分数 | `12-result-daily.png` |
| 13 | 每周挑战结算 | 菜单「每周挑战」结束 | 本周规则、目标差值、达成奖励文案 | `13-result-weekly.png` |
| 14 | 成就徽章墙 | 菜单「成就」 | 26 条 2 列 13 行、未解锁描述、已解锁状态、返回按钮 | `14-achievements.png` |
| 15 | 连续 7 天领取 | 连续 7 天后打开成就页 | 「领取连续 7 天奖励」按钮、领取后变「已领取」 | `15-streak-claim.png` |
| 16 | 主题切换 | 成就页点已解锁配色 | HUD 强调色即时变化、使用中标记 | `16-theme.png` |
| 17 | 成就解锁 toast | 完成首个成就/十连锁 | toast 位于结算面板之上、自动消失、不遮挡按钮 | `17-achievement-toast.png` |
| 18 | 长屏安全区 | 1080×2400 设备 | 顶栏/底栏避开刘海与横条，菜单与成就卡不溢出 | `18-safari-1080x2400.png` |

补充：如果只做 Web 预览，用 Chrome DevTools 设备模拟 750×1334 截图即可；真机截图必须来自实际设备，不能用模拟器代替。
