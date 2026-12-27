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
- `little-fairy` 小精灵 v7.0.0（替身库安装包 `little-fairy-companion-v7.0.0.zip`，181,517 B，sha256 `83c8f581…`）：**猫同款矢量轮廓/填充重画版**——像内置猫一样改用 2D 矢量渲染（helper tiny-skia 路径/渐变，零图集、零 3D 网格、helper 无需改动）：每帧由姿势骨架（呼吸/重心/头歪/IK 双臂双腿/4 翼/大眼表情）＋ 贝塞尔轮廓/渐变重画全部部件：银蓝卷发（刘海分缕+高光+呆毛）、精灵耳+弹簧耳坠、大眼虹膜渐变/双高光/睫毛、星夜渐变高-low 开衩裙（褶皱/银边/内衬/星光）、心形领胸衣（胸高光/银边/V 线/腰链/胸星）、月牙权杖（细弧月+四芒星+宝石+蝴蝶结+飘带）、4 片半透明翼（翼脉+星点）、袖带/手镯/脚链/手指；灵动：随机眨眼+连眨、耳抖、眼神追鼠标、8 种 idle 随机小动作（扇翅/转腕/歪头/呆毛/轻摆/微笑眯眼/小弹跳/星芒闪）、10 条 Verlet 弹簧链（发束/侧发/裙尾/权杖飘带）、挤压拉伸弹簧、伪 3D 转体（横向压缩+背面后脑勺）、11 态表情（闭眼睡/笑眼/惊讶/蚊香眼/张嘴/哈欠）。实测 60.7 fps / WS 43 MB（3D 版 55 fps / 77 MB）。历史：v6.1.0 N2 真 3D 贴图版（opcode 21）；v6.0.0 真 3D 未贴图骨架；v5.0.0 真分层切图；v4.1.0 软边形变；v3.0.0 恢复 N2 原画图集。
- 历史：v4.1.0（`little-fairy-companion-v4.1.0.zip`，465,917 B）N2 原画 + opcode 18 软边形变（权杖手臂/垂手/双腿/头部分件）；v4.0.0 肢体软边形变；v3.0.0（`little-fairy-companion-v3.0.0.zip`，465,016 B）恢复 N2 原画 + opcode 17 整图形变。源码见 [`companions/little-fairy/`](companions/little-fairy/)（`companion.json` + 自包含 `fairy.js` + 部件图集 `fairy_parts.png` + `preview.png`）。
- `orbit` 小行星 Orbit v1.0.0（`orbit-companion-v1.0.0.zip`，583,459 B，sha256 `f5997661…`）：来自 MIT 开源项目 [enorsona/cat-cursor](https://github.com/enorsona/cat-cursor) 的示例角色「小行星 Orbit」（图集逐帧，MIT © 2026 aria）。漂浮小行星：追着光标飘（左右朝向行做水平镜像），左键「跃动」、右键「眨眼」、滚轮旋转、快速来回晃鼠标「摇晃」、按住拖拽跟随、松手弹跳；光标静止 2.6 s 打盹、10 s 睡着（Zzz）；`js-sprite` 引擎直接走 helper opcode 12 图集精灵（12 帧 × 112 px，9 行含镜像行，1344×1008）。
- `galleon` 土龙·加莱翁 v1.0.0（`galleon-companion-v1.0.0.zip`，795,919 B，sha256 `d5655919…`）：同一 MIT 项目的图片动画角色「ガレヲン · 土龙」（图集逐帧）。八向踱步（E/SE/S/SW/W/NW/N/NE 独立行 + 镜像行）、左键挥手、右键咧嘴笑、中键抬手、双击「发呆→咧嘴→扭扭舞→眨眼」连招、滚轮伸展、拖拽跟随、松手扭扭舞；静止 3 s 趴下、11 s 睡熟（Zzz）；12 帧 × 160 px，24 行含镜像行，1920×3840。
  两者均由 [`tools/build_sprite_companions.py`](tools/build_sprite_companions.py) 从上游 `sprite.png` 生成（补镜像行 + 生成 `preview.png` + 注入 `tools/sprite_companion.js.tpl` 通用引擎），每个包内含上游 `LICENSE-MIT.txt`。实测 helper 63 fps（valentines，图集加载正常，Win32 层 480×480 仿真与真机桌面均验证）。
- **Cat Cursor 贴纸风 10 只**（`sticker-*`，各 1.0.0，`js-sprite`）：来自高星无许可证项目 [brocketdesign/cat-cursor](https://github.com/brocketdesign/cat-cursor)（989★）的 Windows C# 版。用上游自带的 3D 矢量骨架渲染器离线导出 11 个内置角色 × 13 个动作片段（[`tools/brocket/Exporter.cs`](tools/brocket/Exporter.cs) 新增 `--exportframes`，裁切 224px 方帧，12 列 × 13 行 = 2688×2912 图集），再由通用 `js-sprite` 引擎驱动：奔跑/蹦跳跟随（左右各一套原生朝向帧，无镜像）、左键左拍、右键右拍、中键双拍、滚轮伸懒腰/呼噜爱心、快速晃鼠标翻滚、拖拽拎起、松手跌落眩晕、静止打盹/睡熟、双击「左拍→双拍」连招。角色：`sticker-bunny` 兔兔（1,389,475 B）、`sticker-midnight` 黑猫 Midnight（1,491,687 B）、`sticker-marmalade` 橘猫（1,898,965 B）、`sticker-tuxedo` 燕尾猫（1,833,437 B）、`sticker-calico` 三花（1,645,189 B）、`sticker-siamese` 暹罗（1,788,490 B）、`sticker-smoke` 灰虎斑（1,904,275 B）、`sticker-fox` 小狐（1,792,059 B）、`sticker-bear` 小熊（1,152,001 B）、`sticker-puppy` 小狗（1,549,398 B）；每个包含 `NOTICE.txt` 说明上游无 LICENSE 文件、按项目所有者要求暂先收录待联系作者。valentines helper 真机 `--sim demo` 62.8 fps 与抽帧验证（bunny/midnight）、桌面截图（星形提示 + 兔兔跟随）通过。
- `dalveny` 达芙妮 Dalveny v1.0.0（`dalveny-companion-v1.0.0.zip`，1,831,150 B，sha256 `5846fd8d…`）：粉白毛绒兔玩偶，来自 [pepperannie/dalveny-pet](https://github.com/pepperannie/dalveny-pet) 的透明精灵图（8 列 × 11 行 192×208 帧，取前 9 行姿态行，补边为 208 方帧 → 1664×1872 图集，含 `NOTICE.txt` 说明上游无 LICENSE）。idle / 右跑 / 左跑、挥手、开心跳、委屈、等待、专注、发呆；映射：左键挥手、右键委屈、中键跳、双击「挥手→跳」、滚轮专注/等待、晃鼠标连跳、拖拽挥手、松手下落跳、静止等待→睡着。实测 helper 62.6 fps 与抽帧/桌面验证。
