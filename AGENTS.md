# AGENTS.md — 智能体接手与协作规范 (`yield-sheet-online`)

本文件供任意 AI 编程智能体（Antigravity、Claude Code、Codex、Cursor 等）在接手 `qianshou330-cyber/yield-sheet-online` 时自动读取执行。

---

## 1. 接手任务必做 3 步（强制）

1. **先拉取最新代码与记忆**：
   ```bash
   git pull --ff-only
   ```
2. **完整阅读 [MEMORY.md](./MEMORY.md)**：掌握当前版本、4 大视图架构、全部已拍板的产品与报销口径铁律，以及 12+ 条历史踩坑记录（避免改坏已修复功能）。
3. **如在具备平台私有技能的环境中运行**：同时执行私有技能 `yield-sheet-memory` 以获取仅对项目所有者可见的私有运维热备/升级手顺（私有技能与本仓库均**不保存明文密码**）。

---

## 2. 不可违背的 5 条红线

1. **零隐私泄漏（本仓库为公开仓库）**：
   - 严禁提交真实业务 Excel/CSV 账单、真实成员手机号、真实中文备注名、真实汇总账目数字、服务器密码、公网服务器 IP 或同机其他私有服务信息。
   - 单测数据必须使用脱敏合成手机号（如 `13800000001`）和 RFC 5737 文档测试 IP（如 `203.0.113.10`）。
2. **100% 自托管零外链**：禁止引入外部 CDN 字体、脚本或样式；所有依赖必须本地打包自托管。
3. **数据表物理隔离与零数据丢失**：
   - `workbook_state`（贵金属收益表）与 `reimbursement_state`（报销统计）严格物理隔离，改动报销功能不得触碰收益表逻辑与数据，反之亦然。
   - 覆盖重导或清空报销记录时，必须保留用户已手工设置的 `aliases`（中文备注名）。
4. **每次功能/修复发版必须更新大白话说明**：
   - 递增 `shared/releaseNotes.ts` 中的 `CURRENT_APP_VERSION`，在 `RELEASE_NOTES` 最顶部新增通俗大白话的「新增 / 改进 / 修复」条目，并同步更新 `tests/fontsAndFormat.test.ts`。
5. **保持记忆同步**：任务产生新的产品决策、财务口径调整、踩坑记录或发版记录时，**同步更新 `MEMORY.md`** 并随本次提交一起 `commit + push`。

---

## 3. 提交前必跑验收清单

```bash
# 类型检查（前端 + Node 服务端 + Cloudflare Worker）+ 全部单测 + 生产构建
npm run typecheck && npm run typecheck:worker && npm test && npm run build

# 确认仓库中无任何 .xlsx 账单文件
find . -maxdepth 3 -name "*.xlsx" -not -path "./node_modules/*"
```

- 凡涉及 UI、字体、布局或 PNG/Excel 导出改动，须启动本地构建产物（隔离临时 `DATA_DIR`）做 Playwright 端到端验证并目检截图（确认 `0` 外部请求、`0` 控制台/页面报错、无截断与对比度瑕疵）。
- 注意：启动 Playwright 测试含 `/api/events` SSE 的页面时，Chromium 需带 `--disable-dev-shm-usage`，且 `page.goto` 应使用 `wait_until="load"`。
