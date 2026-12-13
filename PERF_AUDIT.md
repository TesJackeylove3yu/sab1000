# 原区 (YuanQu) v1.5.0 性能审计与 60FPS 红线基线 (`PERF_AUDIT.md`)

> 本文档记录 V1.3.1 → V1.4.2 的既定性能优化基线，以及 V1.5.0（含 5 项视觉交互精修）在实测与构建验证下维持移动端 60FPS 的技术架构与最新指标。

---

## 1. 画质分级系统与渲染隔离 (`qualityManager`)

- **三档画质开关**：`balanced`（移动端/均衡默认）/ `ultra`（桌面高性能默认）/ `lite`（流畅节能），可在 `AuthModal` 内由游客与正式账号自由切换并持久化（另有 `auto` 自适应档位）。
- **渲染分层隔离**：
  - **图鉴/仓库网格 (`VirtualizedCardGrid` + `CardThumbnail`)**：严格仅渲染轻量静态 DOM 与 `240×320` WebP 缩略图，批处理首屏渲染上限（`24` 张起批，配合虚拟滚动），绝不绑定 `InteractiveCardTilt`、指针/陀螺仪监听、滤镜光晕或复杂渐变阴影。
  - **聚光灯特写 (`CardSpotlight` / `TenPullResults` 检视模态)**：仅对当前聚焦单卡开启 `InteractiveCardTilt`，受当前画质档位控制（流畅 `lite` 档禁用 3D 倾斜）。

---

## 2. 背景、卡包与本地字体零阻塞管线

- **静止星图网格 + 11 级钟形呼吸窗口 (`src/index.css`)**：
  - 彻底移除逐帧重绘的 CPU 粒子/星空背景及生硬窄亮条；底层 `.bg-starmap-grid` 绘制静止 `1px` 网格（`rgba(255, 255, 255, 0.30)`），表面叠加与基底同色（`#1a1a1a`）的遮盖层 `.bg-diagonal-beam`（外侧不透明度 `0.96` 使平时网格仅透出 `~1.2%`；中间开出占视口跨度 `~88%` 的 **11 级正态钟形平滑渐变透明带**，中心透出 `~30%` 网格），沿 `45deg` 对角线**仅通过 `transform: translate3d(...)` 以 `18s linear` 匀速无限平移**，绝不改动 `background-position` 或 `mask-position`。
  - 在 `[data-quality="lite"]` 与 `@media (prefers-reduced-motion: reduce)` 下移除 `.bg-diagonal-beam` 合成层并直接显示静态 `1.5%` 极淡网格。
- **7 档卡包双尺寸 WebP 预烘焙 (`scripts/preprocess-packs.mjs`)**：
  - 原始素材统一位于构建外部目录 `raw-assets/packs/`（已加入 `.gitignore`，不进入 `dist/`），通过构建前脚本统一去白底并沿撕裂线（`TEAR_LINE_RATIO = 0.0963`）生成透明边缘贴合素材：
    - 全尺寸卡包 `public/assets/packs/full/{tier}.webp`：`480×760`，单张体积控制在 `32 ~ 55 KB`。
    - 商店缩略图 `public/assets/packs/thumbs/{tier}.webp`：`180×285`，单张体积控制在 `5 ~ 7.9 KB`。
- **本地离线花体字体 (`@fontsource/pinyon-script`)**：
  - 通过 npm 本地打包 `@fontsource/pinyon-script/latin-400.css`，无任何外部 CDN 字体请求或阻塞。生产构建仅输出 `pinyon-script-latin-400-normal-*.woff2`（`39.04 kB`）与 `.woff`（`32.74 kB`）。

---

## 3. 交互响应、1.00s 撕包动画、三层星芒与无按钮陀螺仪

- **1.00s 三段式撕包动效 (`TearablePack.tsx` + `FxCanvasStage.tsx`)**：
  - 全部位移、封条掀飞、星辰光瀑（`.pack-seam-waterfall`）与中心呼吸光晕（`.pack-stage-center-bloom`，采用 `closest-side` 圆形渐变无盒边截断）仅使用 CSS `transform` 与 `opacity`，避免触发回流及高成本模糊滤镜。
  - **三层星芒 Canvas 2D 对象池粒子 (`FxCanvasStage.tsx`)**：复用全局唯一 `<FxCanvasStage>`，撕包沿封口扇形独立均匀展开（标准/均衡/极致档约 `26 ~ 40` 颗，流畅 `lite` 档保留轻量 `16` 颗且无外晕叠加）：大星芒（`14 ~ 24px` 旋转四芒/八芒星，无 `shadowBlur` 离屏模糊）、中碎屑（`6 ~ 12px` 菱形/圆光点）、小星尘（`3 ~ 5px` 伴随余晖）。
- **低延迟 3D 倾斜与无按钮静默体感 (`InteractiveCardTilt.tsx`)**：
  - 使用单 `requestAnimationFrame` 合批更新与直接 DOM CSS 变量赋值（不触发高频 React 重渲染）。
  - 移动端单卡大图默认支持手指跟手拖拽倾斜，免授权设备静默生效低通滤波 `DeviceOrientation` 陀螺仪；界面已完全删除任何「体感」按钮。
  - 组件内不耦合游戏全局状态与画质服务，保持与 `YuanQu_editor` 零依赖共享。

---

## 4. 存储 I/O 与页面生命周期管理

- **V3 增量分块存档 (`authService.ts` + `idb-keyval`)**：
  - 高频变更的热数据（金币、经验、等级、库存统计、`achievementMeta`、`xpCurveVersion`）与大体积卡包/卡牌资产分块存储，并在 `visibilitychange` 与页面卸载窗口即时刷盘，防止移动端切后台丢档。
- **离屏页面卸载 (`MainSwipeShell.tsx`)**：
  - 横向滑动切换 `商店 / 开包 / 合成 / 仓库` 时，过渡结束后卸载非激活离屏重页面以回收 DOM 节点数；各页容器统一施加 `overflow-x-hidden` 防止撕包飞条动画诱发横向滚动条。
- **移除浏览器全屏切换**：减少全屏 API 引起的移动端视口尺寸突变与浏览器重排抖动。

---

## 5. V1.5.0 实测构建体积与校验基线

以下数据均来自最终定版代码的实机与命令行校验输出：

| 检查项目 | 实测结果 |
| --- | --- |
| `npm.cmd run validate:special` | `169` 张特殊卡（6 分片），`Errors: 0` |
| `npm.cmd run check:assets` | `full=169, thumbs=169, missingThumbs=0, oversizedThumbs(>20KB)=0` |
| `npm.cmd run typecheck` | `0` 错误 |
| `npm.cmd run test` (Vitest) | **20 个测试文件全通过，89 条测试用例全通过** |
| `YuanQu_editor` `typecheck` | `0` 错误（`sync-game --check` 接口完全兼容） |
| 生产包 `dist/index.html` | `0.48 kB` (`gzip: 0.33 kB`) |
| 生产包 `dist/assets/index-*.css` | `73.52 kB` (`gzip: 13.95 kB`) |
| 生产包 `dist/assets/index-*.js` | `543.39 kB` (`gzip: 168.14 kB`) |
| 懒加载 Modal 分块 (`AuthModal` / `CardInspectModal` / `RadarZoomModal` / `FullscreenCardView`) | `17.58 kB` / `5.88 kB` / `4.03 kB` / `1.00 kB` |
| 花体字体子集 (`pinyon-script-latin-400-normal`) | `39.04 kB` (`.woff2`) / `32.74 kB` (`.woff`) |
| 浏览器实机渲染 QA (`1440×900` 桌面 / `390×844` 移动) | 零控制台/页面报错，撕包过程与全页零横向滚动溢出 |
