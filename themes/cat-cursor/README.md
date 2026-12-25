# 猫光标 · Cat Cursor（Windows 鼠标光标主题）

从网页交互猫 **cat-cursor**（[cat-cursor-xi.vercel.app](https://cat-cursor-xi.vercel.app)，作者 [@bitan_builds](https://x.com/bitan_builds)）复刻的一套 Windows 11 光标主题：一只黑猫剪影 + 琥珀色眼圈 + 贴纸白边，17 个系统角色全覆盖，含 5 个 `.ani` 动画。

> 本主题为**致敬复刻**：猫的 17 个姿态直接用 cat-cursor 站点自带猫引擎（`CatRig` / `CatClips`）在本地无头浏览器里离线渲染，再叠加自绘的站点同色系矢量点缀（琥珀 `#EAB73C` / 墨黑 `#050505` / 暗红 `#A32A38` / 贴纸白 `#F6F6F3`）。公开发布前请确认原作者授权；仅个人使用无碍。

## 17 个状态

| 角色 | OCR | 来源姿态 | 点缀 |
|---|---|---|---|
| Arrow 正常选择 | 32512 | 站立猫（idle） | — |
| Help 帮助选择 | 32651 | 坐姿猫 + 琥珀 `?` | 动画：`?` 浮动（8 帧） |
| AppStarting 后台运行 | 32650 | 走路循环（walk 8 帧） | 动画 |
| Wait 忙碌状态 | 32514 | 转圈（purr360 12 帧） | 动画：爱心与弧线自带 |
| Crosshair 精确选择 | 32515 | 坐姿猫 + 琥珀准星环/刻度 | — |
| IBeam 文本选择 | 32513 | 墨黑 I 字 + 猫耳 + 琥珀眼圈 | — |
| NWPen 手写 | 32631 | 抬爪猫 + 琥珀铅笔（爪握笔） | — |
| No 不可用 | 32648 | 晕倒猫（spinFall）+ 暗红禁止环斜杠 | 动画：轻晃（8 帧） |
| SizeNS / SizeWE / SizeNWSE / SizeNESW | 32645/32644/32642/32643 | 拉伸猫（stretch）沿轴旋转 + 琥珀双箭头 | — |
| SizeAll 移动 | 32646 | 坐姿猫 + 四向琥珀箭头 | — |
| Hand 链接选择 | 32649 | 伸爪猫（pawLeft） | — |
| UpArrow 候选选择 | 32516 | 坐姿猫 + 琥珀上箭头 | — |
| Pin 位置选择 | 32671 | 坐姿猫 + 琥珀定位针 | 动画：上下弹跳（8 帧） |
| Person 人员选择 | 32672 | 招手猫（wake） | — |

- `.cur`：原生 20 档尺寸层（32–256，含 1.5× 桶 72/120/168/200/216），小尺寸（32/48）走预乘 alpha + 柔和描边清晰度管线。
- `.ani`：5 个动画角色（Wait / AppStarting / Help / Pin / No），帧档 ≤128（16 位偏移上限）。

## 构建

```powershell
# 1) 重新渲染猫姿态（需要本机 Edge + Node）：cat-cursor 工程 tools/render_assets.mjs → theme/raw
# 2) 合成 cut 与 anim 帧：cat-cursor/theme/compose_states.py → theme/cut、theme/anim、hotspots.json
# 3) 拷贝 cut/anim 到本目录 states/ 后：
cd themes/cat-cursor
python tooling/build_states.py
python tooling/build_manifest.py
python tooling/make_ani.py
python tooling/build_windows_cursor_17.py --manifest artwork-manifest.json --output dist/windows --force
python tooling/validate_windows.py           # 17×20 档 .cur / 热点全 PASS
powershell -File tooling/check_ps1.ps1       # 16 个 ps1 语法 0 fail
python tooling/pack_extras.py                # 菜单/卸载/检查脚本 + SHA256SUMS
# 4) 打包（内嵌 cursor-butler v4.5.2 exe）：cat-cursor/theme/pack_zip.py → dist/cat-cursor-windows-v1.0.zip
```

## 安装

同其它主题：下载 `cat-cursor-windows-v1.0.zip` → 解压 → 双击 `JadeCursorSetup.exe`（或光标管家主窗口「主题库」一键安装）。

## 文件

- `states/`：17 角色归一化美术（`_src` 1024、`@10x` 320、`@5x` 160、`@2x` 64、`32px`）
- `states/cut/`、`states/frames/`：合成前素材与动画帧
- `previews/theme-preview.png`：17 状态总览
- `tooling/`：构建/校验脚本（派生自 `jade-bunny` 流水线，MIT）
- `dist/cat-cursor-windows-v1.0.zip` + `.sha256`
