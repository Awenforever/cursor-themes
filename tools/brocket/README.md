# brocket 贴纸替身帧导出说明

帧来源：[brocketdesign/cat-cursor](https://github.com/brocketdesign/cat-cursor)（Windows C# 版 `windows/`，上游无 LICENSE 文件）。
`Exporter.cs` 在上游源码基础上新增 `--exportframes <dir>` 离线导出命令：调用上游 `Still.Image(Style, Act, t, heading, scale, crop, 0, false)` 逐帧渲染 11 个内置角色 × 13 个动作片段（idle / moveR / moveL / clickL / clickR / clickM / stretch / purr / roll / drag / fall / sit / sleep，300×275 RGBA）。

重建方法（Windows，无需 .NET SDK，使用 VS BuildTools 的 Roslyn csc 直接编译 net48）：

```
csc -target:winexe -unsafe+ -langversion:latest -out:CatCursor.exe ^
  -r:<.NET 4.8 运行时程序集: mscorlib/System/System.Core/System.Drawing/System.Windows.Forms/System.Web.Extensions/System.Xml/System.Xaml/System.Runtime.Serialization> ^
  -r:<WPF: WindowsBase/PresentationCore/PresentationFramework/WindowsFormsIntegration> ^
  -resource:cat.hlsl,cat.hlsl -resource:lang.<id>.json,lang.<id>.json ... -resource:<sound>.wav,<sound>.wav ... ^
  windows\*.cs
CatCursor.exe --exportframes frames
python tools/build_brocket_companions.py --frames frames
```

`build_brocket_companions.py` 裁切统一方形区域 (20,28,251×251) → 224px 帧，按 12 列 × 13 行打成 2688×2912 图集，并复用 `tools/sprite_companion.js.tpl` 生成 `sticker-*` 替身包（复用不与上游共享代码，仅打包渲染结果）。
