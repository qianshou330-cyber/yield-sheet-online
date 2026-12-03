# 项目长期同步记忆 — `yield-sheet-online`

> **最后更新**：2026-12-03（当前线上稳定版本 **`v2.4.1`**）
> **仓库定位**：公开仓库 `qianshou330-cyber/yield-sheet-online`（`main` 分支）—— 面向所有智能体与协作者的**唯一架构与决策事实来源**。
> **安全铁律**：本文件位于**公开仓库**，**严禁**写入任何服务器密码、SSH 凭证、公网服务器 IP、同机其他私有服务名称、真实业务账单数字、真实用户手机号、真实成员中文备注名或原始 Excel 文件名。私有运维信息仅保存在用户的平台私有技能 `yield-sheet-memory` 中（且同样不保存明文密码）。

---

## 1. 产品定位与当前版本状态（`v2.4.1`）

`yield-sheet-online` 是一套 **100% 自托管、零外链、支持多人实时协同**的 Web 工作台，包含 **4 大核心视图**、**双高定主题**与 **3 套自托管苹果风圆润字体**：

1. **在线填表（`edit`）**：贵金属每日 4 期行情（午盘 13:30 / 午后 16:00 / 晚盘 19:00 / 晚盘 21:00）协同录入，一处输入自动驱动 6 张复利收益表（`12,000` / `16,000` 本金 × 普通 2 期 / 推广 3 期 / 合伙人 4 期，支持自定义本金方案与多月份独立统计）。
2. **✦ 收益脑图（`mindmap`）**：交互式思维导图展示三档收益分叉、各期收益、周末理财、四周节奏与跨月结转，支持「仅看当前档」纯净模式、节点点击跳转、横版演示图与 750px 手机竖版微信海报导出。
3. **客户汇报（`report`）**：白金私募月报风汇报页，含 KPI 卡片、走势图、三档对比、单行 50px 紧凑工具栏（「显示项 ▾」下拉收纳），支持单张 2x 高清长图、手机竖版战报、以及**一键批量导出全套 6 张 2x 高清长图**（12k / 16k × 普通 2 期 / 推广 3 期 / 合伙人 4 期，可选附带脑图）与 Excel 导出。
4. **报销统计（`reimbursement`）**：浏览器端直读资金明细 `.xlsx / .xls / .csv` 表格，两遍扫描自动重建多级上下级关系树谱（支持经手 0 报销中间上级不断链），自动合并「聚餐报销」与「餐费」，自动剔除交易流水/开户扶持本金并补扣冲销单；支持单账号搜索「餐费优先专属 4 卡视图」、树状透视表、团队/个人排行榜、逐笔明细改分类、多端实时同步中文备注名、手机号中间 4 位脱敏、整盘/单团队对账 Excel 与 2x PNG 导出。

- **双高定皮肤**：默认「经典蓝白（`classic`）」，一键切换「黑曜石高定（`obsidian`）」（暖宣纸卡片 `#f6f5f1` + 黑曜石底板 `#0e1015`），全站 4 个视图与导图严格同步并本地记住选择。
- **自托管字体系统**：默认「苹果全圆丝滑风（`apple-round`：`Nunito Variable` + `霞鹜 975 圆体 SC`）」，右上角「设置 → 字体风格」支持按需懒加载切换 `苹果苹方 1:1 柔润（apple-pingfang：PingFang SC / MiSans VF）` 与 `阿里方圆高定风（alimama-fangyuan：AlimamaFangYuanTiVF）`。

---

## 2. 核心代码地图

| 目录 / 文件 | 核心职责 |
| :--- | :--- |
| `shared/types.ts`, `shared/calc.ts`, `shared/analytics.ts`, `shared/defaultWorkbook.ts`, `shared/months.ts` | 贵金属多期复利纯计算引擎（截断 `trunc` 模式、多月完全隔离、周末理财与亏损补差）。 |
| `shared/reimbursementTypes.ts`, `shared/reimbursement.ts` | 报销统计纯函数引擎：11 类定义、`classifyReimbursementRow`、两遍扫描 + Pass 2b 无名冲销回溯的 `parseReimbursementMatrix`、去重合并 `mergeReimbursementImport`、多级树谱构建与单账号聚焦 `buildReimbursementAnalytics`、`buildMemberDetailSummary`、手机号脱敏 `formatMemberAccount`。 |
| `shared/releaseNotes.ts` | `CURRENT_APP_VERSION` 与大白话版本更新日志 `RELEASE_NOTES`（全员打开页面自动弹一次）。 |
| `server/db.ts`, `server/app.ts`, `server/sse.ts`, `server/index.ts` | Node.js 22 内置 `node:sqlite` WAL 持久化 + SSE 实时广播。**物理隔离两张表**：`workbook_state`（收益表 + 历史版本）与 `reimbursement_state`（报销账单 + 成员目录 + 中文备注名）。`/api/reimbursements/import` 支持最大 10MB JSON。 |
| `src/api/client.ts`, `src/api/reimbursementClient.ts` | 服务器权威同步客户端（自托管域名下断网严禁静默回退旧本地缓存）+ SSE 双事件监听（`workbook_updated` & `reimbursement_updated`）+ 离线本地回退。 |
| `src/utils/fonts.ts`, `src/utils/export.ts`, `src/utils/format.ts` | 自托管字体懒加载、基于 `unicodeRangeIntersects` 的导图按字选择性 WOFF2 内嵌与内存缓存、2x PNG 导出、统一千分位金额/符号格式化（避免 `+-` 双符号）。 |
| `src/utils/reimbursementExcel.ts` | 浏览器端 `xlsx` 表格读取裁剪、整盘 3-Sheet Excel 导出、单团队长 2-Sheet 对账 Excel 导出。 |
| `src/components/TopHeader.tsx`, `src/components/BatchPngExportModal.tsx`, `src/components/ReleaseNotesModal.tsx` | 顶部统一导航、批量 6 图导出弹窗、大白话更新说明弹窗。 |
| `src/components/mindmap/YieldMindmapView.tsx`, `src/components/report/ClientReportView.tsx`, `src/components/report/DesktopReportTable.tsx` | 收益脑图、客户汇报视图与宽表渲染。 |
| `src/components/reimbursement/ReimbursementView.tsx`, `src/components/reimbursement/ReimbursementImportModal.tsx`, `src/styles/reimbursement.css` | 报销统计全功能工作台、拖拽预览/批次管理导入弹窗、双皮肤样式。 |
| `worker/` | 可选 Cloudflare Workers SQLite + WebSocket 后端（需保持 `npm run typecheck:worker` 通过）。 |
| `tests/` | Vitest 全量单测与 Node SQLite 隔离集成测试（当前 **10 个测试文件 / 43 项单测**）。 |

---

## 3. 已拍板的产品与财务口径铁律（禁止擅自推翻）

### A. 报销统计财务与分类铁律（`v2.4.0` + `v2.4.1` 拍板）
1. **餐费与聚餐强制合并**：`餐费`、`聚餐报销`、`聚餐费用`、`聚餐费用【聚餐报销】` 等全部归并到统一的 `meal`（餐费 / 聚餐报销）。
2. **默认报销总额仅计入 5 类纯报销（+ `other` 兜底）**：
   - 默认勾选：`meal`（餐费/聚餐）、`studio`（工作室费用/补贴）、`supplies`（水果/礼品/物资）、`marketing`（团建/市场推广）、`travel`（差旅/交通/住宿）+ `other`。
   - 默认不计入、放顶部虚线可选对比开关：`support`（个人/私人扶持）、`redpacket`（红包/福利/补贴）、`salary`（工资薪酬）、`bonus`（业务奖励）。
3. **带实际消费用途的混合备注按实际用途归类**：如 `聚餐报销【私人扶持】` → `meal`、`工作室补贴(个人扶持)` → `studio`、`市场费用报销【个人扶持】` → `marketing`、`叶总代充【机票/酒店/住宿/油费/手机】` → 对应 `travel` / `marketing`；仅纯写 `个人扶持` / `私人扶持` / `扶持津贴` / `叶总代充【个人/私人扶持】` 归入 `support`。
4. **严格排除非报销资金流水与误算项**：
   - 交易与配资流水：`buy`、`addmana`、`makemana`、`backmana`、`sub`、`补亏损`、`补收益`、`体验金`、`配资`、`垫资`、`扶持垫资`、`充值`、纯 15+ 位订单号备注。
   - **开户扶持本金排除**：当 `remark === '扶持'` 且 `amount >= 10000` 且 `|balanceAfter - amount| < 1`（余额从 0 变为 12,000 等开户配资本金特征）时自动排除。
   - **奖励类前置拦截**：`首次聚餐分享奖励`、`首次分享朋友圈奖励`、`扶持晋级奖励`、`扶持奖励【私下扶持】`、`个人达成奖【私人扶持】` 必须在 `meal` / `support` 规则之前命中 `bonus`。
5. **全量冲销扣回默认自动扣减（可一键对比毛额/净额）**：
   - 显式 `subhand` 冲销：`餐费(彩金)`、`工资(彩金)`、`推荐奖励(彩金)`、`迈步奖(彩金)`、`上上级奖励(彩金)`、`晋级奖励(彩金)`、`绩效奖(彩金)`、`奖励扣回(彩金)`。
   - **Pass 2b 智能无名/数字单号冲销配对**：针对 `(彩金)` 或 `<15+位数字>(彩金)` 的负向 `subhand`，按同一用户 + 金额绝对值精确相等 + 时间在前 + **余额连续性（`原余额 - 扣回额 ≈ 新余额`）或 2 小时内雪花时间窗**双重验证回溯配对，既精准补扣漏掉的餐费/扶持/奖励冲销，又绝不误杀正常配资/体验金扣回。
6. **多批账单默认累计合并去重**：以 `提现码|用户名|金额|原始备注` 为去重键；`replace` 覆盖重导与清空记录时**必须保留**用户已手工设置的 `aliases`（中文备注名）。

### B. 报销统计交互铁律（`v2.4.1` 拍板）
1. **单账号搜索「餐费优先专属视图」**：输入手机号、中文备注名或用户 ID 命中单账号（精确匹配或 1–8 个候选）时，**顶部 4 张 KPI 大卡片自动切换为该账号专属视图**（不额外堆叠一整行占屏）：
   - 顶部附轻巧聚焦条（含层级、归属链、改备注名、候选切换、`只看TA的餐费明细`、`打开完整对账抽屉`、`返回全盘汇总`）。
   - **卡片 1（琥珀高亮 C 位）**：`本人餐费 / 聚餐报销（已合并）`（使用 `selfMealTotalAlways`，即使顶部临时取消勾选餐费也能显示真实餐费）。
   - **卡片 2**：带下级成员显 `整条团队餐费 / 聚餐报销`；末端无下级成员自动显 `直属上级与归属链`。
   - **卡片 3**：`本人当前口径报销净额`；**卡片 4**：`整条团队累计报销` 与抽屉入口。
   - 搜索普通备注词（如 `酒店`）**不触发**单账号聚焦卡。
2. **树状表与排行榜餐费前置**：`餐费/聚餐（团队·本人双行）` 放在金额第 1 列；`主要报销构成` 中 `meal` 永远排第 1；搜索命中行高亮并完整保留该账号下方多层子树（不截断在 L2）。
3. **4 处统一支持改备注名 + 抽屉餐费筛选**：抽屉、聚焦条、树状表、排行榜四处均可一键编辑中文备注名；抽屉编辑栏含宽输入框 + `保存` / `清空备注` / `取消`，并新增 `只看餐费/聚餐` 过滤胶囊；顶部提供 `隐藏手机号中间 4 位`（`158****1588`）同步脱敏页面、Excel 与 PNG。

### C. 全站工程与交付铁律
1. **100% 自托管零外链**：所有字体、图标、库均本地打包自托管，实测外部网络请求必须为 `0`。
2. **每次发版必须写大白话更新说明**：递增 `shared/releaseNotes.ts` 中的 `CURRENT_APP_VERSION` 并在 `RELEASE_NOTES` 顶部添加通俗易懂的「新增了什么 / 哪里更好用了 / 修好了什么问题」，同步更新 `tests/fontsAndFormat.test.ts`。
3. **零隐私泄漏**：真实账单 `.xlsx`、真实手机号/别名、服务器密码、公网服务器 IP、同机私有服务名**严禁进入公开仓库或 GitHub Pages 构建产物**；单元测试一律使用脱敏合成手机号（如 `13800000001`）与 RFC 5737 测试 IP（`203.0.113.10`）。
4. **视觉真机验收**：凡涉及 UI、排版、字体或导图的改动，必须使用 Playwright 截屏并用 `view_file` 逐张目检确认无截断、无折行、无对比度瑕疵、无控制台报错。
5. **零数据丢失升级纪律**：生产服务器升级前必先执行热备份脚本；收益表与报销表相互物理隔离；升级前后必核验既有数据与同机其他服务不受任何影响。

---

## 4. 历史踩坑与防回归清单（接手必看！）

1. **【P0】抽屉内「改备注名」按钮点击无反应（`v2.4.1` 已根治）**：
   - **根因**：背后树状表仍在 DOM 中，若与抽屉共享单个 `editingAliasUser: string | null`，点击抽屉改备注会同时挂载两处 `<input autoFocus>`，抽屉输入框瞬间抢走树表输入框焦点，触发树表 `onBlur -> commitAlias() -> setEditingAlias(null)`，导致抽屉编辑框首帧瞬关。
   - **防回归**：必须保持带作用域的状态 `editingAlias: { username, source: 'tree' | 'drawer' | 'ranking' | 'focus' } | null`，确保同一时刻全局只挂载 1 个 `<input autoFocus>`。
2. **【P0】批量导出 3 期 / 4 期完整私募月报 PNG 右侧截断（`v2.3.0` 已根治）**：
   - 离屏容器与宽度测量禁止写死 `1240px`，必须按 `max(1240, tableEl.scrollWidth + 64)` 动态展开；截图前在 `.export-capture-mode` 强制 `overflow: visible !important`。
3. **【P0】1440px 屏幕客户汇报宽表无法横滑（`v2.3.0` 已根治）**：
   - `report.css` 明细表容器使用 `overflow-x: auto`，避免小屏切掉右侧列。
4. **【P1】导图字体加载不全或全库打包卡顿（`v2.3.0` 已根治）**：
   - `export.ts` 截屏前必须 `await document.fonts.ready`，并通过 `unicodeRangeIntersects` 仅内嵌当前画面实际用到的 `.woff2` 分片（带内存缓存）。
5. **【P1】2 遍扫描建树防止 0 报销中间上级断链（`v2.4.0` 已确立）**：
   - 必须先遍历包含行情买卖在内的全部行建立 `members` 上下级目录，再过滤提取报销记录；否则「本人无报销但下级有报销」的经手节点会导致整条团队树断裂。
6. **【P1】中文 IME 拼音输入法回车误提交 & `Escape` 误关抽屉（`v2.4.1` 已根治）**：
   - 所有备注输入框回车需用 `!e.nativeEvent.isComposing && e.keyCode !== 229` 保护；按 `Escape` 需 `e.stopPropagation()` 仅退出编辑不关闭抽屉。
7. **【P1】无名/数字单号 `subhand` 冲销与开户本金误算（`v2.4.1` 已根治）**：
   - 部分冲销单备注仅为 `(彩金)` 或 `<19位单号>(彩金)`，必须保留 Pass 2b 余额连续性回溯配对；同时注意裸备注 `扶持` 且 `bal ≈ amount >= 10000` 是开户配资本金。
8. **【P1】负收益 `+-` 双符号 & 离屏 SVG `<linearGradient>` ID 冲突（`v2.3.0` 已根治）**：
   - 统一使用 `formatSignedRate` / `formatSignedMoney` / `formatPrincipalLabel`；图表 SVG 渐变必须用 React `useId()` 隔离。
9. **【P2】搜索框双清除 `×` 按钮 & 内层聚焦框（`v2.4.1` 已根治）**：
   - `#reimb-search-input` 必须使用 `type="text"`（禁用 `type="search"` 避免浏览器自带蓝色 `×` 重叠），且聚焦环画在外层 `.reimb-search-wrap:focus-within`。
10. **【P2】Linux 无头环境 Monochrome Emoji 渲染发灰（`v2.4.0` 已根治）**：
    - 标题与表头统一使用 Lucide 矢量图标替代 `🍽️` / `✏️` 等 Emoji，避免跨平台灰白轮廓锯齿。
11. **【P2】Playwright 测试 SSE 长连接页面（`v2.4.1` 经验）**：
    - Docker/无头 Chromium 启动建议加 `args=["--disable-dev-shm-usage"]`，且因 `/api/events` SSE 保持长连接，`page.goto` 应使用 `wait_until="load"` 而非 `networkidle`。
12. **【P2】非填表视图或弹窗打开时误触发 `Ctrl+Z`（`v2.3.0` 已根治）**：
    - 仅在 `viewMode === 'edit'` 且无弹窗打开时允许 `Ctrl+Z` 撤销。

---

## 5. 标准构建、测试与提交前隐私扫描命令

```bash
# 1. 全量静态检查 + 单元测试 + 生产构建
npm run typecheck && npm run typecheck:worker && npm test && npm run build

# 2. 公开仓库提交前隐私红线检查（确保零真实 Excel、零敏感词）
find . -maxdepth 3 -name "*.xlsx" -not -path "./node_modules/*"
```

---

## 6. 变更日志（Changelog）

- **2026-12-03**：建立公开仓库 `MEMORY.md` + `AGENTS.md` + 新版 `README.md`，并将单测 Mock IP 脱敏为 `203.0.113.10`，配合用户私有平台技能 `yield-sheet-memory` 实现跨智能体无缝同步交接。
- **2026-12-01 (`v2.4.1`, `518083f`)**：收紧默认 5 类纯报销口径（剔除开户扶持本金、扶持/达成奖励归位 `bonus`、补扣全量显式与 Pass 2b 无名/数字单号冲销）；单账号搜索自动切换顶部 4 卡「餐费优先专属视图」；根治抽屉内「改备注名」双 `autoFocus` 抢焦瞬关 BUG 并在 4 处支持改名与清空/取消；消除搜索框双 `×`。
- **2026-12-01 (`v2.4.0`, `5e6f66d`)**：上线顶部「报销统计」工作台、两遍扫描多层上下级建树引擎、聚餐报销与餐费自动合并、独立 SQLite 表 `reimbursement_state` 与 SSE 实时同步、成员详情抽屉与单团队 Excel / 2x PNG 导出。
- **2026-12-01 (`v2.3.0`, `29feb8e`)**：上线 3 套自托管苹果风圆润字体（默认「苹果全圆丝滑风」）+ 按字选择性 WOFF2 导图内嵌，根治 3 期/4 期宽表批量导图截断、1440px 横滑、单行 50px 工具栏等 10 项全库 BUG。
- **2026-12-01 (`v2.2.0`, `5c72970`)**：上线「✦ 收益脑图」、「黑曜石高定」深浅双皮肤、一键批量导出全套 6 张 2x 高清长图弹窗。
- **2026-12-01 (`v2.1.0`, `20b06d1`)**：强化自托管服务器权威同步、大白话自动更新说明弹窗、HTTP 复制/协同/导出修复与键盘单元格导航。
