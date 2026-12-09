# `human-card-phase0` 性能审计与重构实施计划 (`PERF_AUDIT.md`)

> 审计基准：基于仓库 `d:\gmn\1000b`（`human-card-phase0@1.4.1`）当前磁盘文件、`dist/` 构建产物及源码实测扫描。本阶段**未修改任何业务代码**，待确认本方案后按 Phase 1 ~ Phase 5 严格分步实施。

---

## 一、资源体积与首屏打包基线（实测数据）

### 1.1 JS / CSS 构建产物（`dist/`）
| 产物路径 | 体积 | 说明 |
| :--- | :--- | :--- |
| `dist/assets/index-BmzVUDN0.js` | **625.4 KB**（`640.42 kB` minified / `203.17 kB` gzip） | 单体未拆包，包含 `framer-motion` 全量运行时（约占 110–140 KB minified） |
| `dist/assets/index-BQrtQjzQ.css` | **81.2 KB**（`83.11 kB`） | Tailwind v4 + 卡片边框/爆闪样式 |
| `dist/index.html` | **0.5 KB** | 入口 HTML |

### 1.2 静态资源与运行时数据（`public/`）
| 目录 / 文件 | 文件数 | 总体积 | 单文件峰值 | 现状评估 |
| :--- | :--- | :--- | :--- | :--- |
| `public/assets/special/full/S/` | 55 个 `.webp` | **3,188.6 KB** | `148.0 KB`（`diego-maradona.webp`），另有 `albert-einstein.webp` `131.1 KB`、`cristiano-ronaldo.webp` `110.9 KB` | 部分高清图超过 `100 KB`，缺少游戏侧构建前门禁脚本 |
| `public/assets/special/full/F/` | 53 个 `.webp` | **2,282.1 KB** | `93.3 KB`（`tenghage.webp`） | 同上 |
| `public/assets/special/thumbs/S/` | 55 个 `.webp` | **436.0 KB** | `15.3 KB` | 缩略图体积控制良好（平均 ~8 KB） |
| `public/assets/special/thumbs/F/` | 53 个 `.webp` | **336.1 KB** | `14.8 KB` | 缩略图体积控制良好（平均 ~6.3 KB） |
| `public/data/special/` | 3 个 JSON | **66.7 KB** | `cards-S-000.json` `35.4 KB`、`cards-F-000.json` `30.4 KB`、`manifest.json` `0.9 KB` | 已实现 ≤100 张/片定容分片 |
| `public/data/ordinary/` | 6 个 JSON | **161.7 KB** | `story-blocks.json` `64.4 KB`、`civilizations.json` `42.0 KB`、`occupations.json` `27.0 KB`、`talents.json` `26.5 KB` | 已外置并支持 `manifest` 增量缓存 |

> **缺口**：`d:\gmn\1000b\scripts/` 目前仅有 `launch-game.mjs`（1 个文件），缺失独立的素材压缩/缩略图校验/特殊卡注册校验脚本，素材压缩目前强依赖外部编辑器仓库。

---

## 二、现有性能瓶颈与架构痛点清单（精确文件与行号）

### 2.1 `framer-motion` 重度耦合与首屏包体积膨胀（10 个文件）
以下组件均直接引入 `framer-motion`（`package.json` `^14.14.0`），导致主 JS 包达到 `625.4 KB` 且动画与 React 树/JS 弹簧调度绑定：
1. `src/components/card/InteractiveCardTilt.tsx`（L2, L58–62, L96–108）：`useMotionValue` + `useSpring` + `motion.div`。
2. `src/components/layout/MainSwipeShell.tsx`（L2, L58, L137, L450–454）：`useMotionValue` + `animate()` + `motion.div`。
3. `src/components/pack/TearablePack.tsx`（L2, L175, L246）：`motion.div` + 无限循环 `motion.span` 引导箭头动画。
4. `src/components/pack/TenPullResults.tsx`（L3, L600）：`motion.div` 逐张弹入。
5. `src/components/pack/LegendaryRevealOverlay.tsx`（L3, L139, L153, L173, L189, L205, L242, L303）：`AnimatePresence` + `LayoutGroup` + 多节点 `motion.span` 共享元素布局重排（移动端的 layout projection 计算开销极高）。
6. `src/components/card/FullscreenCardView.tsx`（L2, L30–69）：`AnimatePresence` + `motion.div` 弹窗进出场。
7. `src/components/card/RadarZoomModal.tsx`（L2, L52–79）：`AnimatePresence` + `motion.div` 弹窗进出场。
8. `src/components/layout/AuthModal.tsx`（L2, L134–156）：`AnimatePresence` + `motion.div` 弹窗进出场。
9. `src/components/profile/CardInspectModal.tsx`（L2, L96–112）：`AnimatePresence` + `motion.div` 弹窗进出场。
10. `src/components/synthesis/SynthesisClaimOverlay.tsx`（L2, L49–55）：`motion.div` 领取弹窗缩放动画。

### 2.2 高频交互写入 React State / MotionValue（非 `useRef` + `rAF` 直操 DOM）
1. **撕卡包高频重渲染**：`src/components/pack/TearablePack.tsx` L80–82, L138–140：每次 `pointermove` 都调用 `setTearProgress(nextProgress)`，以 60–120Hz 触发整棵 `TearablePack` React 重渲染并不断改写内联 `clipPath`（L231–232）。
2. **滑动切页状态与 `will-change` 耦合**：`src/components/layout/MainSwipeShell.tsx` L60–63, L228–229, L453：拖动期间混用 `useMotionValue` 与 React `isDragging` / `dragPreviewTab` 状态。
3. **3D 倾角交互**：`src/components/card/InteractiveCardTilt.tsx` L58–78：使用 `framer-motion` 内部弹簧系统而非原生 `useRef` + `requestAnimationFrame` + CSS 变量（`--rx`, `--ry`, `--hx`, `--hy`）。

### 2.3 重型多层 `box-shadow`、动画元素阴影与缺失共享 Canvas / 画质系统
- **确认现状**：全仓库已无 `backdrop-filter: blur` 与 `filter: drop-shadow`，但存在大量重型多层 `box-shadow` 及运动元素阴影：
  1. `src/index.css` L302–331：`.legendary-burst-s` 与 `.legendary-burst-f` 在 `legendaryBurstExpand`（L287–300）**`transform: scale(0.88 -> 6.4)` 剧烈放大动画过程中**，携带 **3 层大半径阴影（`36px`, `70px`, `inset 28px`）+ `border-image: conic-gradient(...)`**，是移动端揭晓瞬间的 GPU 合成杀手。
  2. `src/index.css` L145–192 & L206–224：`.rarity-frame-{F,D,C,B,A}`、`.s-card-prism-ring` 及列表态 `.rarity-frame-grid`、`.s-card-prism-ring-grid` 均携带 `16px–42px` 扩散 `box-shadow`（网格中数十张卡片同时持有阴影）。
  3. `src/components/pack/TearablePack.tsx` L28–70, L266：`glowClass` 将 `shadow-[0_22px_62px_-8px_...]` 直接挂在参与缩放/位移动画的卡包上，同时 L269–273 `.pack-foil-sheen` / L236 `.pack-prismatic-foil`（`src/index.css` L257–273）无限循环重绘 `background-position`。
  4. 悬浮按钮与弹窗阴影：`ShopView.tsx`（L113, L169 `shadow-xl`）、`TenPullResults.tsx`（L378, L415, L460, L501, L511, L621）、`SelectionControls.tsx`（L269）、`ProfileView.tsx`（L668, L700）、`CardInspectModal.tsx`（L198, L226）、`AuthModal.tsx`（L194）、`RadarZoomModal.tsx`（L73）、`SynthesisView.tsx`（L566, L856）、`SynthesisClaimOverlay.tsx`（L76）。
- **特效与画质系统缺失**：
  - 无全应用唯一的共享 `<FxCanvasStage />`（无 DPR 限制，无统一特效调度）。
  - 无 `lite` / `balanced` / `ultra` 三档自适应画质系统（无硬件启发式自动定档、无运行时 FPS 降级、无用户手动切换 UI）。

### 2.4 特殊卡扩展性不足与“双态未彻底分离”
1. **单组件混杂列表态与焦点态**：`src/components/card/HumanCardView.tsx`（400 行）同时承担 `'grid'` 和 `'full'` 渲染：
   - L88–110 `CelebrityPortraitBox` 在列表缩略态下**仍把完整的 `<CelebrityPortrait card={card} />` SVG（`src/components/card/CelebrityPortrait.tsx` L1–393）作为底图永远挂载在 `<img className="absolute inset-0 z-10">` 下方**，即使 `.webp` 加载成功也不卸载该 SVG！
   - 列表中的每张普通卡与特殊卡依然渲染完整的 6 格天赋 DOM + 完整 `RadarChartBox` SVG（`src/components/card/RadarChartBox.tsx` L55–120）+ 4 角角标 + 双线内框。
2. **伪分页而非虚拟滚动（Virtual Grid）**：
   - `src/components/profile/ProfileView.tsx` L16–17, L240–244, L621–643：`INITIAL_VISIBLE_COUNT = 24`、`LOAD_MORE_BATCH_SIZE = 24`，触底后只增不减；玩家浏览 1,000 张卡后，内存中依然挂载 1,000 个完整的 `InventoryCardItem` React 子树与 DOM。
   - `src/components/synthesis/SynthesisView.tsx` L11–12, L221–225, L793–815 存在完全相同的只增不删列表累加问题。
3. **缺少注册表（Registry）与 `FxPreset` 配方系统**：
   - `src/types/specialCard.ts` L13–54 与 `src/services/specialCardSchema.ts` L27–55：尚无 `fxPreset`、`themeVariant`、`assetKey` 等数据驱动特效配置字段，且 `RUNTIME_ALLOWED_KEYS` 为硬编码窄白名单（目前甚至未放行 `series`）。
   - `src/components/card/CelebrityPortrait.tsx` L22–120 将 10 位名人的 `CELEBRITY_SPECS` 外观参数硬编码在 TSX 组件中。

### 2.5 `idb-keyval` 持久化与旧存档结构审计
当前代码库已迭代至 V3 持久化（`src/services/authService.ts` L22–43, L539–890；`src/types/account.ts` L44–105；`src/store/useGameStore.ts` L595–655, L1820–1875）：
- **已有优势**：冷热分离（`hc:v3:meta:*` 与 `hc:v3:col_manifest:*` + `hc:v3:col_chunk:*` 每块 64 张）、增量脏块写入、500ms 防抖 + `requestIdleCallback(1000ms)` + `visibilitychange`/`pagehide` 兜底、已支持 V1 (`hc:v1:save:*`) 与 V2 (`hc:v2:meta:*`, `hc:v2:collection:*`) 自动迁移。
- **仍待优化的问题**：
  1. **冷启动分块读取方式**：`src/services/authService.ts` L751–753 `readV3CollectionItems` 通过 `Promise.all(chunkIds.map(cid => driver.get(...)))` 发起 N 次独立 `idbGet` 事务，而非 `idb-keyval` 的单事务 `getMany` 批量并发读取或首屏按需分批水合；囤积数千张卡时冷启动 IndexedDB 事务开销偏高。
  2. **普通卡/特殊卡存储冗余（仅在可选 V4 瘦身时处理）**：`StoredCollectionItem = HumanCard | StoredSpecialCardRef` 中普通卡存整份 `HumanCard`；若未来做瘦身，**严禁使用词库数组下标（array index）持久化**，只能使用稳定字符串 ID。

### 2.6 Zustand 订阅粒度、隐藏 Tab 隔离与卡包扫光重绘审计
1. **Zustand 订阅与长列表派生**：全仓未发现无 selector 的整库订阅，但存在可进一步收敛的订阅点与未 memo 化的派生计算：`MainSwipeShell.tsx`（L46）订阅了整份 `activePull` 对象引用而非 `s.activePull !== null`；`BottomNav.tsx`（L14）订阅了整份 `activePull` 而非布尔锁定态；`OpenPackView.tsx`（L58, L70）订阅整条 `legendaryQueue` 且未对 `stockedConfigs` 做 `useMemo`；`ShopView.tsx`（L149–155）`computeBuyAllShopSlotsSummary` 每次渲染重算；`ProfileView.tsx`（L324–336）批量选择统计及 `TenPullResults.tsx` 部分派生集合可补齐 `useMemo` / 原子 selector / `useShallow`。
2. **隐藏 Tab 后台重渲染与动画控制**：`MainSwipeShell.tsx` 在未滑动时已卸载非激活页，但在滑动预览/过渡期间相邻页仍会短暂挂载；需进一步确保非当前激活 Tab（特别是后台图鉴、合成、抽卡页）在抽卡或切换时不触发重型后台重渲染，且非当前页循环动画必须暂停。
3. **卡包金属箔无限重绘动画**：`src/index.css` L194–204, L257–273 `.pack-foil-sheen` 与 `.pack-prismatic-foil` 通过 `@keyframes holoSweepFlow` 无限修改 `background-position`，在移动端持续触发图层重绘（paint）；需改为伪元素 `transform: translate3d(...)` 硬件合成并在 `lite` 档及 `.tab-inactive` 下关闭。

---

## 三、分阶段重构实施路线图（Phase 1 ~ Phase 5）

### Phase 1：三档自适应画质系统 + 高频交互 rAF 改造 + CSS 阴影清理 + Zustand 与隐藏 Tab 审计 ✅ 已完成
- **完成状态与验证记录**：
  - **关键改动文件**：新增 `src/types/quality.ts`、`src/services/qualityManager.ts`、`src/__tests__/perfPhase1.test.tsx`；修改 `src/store/useGameStore.ts`、`src/App.tsx`、`src/components/layout/AuthModal.tsx`、`src/components/card/InteractiveCardTilt.tsx`、`src/components/pack/TearablePack.tsx`、`src/index.css`、`src/components/layout/MainSwipeShell.tsx`、`src/components/layout/BottomNav.tsx`、`src/components/layout/TopStatusBar.tsx`、`src/components/pack/OpenPackView.tsx`、`src/components/pack/TenPullResults.tsx`、`src/components/shop/ShopView.tsx`、`src/components/profile/ProfileView.tsx`、`src/components/profile/CardInspectModal.tsx`、`src/components/synthesis/SynthesisView.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`、`src/components/card/HumanCardView.tsx`、`src/components/card/RadarZoomModal.tsx`、`src/components/card/SelectionControls.tsx`。
  - **产物变化（`npm.cmd run build`）**：`dist/index.html` `0.46 kB`（gzip `0.33 kB`）；`dist/assets/index-DiKXOJ-j.css` `84.81 kB`（gzip `13.86 kB`）；`dist/assets/index-C_gD6_pe.js` `647.07 kB`（gzip `204.12 kB`，`framer-motion` 将于 Phase 2 卸载与弹窗拆包时移除）。
  - **验证方式**：`npm.cmd run typecheck` 0 错误；`npm.cmd run test` 全量 15 个测试文件 / 69 个测试用例 100% 通过；`npm.cmd run build` 0 报错；本地 `vite preview`（`localhost:4173`）实测桌面端（1280×800）与移动端（390×844）无横向溢出、画质切换与 `html[data-quality]` 联动正常、非激活 Tab 维持 `tab-inactive` 与卸载状态、撕包开卡流畅无控制台报错。
- **目标**：建立 `lite` / `balanced` / `ultra` 画质基础设施；消灭撕包/3D 倾角中的 React 状态高频更新、重型 `box-shadow` 与 `background-position` 无限重绘；收敛全仓 Zustand 订阅粒度并保障非激活 Tab 零后台重渲染/动画暂停；**本阶段可独立编译运行，零功能退化**。
- **改动文件清单**：
  - [新增] `src/types/quality.ts`：定义 `QualityTier`（`'lite' | 'balanced' | 'ultra'`）、`QualityConfig`（DPR 上限、是否开启粒子/全息/3D 倾角、列表最大可视图元级别）与 `QualityMode`（`'auto' | QualityTier`）。
  - [新增] `src/services/qualityManager.ts`：实现初始设备分级（检测 `prefers-reduced-motion`、`navigator.hardwareConcurrency`、`deviceMemory`、移动端 UA/指针类型）、运行期 rAF 帧率采样器（连续低 FPS 自动触发降级回调）及 `localStorage` 偏好持久化。
  - [修改] `src/store/useGameStore.ts`：增加 `qualityMode`、`effectiveQuality` 状态及切换 Action（仅内存/偏好存储，不污染玩家游戏存档）。
  - [修改] `src/components/layout/AuthModal.tsx`：在个人信息/游客面板增加画质切换选择器（自动 / 流畅 `lite` / 均衡 `balanced` / 极致 `ultra`），并收紧 Store 订阅。
  - [修改] `src/components/card/InteractiveCardTilt.tsx`：移除 `useMotionValue`/`useSpring`/`motion.div`，改用 `useRef` + `requestAnimationFrame` 直接写容器 CSS 变量 `--tilt-rx`、`--tilt-ry`、`--tilt-hx`、`--tilt-hy`，按画质 `lite` 自动禁用。
  - [修改] `src/components/pack/TearablePack.tsx`：移除拖拽期间的 `setTearProgress` 状态更新，改用 `useRef` + `rAF` 直接更新封口擦除层 `style.clipPath` 与 `data-tear-progress`，仅在撕开完成/松手复位时同步 React 状态；清理卡包动画元素上的重型 `glowClass` 阴影，改用轻边框与共享背景态；在非激活 Tab 或 `lite` 画质下关闭卡包循环动画。
  - [修改] `src/index.css`：移除 `.legendary-burst-s`/`f` 放大动画中的 3 层大阴影与 `conic-gradient` 边框图，收敛 `.rarity-frame-*`、`.s-card-prism-ring` 及弹窗/按钮阴影至移动端安全轻量级；将 `.pack-foil-sheen` 与 `.pack-prismatic-foil` 的 `background-position` 无限重绘改造为伪元素 `transform: translate3d(...)` 硬件合成动画，并在 `[data-quality="lite"]` 与 `.tab-inactive` 态关闭；新增 `--tilt-rx/--tilt-ry` CSS 3D 变换样式。
  - [修改] `src/components/layout/MainSwipeShell.tsx`、`src/components/layout/BottomNav.tsx`、`src/components/layout/TopStatusBar.tsx`、`src/components/pack/OpenPackView.tsx`、`src/components/pack/TenPullResults.tsx`、`src/components/shop/ShopView.tsx`、`src/components/profile/ProfileView.tsx`、`src/components/synthesis/SynthesisView.tsx`：全仓审计 Zustand 订阅，严禁整库订阅，统一改为原子 selector 或 `useShallow`，长列表筛选/排序/汇总补齐 `useMemo`；强化 `MainSwipeShell` 对后台非激活 Tab（图鉴、合成、抽卡、商店）的隔离，确保抽卡或切换时不触发重型后台重渲染，且非当前页循环动画必须暂停。

### Phase 2：彻底剥离并卸载 `framer-motion` + 非首屏重型弹窗 `React.lazy` 拆包 ✅ 已完成
- **完成状态与验证记录**：
  - **关键改动文件**：移除 `package.json` & `package-lock.json` 中的 `framer-motion` 依赖；重构 `src/components/layout/MainSwipeShell.tsx`（`useRef` + `rAF` 阻尼弹簧直写 `translate3d`）、`src/components/pack/LegendaryRevealOverlay.tsx`、`src/components/pack/TenPullResults.tsx`、`src/components/pack/TearablePack.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`、`src/components/card/FullscreenCardView.tsx`、`src/components/card/RadarZoomModal.tsx`、`src/components/layout/AuthModal.tsx`、`src/components/profile/CardInspectModal.tsx`、`src/index.css`；在 `src/App.tsx` 为 `AuthModal`、`CardInspectModal`、`FullscreenCardView`、`RadarZoomModal` 接入 `React.lazy` + `Suspense` 动态拆包；更新 `src/__tests__/phase3.test.tsx` 与 `src/__tests__/v14Phase4.test.tsx` 中懒加载弹窗的异步断言。
  - **产物变化（`npm.cmd run build`）**：
    - `dist/assets/index-BIj91DhY.js`：**`452.04 kB`**（gzip **`140.22 kB`**），较 Phase 1（`647.07 kB` / gzip `204.12 kB`）下降 **`195.03 kB`（-30.1%） / gzip `-63.90 kB`（-31.3%）**，转换模块数由 `2,701` 降至 `2,274`；
    - 独立动态拆包：`AuthModal-BRuLpwX4.js`（`13.43 kB` / gzip `3.81 kB`）、`CardInspectModal-B-MrI9Sk.js`（`5.70 kB` / gzip `2.00 kB`）、`RadarZoomModal-DesfbX4T.js`（`4.03 kB` / gzip `1.84 kB`）、`FullscreenCardView-tOKRs6FO.js`（`1.00 kB` / gzip `0.64 kB`）；`dist/assets/index-p9V0ns9I.css` `86.99 kB`（gzip `14.29 kB`）。
  - **验证方式**：`npm.cmd run typecheck` 0 错误；`npm.cmd run test` 全量 15 个测试文件 / 69 个测试用例 100% 通过；`npm.cmd run build` 0 报错；本地 `vite preview`（`localhost:4173`）桌面端（1280×800）与移动端（390×844）实测 `rAF` 弹簧切页、十连抽卡、卡包撕开及懒加载弹窗打开/关闭均顺滑无控制台报错。
- **目标**：用纯 CSS 动画/过渡 + `useRef`/`rAF` 替换全部 `framer-motion` 用法，从 `package.json` 彻底移除 `framer-motion`，并对非首屏重型弹窗增加 `React.lazy` 拆包，大幅削减移动端首屏 JS 体积。
- **改动文件清单**：
  - [修改] `src/components/layout/MainSwipeShell.tsx`：用 `useRef` + `rAF` 缓动函数（spring/cubic-out）直接驱动 `trackRef.current.style.transform = translate3d(...)` 替换 `useMotionValue`、`animate` 与 `motion.div`。
  - [修改] `src/components/pack/LegendaryRevealOverlay.tsx`：移除 `AnimatePresence`、`LayoutGroup` 与 `motion.span`/`motion.div`，改用轻量化 CSS transform/opacity 飞入关键帧与状态机时序（彻底消除 `LayoutGroup` 跨树 FLIP 计算开销）。
  - [修改] `src/components/pack/TenPullResults.tsx`：用 CSS `@keyframes` 弹性脉冲动画替换 `motion.div`。
  - [修改] `src/components/card/FullscreenCardView.tsx`、`src/components/card/RadarZoomModal.tsx`、`src/components/layout/AuthModal.tsx`、`src/components/profile/CardInspectModal.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`：移除 `AnimatePresence` 与 `motion.div`，改用轻量化 CSS 进退场过渡或条件渲染动画类。
  - [修改] `src/App.tsx`：对非首屏重型弹窗（`AuthModal`、`RadarZoomModal`、`CardInspectModal`、`FullscreenCardView`）增加 `React.lazy` + `Suspense` 动态拆包，压低移动端首屏 JS 体积。
  - [修改] `src/components/pack/TearablePack.tsx`：引导箭头与撕开退场改用纯 CSS `@keyframes`。
  - [修改] `package.json` & `package-lock.json`：卸载 `framer-motion` 依赖。
  - [检查/更新] 受动画或定时器断言影响的测试（如 `src/__tests__/phase2Pack.test.tsx`、`src/__tests__/phase3.test.tsx`）。

### Phase 3：全应用唯一共享 `<FxCanvasStage />` 特效舞台与 `FxPreset` 配方库 ✅ 已完成
- **完成状态与验证记录**：
  - **关键改动文件**：新增 `src/engine/fxPresets.ts`、`src/services/fxBus.ts`、`src/components/fx/FxCanvasStage.tsx`、`src/__tests__/perfPhase3.test.tsx`；修改 `src/App.tsx`、`src/components/pack/TearablePack.tsx`、`src/components/pack/LegendaryRevealOverlay.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`、`src/index.css`（将 `.legendary-burst-s`/`f` 的 `scale(6.4)` 重型放大层收敛为轻量微闪标记并保留 `data-testid` 兼容）。
  - **产物变化（`npm.cmd run build`）**：`dist/assets/index-CQ2IwKJ2.js` **`460.97 kB`**（gzip **`143.06 kB`**），仅增加 ~8.9 KB（含完整对象池 2D Canvas 舞台与 6 套 `FxPreset` 配方）；`dist/assets/index-Cr3hlZuh.css` `86.86 kB`（gzip `14.26 kB`）；懒加载弹窗分片体积保持不变。
  - **验证方式**：`npm.cmd run typecheck` 0 错误；`npm.cmd run test` 全量 16 个测试文件 / 72 个测试用例 100% 通过；`npm.cmd run build` 0 报错；本地 `vite preview`（`localhost:4173`）实测全应用仅挂载 1 个 `pointer-events: none` 的 `<canvas data-testid="fx-canvas-stage">`、画质切换同步限制 DPR、桌面端（1280×800）与移动端（390×844）撕包十连至总览响应流畅且零控制台报错。
- **目标**：全应用最多维护 **1 个** 共享 2D Canvas 实例，按画质严格限制 DPR（`lite` 关闭/≤1、`balanced` ≤1.5、`ultra` ≤2），并把所有重度爆闪/粒子/光效收口到数据化的 `FxPreset` 配方库。
- **改动文件清单**：
  - [新增] `src/engine/fxPresets.ts`：定义有限可组合、经移动端优化的 `FxPresetId` 与配方参数（如 `prism-burst`、`dark-void-burst`、`gold-ember`、`foil-spark`、`frost-halo`、`classic-none`），按画质档位自动裁剪粒子上限与渲染 pass。
  - [新增] `src/services/fxBus.ts`：轻量发布/订阅事件总线（如 `emitFx({ preset, originX, originY, kind })`），完全绕过 React state 与 Zustand。
  - [新增] `src/components/fx/FxCanvasStage.tsx`：全应用唯一的全局固定层 `<canvas>`（`pointer-events: none`），使用单个 `requestAnimationFrame` 循环（**对 `deltaTime` 做上限钳制如 `<= 33ms`，避免切后台返回时粒子异常跳变**、空闲时自动休眠停止 rAF、`visibilitychange === 'hidden'` 立即暂停、严格按 `qualityManager` 限制 DPR 上限、内置粒子对象池零 GC 抖动）。
  - [修改] `src/App.tsx`：挂载唯一 `<FxCanvasStage />`。
  - [修改] `src/components/pack/TearablePack.tsx`、`src/components/pack/LegendaryRevealOverlay.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`：接入 `emitFx()`，替代原 DOM 大阴影爆闪层，并保留 `data-testid` / 语义结构兼容测试。

### Phase 4：特殊卡注册表（Registry）+ 双态渲染拆分 + `@tanstack/react-virtual` 虚拟滚动 + `scripts/` 素材流水线 ✅ 已完成
- **完成状态与验证记录**：
  - **关键改动文件**：安装 `@tanstack/react-virtual`；新增 `src/services/specialRegistry.ts`、`src/components/card/cardFormatters.tsx`、`src/components/card/CardThumbnail.tsx`、`src/components/card/CardSpotlight.tsx`、`src/components/card/VirtualizedCardGrid.tsx`、`scripts/validate-special-registry.mjs`、`scripts/optimize-special-assets.mjs`、`src/__tests__/perfPhase4.test.tsx`；修改 `src/types/card.ts`、`src/types/specialCard.ts`、`src/services/specialCardSchema.ts`、`src/services/specialLoader.ts`、`src/components/card/CelebrityPortrait.tsx`（抽离 200+ 行硬编码配置）、`src/components/card/HumanCardView.tsx`、`src/components/layout/MainSwipeShell.tsx`、`src/index.css`、`src/components/profile/ProfileView.tsx`、`src/components/synthesis/SynthesisView.tsx`、`src/components/pack/TenPullResults.tsx`、`src/components/profile/CardInspectModal.tsx`、`src/components/card/FullscreenCardView.tsx`、`src/components/pack/LegendaryRevealOverlay.tsx`、`src/components/synthesis/SynthesisClaimOverlay.tsx`、`package.json`、`src/__tests__/v13Update.test.tsx`。
  - **产物与素材审计（`npm.cmd run build` / `validate:special` / `check:assets`）**：
    - `dist/assets/index-BssCkhaT.js` **`511.36 kB`**（gzip **`158.35 kB`**，引入 `@tanstack/react-virtual` 与双态拆分后仍较基线 `647.07 kB` 下降 `21%`）；`dist/assets/index-Cf7EQtGE.css` `87.40 kB`（gzip `14.37 kB`）；懒加载弹窗分片体积保持不变。
    - `validate:special`：校验 `108` 张特殊卡（2 个分片）**0 错误**（5 条超 `100 KB` 大图警告）；`check:assets`：`full=108`、`thumbs=108`、`missingThumbs=0`、`oversizedThumbs(>20KB)=0`、`oversizedDimFull=0`、仅 5 张 S 卡大图超 `100 KB`（`albert-einstein`、`cristiano-ronaldo`、`diego-maradona`、`edg-zmjjkk`、`neymar-jr`）。
  - **验证方式**：`npm.cmd run typecheck` 0 错误；`npm.cmd run test` 全量 17 个测试文件 / 76 个测试用例 100% 通过；`npm.cmd run build` 0 报错；本地 `vite preview`（`localhost:4173`）实测移动端（390×844）十连总览 `CardThumbnail` 普通卡 0 SVG、库存虚拟网格（2 列）上下滑动顺畅且详情 `CardSpotlight` 正常、`data-virtual-columns="4"` 桌面端（1280×800）4 列自适应正常，全链路无控制台/页面报错。
- **目标**：实现“新增特殊卡零新增组件”，彻底隔离列表轻渲染与单卡焦点炫技渲染，引入 `@tanstack/react-virtual` 将库存/合成 DOM 节点恒定限制在可视窗口内并消除移动端快滑白屏与防白闪，并补齐游戏库本地素材流水线。
- **改动文件清单**：
  - [修改] `src/types/specialCard.ts` & `src/services/specialCardSchema.ts`：扩展可选数据字段 `fxPreset?: FxPresetId`、`series?: string`、`themeVariant?: string`、`portraitMode?: 'webp' | 'svg-preset'`，更新 `RUNTIME_ALLOWED_KEYS` 与校验规则。
  - [新增] `src/services/specialRegistry.ts`：构建数据驱动的特殊卡注册表（统一索引 `id`、`legacyIds`、分片、系列 `series`、`fxPreset` 绑定与 SVG 兜底视觉参数，将 `CelebrityPortrait.tsx` 内硬编码配置抽离为数据查表）。
  - [修改] `src/services/specialLoader.ts`：对接 `specialRegistry`，支持按需懒加载与缓存。
  - [新增] `src/components/card/CardThumbnail.tsx`：图鉴/库存/合成/十连总览专用极简组件：
    - 仅加载 `thumbs/*.webp`，**不预挂载 `CelebrityPortrait` SVG**，仅在加载失败 `onError` 时才渲染轻量兜底；
    - **精简普通卡的雷达图 SVG、6 格完整天赋 DOM 及程序化头像（`WoodcutPortrait`）高频重绘**（列表态采用极简信息布局/轻量静态占位，避免滚动时高频重建复杂 SVG/DOM）；
    - 所有卡片图片增加 `decoding="async"` 与固定宽高比，纯静态轻量边框、无 `InteractiveCardTilt`、无特效订阅。
  - [新增] `src/components/card/CardSpotlight.tsx`：开包逐张/详情/全屏/合成领取专用组件（加载 `full/*.webp` 时**使用 `thumbs/*.webp` 先占位**以防止大图加载瞬间白闪，所有图片带 `decoding="async"` 与固定宽高比；激活 `rAF` 3D 倾角、绑定 `fxPreset` 高光与共享舞台粒子）。
  - [修改] `src/components/card/HumanCardView.tsx`：改造为路由/兼容壳，根据 `variant === 'grid'` 委托 `<CardThumbnail />`、`'full'` 委托 `<CardSpotlight />`，保证现有测试与调用点平滑过渡，同时逐步让页面显式使用 `<CardThumbnail />` 与 `<CardSpotlight />`。
  - [新增] `src/components/card/VirtualizedCardGrid.tsx` & [修改] `package.json`：优先引入 `@tanstack/react-virtual` 实现响应式虚拟网格，绑定实际滚动容器（`page-profile` / `page-synthesis`），**移动端设置 3~4 行 `overscan`** 防快滑白屏；同步检查并在 `MainSwipeShell` 中做好横竖手势锁轴与 `touch-action` 处理。
  - [修改] `src/components/profile/ProfileView.tsx` & `src/components/synthesis/SynthesisView.tsx` & `src/components/pack/TenPullResults.tsx`：切换至 `<CardThumbnail />` + `<VirtualizedCardGrid />`（长列表）与 `<CardSpotlight />`（焦点态）。
  - [新增] `scripts/optimize-special-assets.mjs` & `scripts/validate-special-registry.mjs`（及 `package.json` 脚本入口）：支持本地批量检验 `full/`（600×800）与 `thumbs/`（240×320）WebP 分辨率/体积上限（例如 full ≤ 100 KB、thumbs ≤ 20 KB）、缺失缩略图生成与特殊卡数据合规校验。

### Phase 5：冷启动分块读取优化 + 边界体验修补 + 编辑器兼容与 `v1.4.2` 发布 ✅ 已完成
- **完成状态与决议落地**：
  - **关键改动文件**：修改 `src/services/authService.ts`（`idb-keyval` `getMany` 单事务批量并发读取 `hc:v3:col_chunk:*` 与 `meta+manifest`，复用预加载 `manifest` 消除重复读取，并发拉取 `knownAccounts`）、`src/components/card/CardSpotlight.tsx`（切卡自动重置占位状态防止旧图闪现）、`src/components/card/VirtualizedCardGrid.tsx` & `src/components/profile/ProfileView.tsx` & `src/components/synthesis/SynthesisView.tsx`（筛选/排序变更自动复位 `scrollTop = 0`）；新增 `src/__tests__/perfPhase5.test.tsx`；升级应用版本至 `v1.4.2`（`package.json`、`package-lock.json`、`index.html`、`public/data/ordinary/manifest.json`、`public/data/special/manifest.json`）。
  - **V4 存档决策**：按决议**暂不实施 V4 存档格式升级**，保持现有 V3 分块存档稳定（仅将基于稳定字符串 ID 的紧凑化保留为远期可选项）。
  - **编辑器兼容验证**：关联仓库 `d:\gmn\sab1000-editor`（`sab1000-editor@1.2.0`）执行 `typecheck`（0 错误）、`vitest run`（5 个测试文件 / 26 个用例 100% 通过）与 `vite build`（0 报错）；158 张特殊卡及不含 Phase 4 新增可选字段的编辑器导出格式 100% 兼容主仓库运行时与 `validate:special`。
  - **全量门禁结果（`v1.4.2`）**：`npm.cmd run validate:special`（158 张特殊卡 / 6 分片 0 错误）、`npm.cmd run check:assets`（`full=158` / `thumbs=158` / `missingThumbs=0` / `oversizedThumbs=0`）、`npm.cmd run typecheck`（0 错误）、`npm.cmd run test`（18 个测试文件 / 80 个测试用例 100% 通过）、`npm.cmd run build`（0 报错，`dist/assets/index-Dy2ejxyW.js` `511.89 kB` / gzip `158.55 kB`，`dist/index.html` 与子路径 `/sab1000/` 兼容）。

---

## 四、Phase 1 ~ Phase 5 最终重构前后对比总结（已结项）

| 维度 | 优化前基线（`v1.4.1`） | 优化后终态（`v1.4.2`） | 核心收益 |
| :--- | :--- | :--- | :--- |
| **首屏主包体积** | `640.42 kB`（gzip `203.17 kB`，2,701 模块） | **`511.89 kB`**（gzip **`158.55 kB`**，2,287 模块）+ 5 个按需懒加载弹窗分片 | 彻底卸载 `framer-motion`；主包压缩 **-128.5 kB（-20.1%）**，gzip **-44.6 kB（-22.0%）**；弹窗代码零首屏阻塞 |
| **高频交互 & 动画机制** | `framer-motion` 弹簧 / `setTearProgress` 60Hz 重渲染 / `background-position` 无限重绘 / `scale(6.4)` 3 层大阴影 | `useRef` + `rAF` 直写 DOM / CSS 伪元素 `translate3d` / `[data-quality="lite"]` 与 `.tab-inactive` 暂停 | 消除拖拽与倾角交互中的 React 重渲染与持续图层重绘 |
| **特效与自适应画质** | 无统一画质分级；重型 DOM 爆闪层 | `lite` / `balanced` / `ultra` 三档（含 FPS 有限窗口自动降级）+ 全应用唯一 `<FxCanvasStage />` | 严格限制 DPR（1 / 1.5 / 2）、对象池零 GC、`dt <= 33ms` 钳制、空闲停表 |
| **长列表与双态渲染** | 累加哨兵挂载全量 DOM；列表态每卡完整 6 格天赋 + 雷达 SVG + 预挂载名人 SVG | `@tanstack/react-virtual` 虚拟网格（移动 4 行 overscan）+ `CardThumbnail` 极简卡 + `CardSpotlight` `thumbs` 先占位 | 1,000+ 张库存下 DOM 恒定 ≤ 36 卡；列表普通卡 0 SVG；切换筛选自动回顶 |
| **冷启动读取与扩展性** | N 次独立 `idbGet` 事务读 V3 chunk；名人配置硬编码组件 | `idb-keyval` `getMany` 单事务批量读取（2,500 卡 40 块 1 次批量完成）+ 数据驱动 `specialRegistry` | 冷启动事务开销大幅下降；100% 兼容 `sab1000-editor` 与 `/sab1000/` 部署 |

---

## 五、每阶段验收标准（固定门禁）
每个 Phase 完成后均执行：
1. `npm.cmd run typecheck`（TypeScript 严格模式 0 错误）
2. `npm.cmd run test`（Vitest 全量测试 100% 通过）
3. `npm.cmd run build`（Vite 生产包 0 报错，逐阶段跟踪 `dist/assets/*.js` 体积下降与渲染路径优化）
4. 启动本地服务并做桌面/移动端实机浏览器流畅度自检，汇报本阶段改动内容与流畅度验证方式。
