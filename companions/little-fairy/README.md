# 小精灵 · little-fairy v8.0.0

纯矢量 3D 替身：真 3D 骨架 + 透视投影 + 椭球脸部映射 + 3D 翼/布料链 + 深度排序重绘；无图集、无网格、纯 JS，运行在 JadeCursorCompanion 的 V8/tiny-skia 管线内（opcode 1–16 + 渐变）。运行时只需 `companion.json`、`fairy.js`、`preview.png` 三件。

## 架构（`src/` 由 `tools/build.js` 确定性拼接为 `fairy.js`）
- `00_core.js`：常量、clamp/easing、xorshift 种子 RNG、3D 向量工具。
- `20_sink.js`：Canvas2D → 命令流 shim（仅 1–16），按 opcode 原子预留缓冲、溢出诊断、bbox/核心 bbox。
- `40_state.js`：调色板、姿态通道、11 个关键帧 clips（smooth/hit/out/in 缓动）、状态机、光标附近自玩导演与邻近反应、3D Verlet 链（发束/裙尾/魔杖缎带）、固定步长模拟、粒子/FX 生成。
- `60_draw.js`：根变换/相机投影 `project()`、`ik3()` 3D IK、翼/裙/躯干/四肢/魔杖/头部绘制、椭球经纬脸部（随头部 yaw/pitch/tilt 连续投影）、深度键排序、LOD/逐像素描边下限、Aura/Shadow/世界 FX、`renderFrame()`。
- `80_api.js`：`__rt` 契约、120Hz 固定步长驱动、亚像素窗口锚定与核心包络边界夹取、`__dbg` 调试钩子（仅在 `__FAIRY_DEBUG__` 加载前为真时挂载）。

## 关键行为
- 3D：`yaw` 扫 0–360° 连续投影；0° 双眼、±90° 单侧眼、180° 背面头发遮挡；翼/躯干/后发/裙片随视深换序（含偏置与稳定性），不再有 `spinSx`/`backView` 硬切。
- 动作：`idle / fly / cast / twinkle / twirl / dizzy / grabbed / tossed / rest / sleep / wake`，保留原交互与时长（twinkle 1.1s、dizzy 1.35s、wake 1.15s、tossed 1.0s、rest 1.25s→sleep、三连滚轮→dizzy）。
- 自玩：指针静止约 1.0s 后进入约 4.6s 灵性自玩窗口（8 种场景：stretch/twirl/mote/minicast/groom/bounce/peek/doze，最近 3 个不重复），活动限制在光标 92*s1 px 内；随后 rest→sleep。任何 ≥0.5px 指针移动/press/scroll/grab 立即中断自玩（`play:abort`）。
- 邻近反应：指针靠近胸口 <58*s1 px 触发 `react:peek`，高速掠过触发 `react:flinch`（带冷却）。
- 平滑/清晰：所有物理与动画在固定 1/120s 步长内推进（30/60/120/144Hz 轨迹一致）；`next()` 外层对窗口原点做整数死区锚定（`D=min(48,0.16W)`），角色在缓冲内连续亚像素绘制；屏幕边界夹取用**角色核心包络**（不含远处尾迹/粒子），夹取后 ≤4px 安全距；LOD 按 scale 分 0/1/2 档，描边有物理像素下限、细线低于阈值省略。
- 缓冲：`Float32Array(1<<19)`，按 opcode 原子 `reserve`，溢出置标志并计数，不再静默截断；正常单帧约 7–15k float（峰值 <15%）。

## 构建 / 测试 / 预览
```bash
node tools/build.js            # src → fairy.js（含版本/源码 hash 横幅）
node tools/build.js --check    # 校验生成物与源码一致
node test/run.js               # 74 项 VM 测试：契约/帧率无关/慢移/3D/锚点/动画/自玩/边缘/窗口/性能/静态门
node tools/pack.js             # 生成 dist/little-fairy-companion-v8.0.0.zip + index-entry（仅本地）
# 可视化 QA（纯软件 opcode 光栅器，需要带 Pillow+numpy 的 Python，不启动 GUI）：
node test/dump_ops.js
python test/render_ops.py test/_ops_out test/_ops_out/png 2
```
`test/render_ops.py` 仅用于开发期目检，不保证与 tiny-skia 逐像素一致；真机验证已在 `ustc-wmw` 用 helper `--reg-id little-fairy --comp-dir <dir> --sim --dump-frames` 完成：EXIT=0、1011 帧、16s、63.0 fps、WS 50.3–51.2MB，真实帧覆盖 idle/fly/cast/twinkle/twirl/dizzy/grabbed/tossed（证据在 `evidence-local/r10-20261227/comp-test/fairy_v8_real/`）；结束已执行 `JadeCursorCompanion.exe --restore` 并删除暂存目录，未改注册表/已装替身，也未触碰 `valentines`/`invictus` 焦点。多缩放/DPI 边缘矩阵由 `test/run.js` 的 `t_crisp` 覆盖，交互式预览窗与 200% 真机截图仍建议在发布前补一轮人工目检。

## 宿主契约（未改宿主）
- `globalThis.__rt`: `f32buf, btoybuf, init, resize, next, setToy, setSetting, move, press, scroll, grabH, drop, pointerDown, pointerUp, meow, trigger, state, events, size, toyInfo`。
- `next(dt,false)==='skip'`；绘制帧返回 14 段头 `state|x|y|scale|0|0|winOx|winOy|W|H|n|none,0,0,0,0,0,0||0`；`setSetting('trail', short|normal|long)` 生效。
- 只使用 opcode 1–16；不使用 `clip()`、图片、文字、模糊、GPU。`resize(w,h,sc)` 重新按 `sc*1.32` 应用内部缩放并允许窗口重新居中（菜单 0.62× 缩小路径）。

## 发布门（本轮未执行）
正式发布需另行确认：把 zip 上传到 GitHub Release `library` 标签，更新 `cursor-themes/companions.json` 与根 README，同步 NAS 镜像，处理 `375ee13` 未推送与已发布 v7 包漂移。当前仓库内 `companions.json`/根 README 仍指向已发布的 v7.0.0；`dist/` 不提交。

## 已知边界
- 宿主主窗光栅为 1× ss，极细线仍受 tiny-skia AA 限制；极低缩放（LOD2）主动省略部分装饰线。
- 宿主仍是系统 DPI v1、主屏坐标；多屏/每显示器 DPI 需宿主改动，本轮范围外。
- 未加声音/玩具/新设置项；自玩节奏暂无用户开关（可在 `40_state.js` 调整场景时长/冷却）。
- 3D 采用画家算法 + 偏置/视深换序，不含像素级 Z-buffer；极端翻滚+自遮挡的细微层序边界仍以目检为准。
