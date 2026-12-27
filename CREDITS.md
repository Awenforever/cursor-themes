# Credits

- **国风玉兔**（jade-bunny）：原创角色与 17 状态美术，AI 生成 + 本地程序化处理（构建流水线见 `themes/jade-bunny/tooling/`）。
- **邪恶兔小兔（贴纸）**（evil-bunny-sticker）：角色灵感来自作者收藏的微信表情（小兔举萝卜的「小魔王」做派）；17 状态为基于该梗的原创二次创作（Gemini 生成 + 本地绿幕抠图/归一化/动画/打包）。
- 构建脚本派生自 [kaomei/mouse-pointer-theme-maker](https://github.com/kaomei/mouse-pointer-theme-maker)（MIT）。
- 如认为本库内容侵犯了你的权益，请提 issue 联系处理。

## 猫光标（cat-cursor）
- 原型：网页交互猫 **Cat cursor**（https://cat-cursor-xi.vercel.app ，作者 @bitan_builds）。
- 本主题 17 个姿态由该站点自带猫引擎（CatRig/CatClips）在本地离线渲染，矢量点缀与构建脚本为原创（MIT）。致敬复刻；公开发布前请确认原作者授权。

## 小行星 Orbit（orbit）与 土龙·加莱翁（galleon）
- 角色美术与动画帧：示例皮肤 `examples/orbit`、`examples/galleon` 来自 [enorsona/cat-cursor](https://github.com/enorsona/cat-cursor)（MIT License，Copyright (c) 2026 aria）。
- 本库仅做图集重排（补充水平镜像行）、生成预览图与编写独立的 sprite 跟随/互动引擎（`tools/sprite_companion.js.tpl`、`tools/build_sprite_companions.py`，MIT）；每个替身包内附上游 `LICENSE-MIT.txt`。

## Cat Cursor 贴纸风（sticker-bunny / sticker-midnight / sticker-marmalade / sticker-tuxedo / sticker-calico / sticker-siamese / sticker-smoke / sticker-fox / sticker-bear / sticker-puppy）
- 角色美术与动画：[brocketdesign/cat-cursor](https://github.com/brocketdesign/cat-cursor)（macOS/Windows 版，989★；上游仓库**没有 LICENSE 文件**，按项目所有者要求先收录，待联系作者）。
- 帧由上游 Windows C# 版渲染器离线导出（`tools/brocket/Exporter.cs` 的 `--exportframes`），本库仅裁切打包为图集并复用通用 `js-sprite` 引擎；包内 `NOTICE.txt` 记录来源与待联系状态。

## 达芙妮 Dalveny（dalveny）
- 粉白毛绒兔玩偶精灵图：[pepperannie/dalveny-pet](https://github.com/pepperannie/dalveny-pet)（上游仓库**没有 LICENSE 文件**；README 注明参考角色原有权利归相应权利人所有；按项目所有者要求先收录，待联系作者）。
