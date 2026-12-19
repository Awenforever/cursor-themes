# 邪恶兔小兔（写实） · Windows 鼠标指针主题

> 第三套光标主题（B 贴纸套的写实姊妹版）· 写实白垂耳兔（半身）+ 真实带泥胡萝卜 · 与「邪恶兔小兔（贴纸）」同构的 17 个梗

- **主题名**：邪恶兔小兔（写实）
- **标识**：`theme.evil-bunny-realistic` · slug `theme-evil-bunny-realistic-a9d14eb8de` · 版本 `1.0`
- **发布包**：`dist/evil-bunny-realistic-windows-v1.0.zip`（sha256 见同名 `.sha256`）
- **美术来源**：Gemini 出图 d1 全套（17 张 2048×2048 纯绿底摄影感原图未随库发布；`states/*_src.png` 为写实抠图 unmix + despill 归一化后的 1024 透明底成品）

## 17 状态（梗表）

| # | 角色 | 梗 | 热点@32 |
|---|---|---|---|
| 01 | Arrow 正常选择 | 举萝卜大剑：双爪握大萝卜斜指左上，剑尖一点星光 | (3,2) 剑尖 |
| 02 | Help 帮助选择 | 挠头 + 橙色问号，无辜懵脸 | (3,2) 萝卜尖 |
| 03 | AppStarting 后台运行 | 骑萝卜火箭向左冲（尾后尘土飞扬） | (3,15) 火箭头 |
| 04 | Wait 忙碌状态 | 双手把大萝卜举过头顶转螺旋桨（环形风旋） | (16,16) 中心 |
| 05 | Crosshair 精确选择 | 四向胡萝卜十字准星，兔兔探身抱握 | (16,16) 十字中心 |
| 06 | IBeam 文本选择 | 扒在竖直萝卜柱顶探头，中段留空 | (16,16) 竖杆中心 |
| 07 | NWPen 手写 | 吐舌叼斜萝卜当笔，笔尖拖出一道墨线 | (3,26) 笔尖 |
| 08 | No 不可用 | 红色禁止环内大萝卜，兔兔在前双爪交叉成 X | (16,16) 中心 |
| 09 | SizeNS 垂直调整 | 举重过顶：双爪挺举竖直双头胡萝卜箭 | (16,16) 杆中心 |
| 10 | SizeWE 水平调整 | 双爪抓握水平双头胡萝卜箭 | (16,16) 杆中心 |
| 11 | SizeNWSE 对角调整一 | 仰头举起 ↖↘ 斜向双头胡萝卜箭 | (16,16) 杆中心 |
| 12 | SizeNESW 对角调整二 | 骑坐 ↙↗ 斜向双头胡萝卜滑梯滑下，张嘴欢呼 | (16,16) 杆中心 |
| 13 | SizeAll 移动 | 双手把四向胡萝卜十字举过头顶当风车转（环形风暴） | (16,16) 十字中心 |
| 14 | Hand 链接选择 | 举爪朝左上（粉色肉垫 + 点击星芒），另一爪叉腰 | (3,8) 爪尖 |
| 15 | UpArrow 候选选择 | 举直立萝卜如火炬（顶端星芒）仰望 | (10,3) 顶尖端 |
| 16 | Pin 位置选择 | 双爪把倒立萝卜钉下压（底尖冲击尘） | (16,29) 底尖端 |
| 17 | Person 人员选择 | 圆形徽章内的写实兔正面肖像（半眯眼）+ 肩后大萝卜 | (16,16) 中心 |

（角色序 `hand` 在 `uparrow` 前为 Windows 角色顺序；预览图/打包按该序编号，对应关系见 `artwork-manifest.json`。）

## 与既有主题/软件的关系

- 使用同一套 **通用安装向导 `JadeCursorSetup.exe`** 与 **多主题光标管家 `JadeCursorTray.exe`**（v4.0.0，来自 `cursor-butler`）：向导读取本包 `theme.json`，按 slug 独立目录安装，可与「国风玉兔」「邪恶兔小兔（贴纸）」共存并一键切换。
- 5 个动画状态（`.ani`，整图程序化动效）：Wait（轻摆+浮动，16 帧/70ms）、AppStarting（小跳 8 帧/90ms）、Help（漂浮 8 帧/100ms）、Pin（轻弹 8 帧/110ms）、No（摇头 8 帧/110ms）。
- `.cur` 内嵌 20 档原生尺寸图层（32…256 滑块档 + 72/120/168/200/216 缩放桶），热点按档等比缩放。

## 目录

```
themes/evil-bunny-realistic/
├─ tooling/            # 构建流水线（含写实绿幕抠图 matte.py：unmix + despill）
│  ├─ build_states.py  # 17 张 d1 图：缩 1024 → key_green_real → normalize 1024 + 32/64/160/320
│  ├─ hotspot_v5.py    # 热点估算 + 校准预览 previews/hotspot-review.png
│  ├─ make_ani.py      # 5 个 .ani + GIF/胶片预览
│  ├─ build_windows_cursor_17.py / validate_windows.py / check_ps1.ps1
│  ├─ build_manifest.py / render_theme_preview.py / check_small.py
│  ├─ pack_extras.py   # 菜单/调大小/检查/卸载脚本 + SHA256SUMS
│  └─ matte.py / colorkey.py / normalize.py / prepare_cursor.py
├─ states/             # 17 状态：*_src.png(1024) + 32/64/160/320
├─ hotspots.json       # 17 热点（32×32 画布）
├─ artwork-manifest.json
├─ previews/           # theme-preview.png / small-sizes.png / hotspot-review.png / anim-*-strip.png
└─ dist/
   ├─ evil-bunny-realistic-windows-v1.0.zip
   └─ evil-bunny-realistic-windows-v1.0.zip.sha256
```

## 重新构建

```bash
PY=../bunny-cursor-theme/.venv/Scripts/python.exe
$PY tooling/build_states.py                 # 需要 ../gemini-out/d1/*.jpg（2048 绿幕）
$PY tooling/hotspot_v5.py --write           # 热点 + 校准图
$PY tooling/build_manifest.py
$PY tooling/render_theme_preview.py         # previews/theme-preview.png
$PY tooling/make_ani.py                     # dist/windows/*.ani + anim-gif/
cp JadeCursor{Setup,Tray}.exe dist/windows/ # cursor-butler Release v4.0.0 资产
$PY tooling/build_windows_cursor_17.py --manifest artwork-manifest.json --output dist/windows --force
$PY tooling/validate_windows.py             # 20 档尺寸 + 热点等比：ALL PASS
powershell -ExecutionPolicy Bypass -File tooling/check_ps1.ps1   # 16 个 .ps1 语法
rm -rf dist/windows/runtime                 # 发布包不带 runtime/
$PY tooling/pack_extras.py                  # 辅助脚本 + SHA256SUMS.txt
$PY tooling/check_small.py --states-dir states --output previews/small-sizes.png
# 然后打包 zip（root: EvilBunnyRealistic-Windows-v1.0/）+ .sha256
```

## 验证记录（v1.0）

- `validate_windows.py`：17 角色 × 20 档尺寸 + 热点等比 → **ALL PASS**
- `check_ps1.ps1`：16 个 `.ps1` 语法 → **0 failed**
- `SHA256SUMS.txt`：52 个文件，解压后复验一致
- zip：`evil-bunny-realistic-windows-v1.0.zip` · 11,578,995 B · sha256 `cc07699aff4ae2f8600d9c390fd691cc2fbadce94cfccee08aaa44dd15436235`
