# Changelog — little-fairy

## 8.0.0 — 2026-12-30
**3D 矢量骨架 + 透视投影重写，生产级替身升级**

- 渲染：真 3D 骨架/关节（root/spine/head/四肢/翼/杖/裙环）与 `project()` 弱透视相机（F=260，抬升 0.18rad）；`ik3()` 解析 3D 双骨 IK；椭球经纬脸部（az/el 曲面片 + 投影特征），随头部 yaw/pitch/tilt 连续变形；0° 双眼、±90° 侧面单眼、180° 头发自然遮挡，移除 `spinSx` 与 `backView > 0.5` 硬切。
- 3D 翼（4 片铰链 3D 叶片 + 翼脉）、3D 裙子环片、3D 躯干/裙片凸包、3D 四肢/魔杖；发束/裙尾/魔杖缎带改为 3D Verlet 链（根固定 3D 关节、重力/风/头球碰撞、dt 正确阻尼），旋转/拖拽/抛掷时与本体不再脱锚；FX 锚点（wandStar/wingTip/head/chest）统一由同一帧投影计算。
- 深度排序：每部件带 3D 锚点视深 + 微偏置，柔性层序随转身自动换序（正面翼在后、背面翼/后发在前；正面裙片盖腿、背面后裙盖腿，修掉裙前白色三角穿帮）。
- 动作：姿态通道 + 11 个关键帧 clips（`idle/fly/cast/twinkle/twirl/dizzy/grabbed/tossed/rest/sleep/wake`），支持 `smooth/hit/out/in/linear` 缓动；叠加层呼吸/翼颤/视线扫视/耳抖/呆毛/腮红/口型；保留全部原状态计时与交互语义。
- 自玩与邻近：指针静止约 1.0s 后在光标 92*s1 px 舒适区内进行约 4.6s 灵性自玩（8 场景去重、冷却 0.12–0.26s），随后 rest→sleep；任何 ≥0.5px 移动/press/scroll/grab 立即中断并 0.12s 混合回 idle；靠近/高速掠过触发 `react:peek`/`react:flinch`。
- 平滑/稳定：固定 1/120s 子步（30/60/120/144Hz 轨迹一致）；xorshift 种子 RNG（`__dbg.setSeed` 可复现）；窗口原点整数死区锚定（`D=min(48,0.16W)`）+ 角色核心包络边界夹取（忽略远处尾迹/粒子，四边 ≥4px，最多 5 次修正迭代）；`resize` 重新居中且保留状态。
- 清晰/性能：整体视觉比例放大约 18%（scale 系数 1.12→1.32）、头更大（13.2/12.6/12.0）、腿更短更 Q、四肢加粗、翅膀更大更清晰、光环收敛；LOD 0/1/2 像素感知档位与描边下限；`rgba` 缓存；按 opcode 原子预留缓冲 + 溢出计数 + 峰值统计（正常 ~7–15k float/帧，峰值 <3% 容量）；移除 12/17/18/20/21 等未用 shim 分支与死代码。
- 工具/交付：`src/` 模块化 + `tools/build.js` 确定性拼接、`tools/pack.js` 生成确定性 zip 与 index 片段、`test/run.js` 74 项自动测试、`test/dump_ops.js` + `test/render_ops.py` 软件预览渲染器；重生成 512 `preview.png`；`companion.json` 8.0.0。
- 验证：新测试 74/74 通过；旧 `fairy_verify.js` 全过（慢移/0.49px 不醒/漂移不睡 + 4 组 scale/窗口四角全 none 14 段头 + 交互五态）；离线软件预览检查 yaw 0–360°、头部注视、11 态；**ustc-wmw 真实 helper v5.2 实机**（`--reg-id little-fairy --comp-dir … --sim --dump-frames`，480×480 stage、scale 100）：EXIT=0、1011 帧、16.0s、**63.0 fps**、WS 50.3–51.2MB、priv 36.2MB；101 帧真实 tiny-skia BGRA 覆盖 idle/fly/cast/twinkle/twirl/dizzy/grabbed/tossed，目检无糊边/错位/穿帮；已 `--restore` 并清理暂存目录，未改注册表/已装替身。证据：`evidence-local/r10-20261227/comp-test/fairy_v8_real/`（real_sheet.jpg / real_zoom_idle.png / frames.csv / summary.txt / _old_fairy_verify.out）。
- 未做：宿主 helper/C# 修改、商店索引/README 切换、GitHub/NAS 上传、push/Release。

## 7.0.0 — 2026-12-26
- 纯矢量逐帧重绘替代图集/网格；11 态、10 条 2D Verlet 链、8 个 idle 微动作。
- 后续修复 `375ee13`（2026-12-30）：慢移 0.5px 唤醒、边缘窗口夹取、14 段 header、hint 元数据统一 `ring`（未重建 v7 发布包）。
