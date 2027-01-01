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
- `little-fairy` 小精灵 v8.9.0（替身库安装包 `little-fairy-companion-v8.9.0.zip`，2,609,977 B，sha256 `6a60938b…`）：**B 类精修二轮**——#18 静谧漂浮入睡（微垂首放松轻晃）、#19 背身回望（侧身→背身→回眸），其余 70 条与 8.8.0 相同；`fairy.js` 仍 3,439,645 B；初筛 **A 67 / B 4（#07,#22,#58,#65）/ C 1（#15）**；accepted 72/72。
- `little-fairy` 小精灵 v8.8.0（替身库安装包 `little-fairy-companion-v8.8.0.zip`，2,610,403 B，sha256 `20d3180e…`）：**B 类动作精修（8.7.0 基线上 3 条 B→A）**——#16 振翅回旋（双臂高举旋转）、#44 振翅急停（展臂后仰急停）、#63 垂眸沉思（俯首合手）；其余 69 条与 8.7.0 相同；`fairy.js` 仍 3,439,645 B；初筛 A 65 / B 6 / C 1（#15）；B 6 条（#07,#18,#19,#22,#58,#65）经新提示词重生成复核未优于原动作而保留原版；accepted 72/72。
- `little-fairy` 小精灵 v8.7.0（替身库安装包 `little-fairy-companion-v8.7.0.zip`，2,609,832 B，sha256 `da501c48…`）：**Gemini V8 四视图真 3D 重建版（动作精修二轮）**——Gemini V8 四视图为唯一基准：超算重建高模四视图 + SkinTokens 52 骨绑定 + Kimodo 72 动作重定向 → 9,999 三角 / 9,686 顶点 / 52 骨低模 + 1024² 烘焙贴图（Solidify 0.006 → Voxel 0.007 → Decimate 10000 → Smooth 1 → Smart UV → Cycles 烘焙 → DataTransfer 权重）；`fairy.js` 3,439,645 B 内嵌蒙皮网格与 72 动作 30fps 关键帧（int16 四元数 + 根位移），JS 端 slerp/层级矩阵/线性蒙皮/透视/顶点光照后 opcode 21 单次提交（helper ≥ v5.1.0；`atlas=fairy_tex.png` cols/rows=1）。**自动演绎**：待机 1–2 遍 → 随机不重复动作（loop 类 1–2 遍、一次性类一遍）→ 65% 回待机/35% 接续，动作间 0.40s 姿态交叉淡出；左键/右键/滚轮手动切换、拖拽/跟随偏转；透明背景。演化：8.3.0 6 条坐/卧 remix；8.4.0 角速度限幅 ≤840°/s；8.5.0 #04 前倾；**8.6.0** 新提示词精修 8 条（#06 蜷坐 #14 侧卧 #24 抱膝 #26 张臂仰面 #30 单手挥手 #41 俯身轻抚 #48 仰躺 #69 单脚平衡）；**8.7.0** 第二轮新提示词精修 6 条（#08 斜向俯冲 #31 提裙屈膝礼 #37 高抬腿小跑 #45 俯冲 #61 抱膝打盹 #72 后仰大笑）。真机实测 62.8–63.9 fps / WS≈52.5 MB（`--sim fairy` 6s/30s、交互会话实时运行 run2–run5、解锁桌面像素目检 `t6/evidence/desktop_real/run4_*.jpg` 与 `run5_*_v860.jpg`、注册表安装路径加载）；Node 72 动作全过（1.17–1.75 ms/帧）、自动演绎长跑 0 异常。初筛 **A 62 / B 9 / C 1（#15）**；accepted 72/72（用户 2026-12-31 验收；B/C 为近似/已知瑕疵）。已知限制：脚部略方、裙摆偶有小缺口、#15 低模飘带体素合并成竖板（lite 4v 尚可）；B 9 条（#07,#16,#18,#19,#22,#44,#58,#63,#65）细节仍近似。
- 历史：v8.6.0（`little-fairy-companion-v8.6.0.zip`，2,609,193 B，sha256 `4ce902f1…`）新提示词精修 8 条；v8.5.0（`little-fairy-companion-v8.5.0.zip`，2,606,197 B，sha256 `31188e9d…`）#04 前倾修复；v8.4.0（`little-fairy-companion-v8.4.0.zip`，2,605,582 B，sha256 `c7923461…`）角速度限幅；v8.3.0（`little-fairy-companion-v8.3.0.zip`，2,605,502 B，sha256 `5abe0368…`）6 条坐/卧动作 remix；v8.2.0（`little-fairy-companion-v8.2.0.zip`，2,605,103 B，sha256 `f656ef7d…`）自动演绎 + 交叉淡出；v8.1.0（`little-fairy-companion-v8.1.0.zip`，2,604,119 B，sha256 `7527b4db…`）高保真低模（9,999 三角，Voxel 0.007+Smooth 消除翅膀环纹）；v8.0.0（`little-fairy-companion-v8.0.0.zip`）首版低模（5,948 三角）；v7.0.0（`little-fairy-companion-v7.0.0.zip`，181,517 B，sha256 `83c8f581…`）猫同款矢量轮廓/填充重画版；v6.1.0 N2 真 3D 贴图版（opcode 21）；v6.0.0 真 3D 未贴图骨架；v5.0.0 真分层切图；v4.1.0 软边形变；v4.0.0 肢体软边形变；v3.0.0 恢复 N2 原画图集；v2.0.0 纯矢量；v1.1.0 演示包。源码见 [`companions/little-fairy/`](companions/little-fairy/)（`companion.json` + 自包含 `fairy.js` + 贴图图集 `fairy_tex.png` + `preview.png`）。
