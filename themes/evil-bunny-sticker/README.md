# 邪恶兔小兔（贴纸） · Windows 鼠标指针主题

> 第二套光标主题 · 萝卜是本体（它就是鼠标指针），兔兔是戏 · 17 个状态各有各的梗（v5 全套）

- **主题名**：邪恶兔小兔（贴纸）
- **标识**：`theme.evil-bunny-sticker` · slug `theme-evil-bunny-sticker-87839e83b0` · 版本 `1.0`
- **发布包**：`dist/evil-bunny-sticker-windows-v1.0.zip`（sha256 见同名 `.sha256`）
- **美术来源**：Gemini 出图 v5 全套（17 张 2048×2048 纯绿底原图未随库发布；`states/*_src.png` 为抠图归一化后的 1024 透明底成品）

## 17 状态（v5 梗表）

| # | 角色 | 梗 | 热点@32 |
|---|---|---|---|
| 01 | Arrow 正常选择 | 拔剑：双爪握萝卜大剑、挑眉坏笑、剑尖星光 | (3,3) 剑尖 |
| 02 | Help 帮助选择 | 挠头 + 问号，一脸懵 | (2,3) 萝卜尖 |
| 03 | AppStarting 后台运行 | 骑萝卜火箭向左冲（速度线+尘土） | (2,15) 火箭头 |
| 04 | Wait 忙碌状态 | 横举过头顶转螺旋桨（漩涡弧线） | (16,16) 中心 |
| 05 | Crosshair 精确选择 | 眯一只眼狙击手式瞄准十字 | (16,16) 十字中心 |
| 06 | IBeam 文本选择 | 扒着竖杆顶探头 | (16,16) 竖杆中心 |
| 07 | NWPen 手写 | 吐舌叼笔写字，拖出一道墨线 | (4,28) 笔尖 |
| 08 | No 不可用 | 红圈前抱臂鼓腮喊 NO | (16,16) 中心 |
| 09 | SizeNS 垂直调整 | 举重过顶（挺举双头箭） | (16,16) 杆中心 |
| 10 | SizeWE 水平调整 | 拔河拉横箭 | (16,16) 杆中心 |
| 11 | SizeNWSE 对角调整一 | 挂藤猴式吊在斜杆下 | (16,16) 杆中心 |
| 12 | SizeNESW 对角调整二 | 坐滑梯滑下斜箭头 | (16,16) 杆中心 |
| 13 | SizeAll 移动 | 当风车转（周围风线） | (16,16) 十字中心 |
| 14 | UpArrow 候选选择 | 举火炬：双手高举向上萝卜（尖端星光） | (12,3) 顶尖端 |
| 15 | Hand 链接选择 | 举爪点击（肉垫+星芒） | (3,15) 爪尖 |
| 16 | Pin 位置选择 | 趴杆顶双爪下压钉钉子（尖端冲击线） | (16,28) 底尖端 |
| 17 | Person 人员选择 | 圆徽章 + 半眯眼“就这？”拽脸 + 肩后大萝卜 | (16,16) 中心 |

（角色序 `hand` 在 `uparrow` 前为 Windows 角色顺序；预览图/打包按该序编号，对应关系见 `artwork-manifest.json`。）

## 与既有主题/软件的关系

- 使用同一套 **通用安装向导 `JadeCursorSetup.exe`** 与 **多主题光标管家 `JadeCursorTray.exe`**（源码见 [cursor-butler](https://github.com/Awenforever/cursor-butler)）：向导读取本包 `theme.json`，按 slug 独立目录安装，可与「国风玉兔」共存并一键切换。
- 5 个动画状态（`.ani`，整图程序化动效）：Wait（轻摆+浮动，16 帧/70ms）、AppStarting（小跳 8 帧/90ms）、Help（漂浮 8 帧/100ms）、Pin（轻弹 8 帧/110ms）、No（摇头 8 帧/110ms）。
- `.cur` 内嵌 20 档原生尺寸图层（32…256 滑块档 + 72/120/168/200/216 缩放桶），热点按档等比缩放。

## 目录

```
evil-bunny-sticker-theme/
├─ tooling/            # 构建流水线
│  ├─ build_states.py  # 17 张 v5 图：缩 1024 → 绿幕 key_green → normalize 1024 + 32/64/160/320
│  ├─ hotspot_v5.py    # v5 热点估算 + 校准预览 previews/hotspot-review.png
│  ├─ make_ani.py      # 5 个 .ani + GIF/胶片预览
│  ├─ build_windows_cursor_17.py / validate_windows.py / check_ps1.ps1
│  ├─ build_manifest.py / render_theme_preview.py / check_small.py
│  ├─ pack_extras.py   # 菜单/调大小/检查/卸载脚本 + SHA256SUMS
│  └─ colorkey.py / normalize.py / prepare_cursor.py
├─ states/             # 17 状态：*_src.png(1024) + 32/64/160/320 + cut/ + raw1024/
├─ hotspots.json       # 17 热点（32×32 画布）
├─ artwork-manifest.json
├─ previews/           # theme-preview.png / small-sizes.png / hotspot-review.png / anim-*-strip.png
└─ dist/
   ├─ windows/         # 展开的安装包内容（.cur/.ani/脚本/theme.json/exe/runtime/…）
   ├─ evil-bunny-sticker-windows-v1.0.zip
   └─ evil-bunny-sticker-windows-v1.0.zip.sha256
```

## 重新构建

```bash
PY=python
$PY tooling/build_states.py                 # 需要 17 张 2048 绿幕原图（未随库发布）
$PY tooling/hotspot_v5.py --write           # 热点 + 校准图
$PY tooling/build_manifest.py
$PY tooling/render_theme_preview.py         # previews/theme-preview.png
$PY tooling/make_ani.py                     # dist/windows/*.ani + anim-gif/
# 从 cursor-butler 发布包取 JadeCursorSetup.exe / JadeCursorTray.exe 放入 dist/windows/
$PY tooling/build_windows_cursor_17.py --manifest artwork-manifest.json --output dist/windows --force
$PY tooling/validate_windows.py             # 20 档尺寸 + 热点等比：ALL PASS
powershell -ExecutionPolicy Bypass -File tooling/check_ps1.ps1   # 16 个 .ps1 语法
$PY tooling/pack_extras.py                  # 辅助脚本 + SHA256SUMS.txt
$PY tooling/check_small.py --states-dir states --output previews/small-sizes.png
# 然后打包 zip（root: EvilBunnySticker-Windows-v1.0/）+ .sha256
```

## 验证记录（v1.0）

- `validate_windows.py`：17 角色 × 20 档尺寸 + 热点等比 → **ALL PASS**
- `check_ps1.ps1`：16 个 `.ps1` 语法 → **0 failed**
- `SHA256SUMS.txt`：392 个文件，解压后复验 392/392 一致
- `LoadCursorFromFile` 只读冒烟：17/17 可加载（`.cur` 12 + `.ani` 5）
- zip：`evil-bunny-sticker-windows-v1.0.zip` · 393 文件 · 18,096,177 B · sha256 `d0f23a8227c4d1e90032494b515256e06a215363bdadd256bad2a4bc318dd81d`（随软件 v4.0.0 重打包）
