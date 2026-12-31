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
- `little-fairy` 小精灵 v8.5.0（替身库安装包 `little-fairy-companion-v8.5.0.zip`，2,606,197 B，sha256 `31188e9d…`）：**Gemini V8 四视图真 3D 重建版（动作修复 + 丝滑度升级）**——以 Gemini 生成的 V8 四视图（front/back/left/right）为唯一形象基准：超算重建的高模四视图 + SkinTokens 52 骨绑定 + Kimodo 72 条动作重定向，再压成 9,999 三角 / 9,686 顶点 / 52 骨低模并烘焙 1024² 贴图（Solidify 0.006 → Voxel 0.007 → Decimate 10000 → Smooth 1 → Smart UV → Cycles selected-to-active 烘焙 → 权重 DataTransfer）；`fairy.js` 3,440,217 B 自包含内嵌蒙皮网格与 72 动作 30fps 关键帧（int16 四元数 + 根位移），JS 端每帧四元数 slerp/骨骼层级矩阵/线性混合蒙皮/透视投影/顶点光照后经 opcode 21 一次提交纹理三角网格（helper ≥ v5.1.0；`atlas=fairy_tex.png` cols/rows=1，1024²）。**自动演绎**：待机循环 1–2 遍后随机抽选一条未重复动作演绎（loop 类 1–2 遍、一次性类播完即止），动作间 0.40s 姿态交叉淡入淡出（smoothstep quaternion slerp + 根位移插值），大部分动作结束回到待机再抽下一条；玩家仍可拖拽/跟随光标偏转、左键下一动作 / 右键上一动作 / 滚轮手动切换（手动选中后至少播 1–2 遍再自动继续），透明背景。**8.3.0 动作升级**：6 条坐/卧类动作替换为真实坐姿/卧姿/举臂变体（#06 侧坐、#14 俯卧、#24 盘坐、#30 双臂上举、#48 俯卧、#61 紧凑盘坐）。**8.4.0 丝滑度升级**：全部 clip 旋转关键帧角速度限幅（≤840°/s，`4v/despike_clips.py`），消除 #16/#27/#54/#18 的单帧瞬跳。**8.5.0**：#04 curious_forward_lean 用原提示词新种子 s4404（lean 0.73，适度前倾低头）替换原直立动作（原 clip 备份 `4v/glb_orig/`）。真机实测 62.9–63.3 fps / WS≈52.6 MB（480×480 `--sim fairy --scale 150`，6s 与 30s 长跑 uptime 29920ms / 末态 idle / wsMB 50.2；`t6/evidence/sim12_sheet.jpg`、sim11 长跑）；Node 72 动作全过（1.21 ms/帧）、60–90s 自动演绎 5,401 帧 0 异常。已知限制：脚部略方、裙摆边缘偶有小缺口、低模飘带在 #15 弯腰时体素合并成竖板（lite 4v 观感尚可）；初筛 A 48 / B 23 / C 1（#15），accepted 仍 0。
- 历史：v8.4.0（`little-fairy-companion-v8.4.0.zip`，2,605,582 B，sha256 `c7923461…`）角速度限幅；v8.3.0（`little-fairy-companion-v8.3.0.zip`，2,605,502 B，sha256 `5abe0368…`）6 条坐/卧动作 remix；v8.2.0（`little-fairy-companion-v8.2.0.zip`，2,605,103 B，sha256 `f656ef7d…`）自动演绎 + 交叉淡出；v8.1.0（`little-fairy-companion-v8.1.0.zip`，2,604,119 B，sha256 `7527b4db…`）高保真低模（9,999 三角，Voxel 0.007+Smooth 消除翅膀环纹）；v8.0.0（`little-fairy-companion-v8.0.0.zip`）首版低模（5,948 三角）；v7.0.0（`little-fairy-companion-v7.0.0.zip`，181,517 B，sha256 `83c8f581…`）猫同款矢量轮廓/填充重画版；v6.1.0 N2 真 3D 贴图版（opcode 21）；v6.0.0 真 3D 未贴图骨架；v5.0.0 真分层切图；v4.1.0 软边形变；v4.0.0 肢体软边形变；v3.0.0 恢复 N2 原画图集；v2.0.0 纯矢量；v1.1.0 演示包。源码见 [`companions/little-fairy/`](companions/little-fairy/)（`companion.json` + 自包含 `fairy.js` + 贴图图集 `fairy_tex.png` + `preview.png`）。
