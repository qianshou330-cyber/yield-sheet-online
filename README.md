# 贵金属多期收益复利协同表 & 白金私募客户月报生成器 (`yield-sheet-online`)

- **在线公网直接访问（GitHub Pages）**：https://qianshou330-cyber.github.io/yield-sheet-online/
- **零服务器云端自动保存（推荐 · GitHub 仓库直连）**：数据直接存于本仓库 `data/workbook.json`——**无需注册 Cloudflare 或任何第三方服务器**，所有人打开原链接免登录自动拉取最新云端数据，管理员本机填 1 次 GitHub Token 后编辑即自动防抖提交上云，且自动带无限 Git 历史版本回滚！
- **可选免 Token 多人实时后端**：仓库亦内置 `worker/`（Cloudflare Workers SQLite + WebSocket）与 `Dockerfile`（Node.js 22 + SQLite WAL + SSE）。

## 核心亮点

1. **GitHub 仓库直连云端自动保存（零额外平台、永久免费不休眠）**：
   - **查看/截图零门槛**：任何设备、手机微信、客户打开 `https://qianshou330-cyber.github.io/yield-sheet-online/` 都会自动从本仓库 `data/workbook.json` 拉取最新数据（内置 GitHub API → Raw → jsDelivr 三级容灾加速）。
   - **编辑自动上云**：点击顶部状态栏 → 在「GitHub 仓库直连」中粘贴 1 次仅限本仓库 `Contents: Read and write` 的 Fine-grained Token（仅保存在本机浏览器，不上传、不写入链接），此后修改单元格自动合并防抖提交到 GitHub，并支持在「历史」抽屉中回滚任意云端提交版本。
   - 推送至 `data/**` 已配置 `paths-ignore`，日常录入数据不会触发无谓的 GitHub Pages 重构。
2. **多月份独立分表 + 12 月独立统计与精简截图**：
   - 顶部一键切换 `11月` | `12月` | `+ 新增月份`，已预置完整 11 月实盘数据与空白 `12月` 日历（自动标好 2026 年 12 月周末理财日 `12月5/6、12/13、19/20、26/27日`）。
   - 切至 `12月` 后，主表格、KPI、走势图、三档对比、客户月报、手机竖版战报、PNG/Excel 导出**严格仅统计 12 月当月数据，绝不混入 11 月 30 行**。
   - **快速截图自动隐藏未录入空行**：12 月初只填了几天时，导出的 PNG 自动隐藏未来空白行，图片精炼紧凑。
3. **一处录入、6 表同时自动重算**：预置 `12,000 本金方案` 与 `16,000 本金方案` × `普通成员(2期)` / `推广成员(3期)` / `合伙人(4期)`，支持 `+ 新增自定义本金方案`。
4. **白金私募月报风「客户汇报视图」**：支持直接切月、2x 超清完整报告长图 (PNG)、750px 微信手机竖版战报 (PNG) 与 Excel (`.xlsx`)，以及全量 JSON 备份导入/导出。

## 30 秒开启 GitHub 仓库直连自动保存（无需任何服务器）

1. 打开 [GitHub Fine-grained Token 创建页](https://github.com/settings/personal-access-tokens/new)：
   - **Repository access** 选 `Only select repositories` → 仅勾选 `yield-sheet-online`；
   - **Repository permissions** → **Contents** 设为 `Read and write`；
   - 点击 **Generate token** 并复制。
2. 打开 [yield-sheet-online](https://qianshou330-cyber.github.io/yield-sheet-online/)，点击顶部状态栏 → 粘贴 Token → 点「保存配置」（或「保存并立即上传当前数据」）。
3. 完成后顶部亮起绿灯 **`GitHub 云端自动保存`**，以后每次录入行情都会自动保存到云端 `data/workbook.json`，任意手机/微信/电脑重开链接都是最新数据！

## 本地运行与测试

```bash
npm install
npm run dev              # 前端 + Node.js 本地协同后端开发模式
npm test                 # 运行公式精度 + 业绩分析 + 多月隔离 + GitHub直连 + Worker/Node 持久化测试
npm run typecheck        # 前后端 TypeScript 类型检查
npm run typecheck:worker # Cloudflare Worker TypeScript 类型检查
npm run build
npm start                # 一体化生产服务 http://localhost:3001
```
