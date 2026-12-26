# cursor-themes · 光标主题库

Windows 11 鼠标光标主题的公开主题库。每套主题 = 17 个光标角色（`.cur` / `.ani`）+ `theme.json` + 发布包 zip；配套软件 **光标管家 (Cursor Butler)** 的「主题库」会读取本仓根目录的 [`themes.json`](themes.json) 在线列出并一键安装。

## 主题一览

| id | 名称 | 版本 | 一句话 |
|---|---|---|---|
| `cat-cursor` | 猫光标 | 1.0 | 从网页里跳出来的黑猫（cat-cursor 复刻）· 17 状态覆盖 · 5 个动画 · 贴纸白边 + 琥珀点缀 |
| `evil-bunny-sticker` | 邪恶兔小兔（贴纸） | 1.0 | 萝卜是本体、兔兔是戏 —— 17 个状态各有各的梗 · 贴纸粗描边 |
| `evil-bunny-realistic` | 邪恶兔小兔（写实） | 1.5 | 原梗 GIF 的绒毛兔本兔（4 张参考图锚定）—— 17 个瞬间各有梗 · 写实摄影质感 |
| `jade-bunny` | 国风玉兔 | 8.7 | 青花长耳玉兔 · 17 角色 + 5 动画 · 原生 20 档尺寸 |

- 预览：[猫光标](themes/cat-cursor/previews/theme-preview.png) · - 预览：[邪恶兔小兔（贴纸）](themes/evil-bunny-sticker/previews/theme-preview.png) · [邪恶兔小兔（写实）](themes/evil-bunny-realistic/previews/theme-preview.png) · [国风玉兔](themes/jade-bunny/previews/theme-preview.png)
- 目录：`themes/<id>/`（`states/`、`previews/`、`hotspots.json`、`artwork-manifest.json`、`tooling/`、`dist/`）

## 安装主题

**推荐**：安装 [光标管家 · Cursor Butler](https://github.com/Awenforever/cursor-butler) → 主窗口「主题库」→ 一键安装/更新。

**手动**：下载对应发布包 zip → 解压 → 双击 `JadeCursorSetup.exe` → 选大小/选项 → 开始安装（全程无需管理员权限；多套主题可共存，在「光标管家」里一键切换）。

## themes.json（软件读取的索引）

```json
{
  "schema": 1,
  "updated": "2026-12-20",
  "themes": [
    {
      "id": "evil-bunny-sticker",
      "name": "邪恶兔小兔（贴纸）",
      "version": "1.0",
      "summary": "…",
      "size": 18096177,
      "sha256": "d0f23a82…",
      "zip": "https://github.com/Awenforever/cursor-themes/releases/download/library/evil-bunny-sticker-windows-v1.0.zip",
      "preview": "https://github.com/Awenforever/cursor-themes/blob/main/themes/evil-bunny-sticker/previews/theme-preview.png"
    }
  ]
}
```

字段：`id`（唯一标识，与主题 slug/名匹配用）、`name`、`version`（与主题 `theme.json` 的 version 一致）、`summary`、`size`（字节）、`sha256`（zip 校验）、`zip`（下载地址）、`preview`（预览图）。

## 新增一套主题

1. 在 `themes/<新id>/` 放入构建资产与 `dist/<包名>.zip`（包内须有 `theme.json` + 17 个角色文件 + 通用 `JadeCursorSetup.exe`/`JadeCursorTray.exe` + `SHA256SUMS.txt`）
2. 在 `themes.json` 的 `themes` 数组追加一项（填好 `sha256` 与 `size`）
3. 提 PR / 直接提交。

构建流水线与校验脚本见各主题 `tooling/`（`build_states.py` → `make_ani.py` → `build_windows_cursor_17.py` → `validate_windows.py` → `check_ps1.ps1` → `pack_extras.py`）。

## License / Credits

- 构建脚本：MIT（见 [LICENSE](LICENSE)）
- 美术：见 [CREDITS.md](CREDITS.md)

## companions.json（光标替身索引，v4.6.0+）

光标管家「主题库」的「替身」分区读取本仓根目录 [`companions.json`](companions.json)：列出可用替身（`id/name/version/summary/engine/size/sha256/zip/preview/builtin`）。内置替身 `cat-cursor`（名称「猫」，原版引擎）随管家分发，`builtin: true` 且 `zip` 为空；第三方替身包以 zip 形式发布（含 `companion.json` + JS 引擎文件 + `preview.png`），安装到 `%LOCALAPPDATA%\JadeCursor\Companions\<id>\`。

当前替身：
- `cat-cursor` 猫（内置）：原版 cat-cursor 引擎，毛线球 / 小老鼠 / 纸团玩具。
- 内置 3D 猫（PawCursor 1.5.4 · MIT · 随管家内置，`builtin: true`）：`paw-black` 黑猫、`paw-orange` 橘猫、`paw-white` 白猫·灰心、`paw-calico` 三花、`paw-silver-tabby` 美短·银虎斑、`paw-mackerel` 狸花、`paw-siamese` 暹罗猫、`paw-tuxedo` 奶牛猫、`paw-ragdoll` 布偶猫、`paw-blue` 英短蓝猫、`paw-golden` 金渐层、`paw-silver` 银渐层（`engine: paw-3d`，无需下载安装，替身库可直接「应用」）。
- `little-fairy` 小精灵 v4.1.0（替身库安装包 `little-fairy-companion-v4.1.0.zip`，465917 B，sha256 `2d7614e9…`）：新增头部绕颈分件（点头/歪头/惊讶晃动，闭眼遮罩同步旋转），叠加 v4.0.0 权杖手臂/垂手/双腿与 v3 全身形变；4.0.0 历史（`little-fairy-companion-v4.0.0.zip`，465,581 B）：**用户选定的 N2 正常比例银蓝星夜精灵原画** + 肢体级分件形变（helper opcode 18）：权杖手臂绕肩抬臂施法/摆动、前视垂手反向摆动、双腿绕髋踢蹬/垂摆，叠加 v3 的 7 视角无缝切换/交叉淡化、4 翼拍打收拢、发丝裙摆摆动、身体弯曲、眨眼闭眼与 11 态动作控制器（悬浮/飞行/施法/闪耀/旋转/眩晕/拖拽/抛落/困倦/星云小睡/唤醒）+ 施法光点路径/星环/Zzz；热点提示 `wand`。
  历史：v3.0.0（`little-fairy-companion-v3.0.0.zip`，465,016 B）恢复 N2 原画 + opcode 17 整图形变：源码见 [`companions/little-fairy/`](companions/little-fairy/)（`companion.json` + 自包含 `fairy.js` + 7 方向 3D 立绘图集 `fairy_atlas.png` + `preview.png`）；**用户选定的 N2 正常比例银蓝星夜精灵原画**（非替换画风）：7 个真实 3D 渲染视角随朝向无缝切换/交叉淡化，新增 helper opcode 17 网格形变（4 翼拍打/收拢、发丝与裙摆摆动、身体弯曲）+ 眨眼/闭眼、柔和光晕与星屑；保留程序化 2.5D 动作控制器 11 态（悬浮待机/飞行/施法/闪耀/旋转/眩晕/拖拽/抛落/困倦/星云小睡/唤醒）与施法光点路径、星环、Zzz；热点提示 `wand`。
