# 贵金属多期收益复利协同表 & 白金私募客户月报生成器 (`yield-sheet-online`)

- **在线公网访问（GitHub Pages）**：https://qianshou330-cyber.github.io/yield-sheet-online/
- **永久免费云端自动保存 & 多人实时同步（推荐 Cloudflare Workers 免费版）**：仓库已内置 `wrangler.jsonc` + `worker/`（**强一致 SQLite Durable Object + WebSocket 实时推送**，零服务器费用、永不休眠、数据永不丢失）。
- **Docker / 自有服务器部署**：仓库亦内置 `Dockerfile`（Node.js 22 + SQLite WAL + SSE），可部署到 Zeabur / Railway / 自有 VPS。

## 核心亮点

1. **多月份独立分表 + 独立统计与精简截图（已预置 11 月 & 12 月）**：
   - 顶部一键切换 `11月` | `12月` | `+ 新增月份`，已预置完整 11 月实盘数据与空白 `12月` 日历（自动标好 2026 年 12 月全部周末理财日 `12月5/6、12/13、19/20、26/27日`）。
   - **彻底隔离各月统计与导出**：切换到 `12月` 后，主表格、KPI、走势图、三档对比、客户月报、手机竖版战报、PNG/Excel 导出**仅包含 12 月当月数据，绝不混入 11 月 30 行**。
   - **快速截图自动隐藏未录入空行**：12 月初只录了前几天时，导出主表 PNG 自动隐藏未填的未来空白行，截图精炼不冗长（可在右上角设置菜单随时开关）。
   - 支持新建任意未来月份（如 2027 年 1 月），自动生成真实公历天数与周末理财日，可选「独立本金重新起算」或「承接上月底仓位继续滚存」，并可一键切换当月是否套用「首日 2 倍增配 + 第 6 天收回增配」模板。
2. **一处录入、6 表同时自动重算**：预置 `12,000 本金方案` 与 `16,000 本金方案` × `普通成员(2期)` / `推广成员(3期)` / `合伙人(4期)`，支持 `+ 新增自定义本金方案`。每日录入一次各期行情，当月 6 张表全部实时复利重算。
3. **白金私募月报风「客户汇报视图」**：
   - 顶部支持直接切换月份/方案/档位，呈现深藏青暖金抬头 + 4 大核心业绩卡 + **双矢量 SVG 图表**（净累计总收益复利曲线 + 每日收益柱状图 & 主力品种频次）+ **同本金三档收益对比条** + 明细表内嵌 Sparkbar。
   - **双规格 2x 超清导出**：一键下载当月 **「完整高清报告长图 (PNG)」**、**「750px 微信直看手机竖版战报海报 (PNG)」** 及 **Excel (`.xlsx`)**。
4. **真正的云端永久自动保存 & 跨设备实时同步**：
   - **Cloudflare Workers 免费版（首选）**：内置强一致 SQLite Durable Object（免费 5GB 存储、10 万次/天请求、永不休眠）+ WebSocket Hibernation 毫秒级全员同步 + 最近 50 次历史版本一键回滚。
   - **GitHub Pages 无缝联动云端**：配置一次仓库变量 `VITE_API_BASE`（或在页面顶部状态栏「云端自动保存设置」中填入后端地址），原 GitHub Pages 链接即可免填 Token 全员读写同一份云端数据库。
   - 同时支持右上角设置菜单一键 **导出/导入全量 JSON 备份**。

## 本地运行与测试

```bash
npm install
npm run dev            # 前端 + Node.js 本地协同后端开发模式
npm test               # 运行公式精度 + 业绩分析 + 多月变更 + Worker/Node 持久化自动化测试
npm run typecheck      # 前后端 TypeScript 类型检查
npm run typecheck:worker # Cloudflare Worker TypeScript 类型检查
npm run build
npm start              # 一体化生产服务 http://localhost:3001
```

## 1 分钟开通永久免费云端自动保存（Cloudflare Workers，推荐）

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/) → **Workers & Pages** → **Create** → **Import a repository**，选择 `qianshou330-cyber/yield-sheet-online`；
2. 构建命令填 `npm run build`，部署命令填 `npx wrangler deploy`，点击部署即可获得免费公网地址（如 `https://yield-sheet-online.<子域>.workers.dev`）；
   - （可选自动持续部署）在 GitHub 仓库 `Settings → Secrets and variables → Actions → Secrets` 填入 `CLOUDFLARE_API_TOKEN` 和 `CLOUDFLARE_ACCOUNT_ID`，以后每次 `git push` 自动更新 Worker。
3. **让原 GitHub Pages 链接也自动保存至云端**：
   - 在 GitHub 仓库 `Settings → Secrets and variables → Actions → Variables` 新增变量：
     - Name: `VITE_API_BASE`
     - Value: `https://yield-sheet-online.<子域>.workers.dev`
   - 在 `Actions` 页面重新运行一次 `Deploy to GitHub Pages` 即可。此后无论是打开 Worker 链接还是原 GitHub Pages 链接，**任何设备/微信浏览器重开均自动保存并实时同步最新数据**。

> 如部分国内网络访问默认 `*.workers.dev` 波动，可在 Cloudflare Workers 免费绑定自己的自定义域名，或将本仓库 Docker 镜像部署到 Zeabur / 自有服务器（挂载持久盘 `/app/data`），再将地址填入 `VITE_API_BASE` 即可无缝切换。
