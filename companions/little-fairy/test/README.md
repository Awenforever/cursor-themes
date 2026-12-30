# little-fairy v8 测试与视觉 QA

## 自动测试（零依赖，Node ≥ 18）
```bash
node test/run.js
```
覆盖：
- `t_contract`：`__rt` 键、缓冲容量、14 段 header、skip、trail 设置、事件、resize 保状态。
- `t_physics`：30/60/120/144Hz 同一时间脚本下姿态/锚点一致（固定 1/120s 步长）。
- `t_slowmove`：7s 安静→rest/sleep；0.49px 不唤醒；0.6px 唤醒；0.6px/150ms 漂移不入睡。
- `t_rig`：yaw 0–360° 投影 C0；0°/±90°/180° 眼可见数量；前后景 order；各状态 FX 锚点对齐。
- `t_anim`：三连滚轮→twirl→dizzy→idle；twinkle 1.1s；自玩窗口后 rest→sleep。
- `t_behavior`：30s 安静下 ≥4 种不同自玩场景、状态∈{idle,rest,sleep}、活动在舒适区；0.6px 立即中断；邻近 peek。
- `t_crisp`：多 scale/窗口下四角边界（核心包络 ≥3.5px 屏内、窗口内）；亚像素窗口跳变 2–12 次/210px 且整数；菜单 0.62× 缩放与恢复。
- `t_perf`：300 帧混合压力无溢出、峰值 <60% 缓冲、Node VM 平均帧耗时、LOD2 预算。
- `t_static`：无 `Math.random`、无 >16 opcode、无 `clip()`、版本一致、`build.js --check`。

## 离线软件预览（不开 GUI、不改宿主）
需要带 Pillow + numpy 的 Python（本机 `D:/jade3d/venv/Scripts/python.exe`）：
```bash
node test/dump_ops.js            # 输出 yaw/look/state/preview_512 的 opcode JSON 到 test/_ops_out/
python test/render_ops.py test/_ops_out test/_ops_out/png 2
```
产物：`sheet_yaw.jpg`、`sheet_look.jpg`、`sheet_states.jpg`、`yaw_*.png`、`preview_512.png`。
`render_ops.py` 是近似光栅器（路径展平 + PIL），不是 tiny-skia 逐像素复刻；仅用于迭代造型/透视/遮挡/构图。
`preview.png` 由 `preview_512` 以 ss=3 渲染后复制（512×512 RGBA）。

## 真机验证（仅 `ustc-wmw`）
发布前在 ustc-wmw 用 helper 做真实 tiny-skia 帧导出与性能记录（不要抢占 valentines/invictus 焦点）：
```powershell
# 伪代码流程：把 {companion.json,fairy.js,preview.png} 复制到暂存目录后
JadeCursorCompanion.exe --reg-id little-fairy --comp-dir <staging> --sim --scale 100 --dump-frames <out> --exit-after 20000
# 或 preview 模式抓帧；结束后务必：
JadeCursorCompanion.exe --restore
```
核对：yaw/状态接触表、50%/100%/125%/200% 清晰度、四角边缘、fps/WS/命令数；真实桌面结果回填 CHANGELOG。

## v8.0.0 已完成的 ustc-wmw 实机记录（2026-12-30）
- 直连 SSH 会话运行 helper v5.2（`C:\Users\...\JadeCursor\JadeCursorCompanion.exe`），`--reg-id little-fairy --comp-dir <stage> --sim demo --exit-after 16000 --hint off --toy none --scale 100 --dump-frames <dir> --dump-interval 150`；480×480 舞台。
- 结果：EXIT=0；frames=1011；uptimeMs≈16001；**fps=63.0**；wsMB 50.3–51.2；privMB 36.2；101 张 BGRA + frames.csv。
- 覆盖状态：idle / fly / cast / twinkle / twirl / dizzy / grabbed / tossed（真实帧拼图与放大图在 `evidence-local/r10-20261227/comp-test/fairy_v8_real/`）。
- 收尾：`JadeCursorCompanion.exe --restore`；未改注册表/已装替身；远端暂存目录已删除；交互式预览窗/多 DPI 实拍仍待发布前人工复核（自动化矩阵 `t_crisp` 已覆盖 5 种 scale × 窗口组合）。
