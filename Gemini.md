# Project Rules
- 核心产品设计与数值规范以根目录的 `PROJECT BLUEPRINT.md` 为唯一准绳。
- 技术栈固定为 Vite + React 19 + TypeScript (Strict) + Tailwind CSS + Framer Motion + Zustand + Vitest（Phase 3 需安装 `idb-keyval`）。
- 严格按 Phase 0 -> Phase 4 分阶段交付；每个 Phase 完成后运行 `npm.cmd run test` 和 `npm.cmd run build`（Windows PowerShell 需用 `npm.cmd`）并启动本地 dev server 做桌面/移动端截图自检。