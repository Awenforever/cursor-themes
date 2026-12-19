# 国风玉兔 鼠标主题 · v8.7

> 17 个 Windows 光标角色全覆盖 · 5 个程序化动画 · `.cur` 20 档原生图层 · 青花长耳玉兔

- **主题名**：国风玉兔 鼠标主题
- **标识**：`theme.jade-bunny-cursor` · slug `theme-jade-bunny-cursor-2cfc8bdeae` · 版本 `8.7`
- **发布包**：`dist/jade-bunny-cursor-windows-v8.7.zip`（sha256 见同名 `.sha256`）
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
