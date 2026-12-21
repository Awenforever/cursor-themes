# 国风玉兔 鼠标主题 · v8.8

> 17 个 Windows 光标角色全覆盖 · 5 个程序化动画 · `.cur` 20 档原生图层 · 青花长耳玉兔

- **主题名**：国风玉兔 鼠标主题
- **标识**：`theme.jade-bunny-cursor` · slug `theme-jade-bunny-cursor-2cfc8bdeae` · 版本 `8.8`
- **发布包**：`dist/jade-bunny-cursor-windows-v8.8.zip`（sha256 见同名 `.sha256`）
- **美术**：AI 生成 + 本地程序化处理（原创角色「国风玉兔」）

## 内容

- 17 个 `.cur`（Arrow / Help / AppStarting / Wait / Crosshair / IBeam / NWPen / No / SizeNS / SizeWE / SizeNWSE / SizeNESW / SizeAll / UpArrow / Hand / Pin / Person），每个内嵌 20 档尺寸（滑块 15 档 32–256 + 缩放桶 72/120/168/200/216）
- 5 个 `.ani`：Wait（16 帧/70ms）、AppStarting（8 帧/90ms）、Help（8 帧/100ms）、Pin（8 帧/110ms）、No（8 帧/110ms）
- 安装：解压发布包 → 双击 `JadeCursorSetup.exe`（通用安装向导，读取包内 `theme.json`）；或脚本方式 `install-current-user-*.ps1` / `restore-default.ps1`

## 目录

```
jade-bunny/
├─ states/     # 17 状态：*_src.png(1024) + 32/64/160/320 表示
├─ previews/   # 主题总览、小尺寸可读性、动画胶片、热点校准等
├─ hotspots.json / artwork-manifest.json
├─ tooling/    # 构建流水线（build_states / make_ani / build_windows_cursor_17 / validate_windows / pack_extras）
└─ dist/       # jade-bunny-cursor-windows-v8.7.zip (+ .sha256)
```

## 版本记录

- **v8.7 → v8.8**（2026-12-21）：小尺寸清晰度修复——32/48px 图层改用「预乘 alpha 抗锯齿下采样 + 柔和描边增强」（替换原先 32px 硬阈值 1px 增强，消除灰晕与锯齿感）；Wait/AppStarting/Help/Pin/No 的 32/48 动画帧同法处理；主题包内嵌光标管家 v4.3.0（手形光标跟随主题 + Win11 指针尺寸兜底）。17 张美术设计未变。
