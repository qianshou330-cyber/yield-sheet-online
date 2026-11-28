# 贵金属多期收益复利协同表 & 白金私募客户月报生成器 (`yield-sheet-online`)

- **在线公网直接访问（GitHub Pages）**：https://qianshou330-cyber.github.io/yield-sheet-online/
- **一键部署多人实时同步云端服务（Render / Zeabur）**：仓库已内置 `Dockerfile` 与 `render.yaml`，导入本仓库部署后自动激活 **SQLite + SSE 多人实时共享编辑**。

## 核心亮点

1. **一处录入、6 表同时自动重算**：预置 `12,000 本金方案` 与 `16,000 本金方案` × `普通成员(2期)` / `推广成员(3期)` / `合伙人(4期)` 完整 11 月实盘数据，支持 `+ 新增自定义本金方案`。每日录入一次各期行情，6 张表全部实时复利重算。
2. **白金私募月报风「客户汇报视图」**：
   - 一键隐藏全部编辑按钮与空白未填行，呈现深藏青暖金抬头 + 4 大核心业绩卡 + **双矢量 SVG 图表**（剔除本金进出的净累计总收益复利曲线 + 每日收益柱状图 & 主力品种频次标签）+ **同本金三档收益对比条** + 明细表内嵌 Sparkbar。
   - **双规格 2x 超清导出**：支持一键下载 **「完整高清报告长图 (PNG)」** 与 **「750px 微信直看手机竖版战报海报 (PNG)」** 以及 **Excel (`.xlsx`)**。
3. **双运行模式自适应**：
   - **独立静态在线模式（GitHub Pages）**：零服务器成本、永久公网 HTTPS 访问，数据自动持久化至本机浏览器，支持一键「分享」生成带完整压缩数据的分享链接发给他人。
   - **多人实时协同模式（Node.js 22 + SQLite WAL + SSE）**：部署到 Render / Zeabur / Railway / 自有云服务器后，自动探测 `/api/health` 并无缝启用多人实时共享编辑（A 保存后全员毫秒级无刷新同步 + 最近 50 次历史版本一键回滚）。

## 本地运行与测试

```bash
npm install
npm run dev      # 开发模式
npm test         # 运行 10 项公式精度 + 业绩分析 + 持久化/SSE 自动化测试
npm run build
npm start        # 一体化生产服务 http://localhost:3001
```

## 1 分钟上线多人实时共享版（Render / Zeabur）

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/qianshou330-cyber/yield-sheet-online)

1. 点击上方按钮或在 **Zeabur / Railway / 自有服务器** 导入 `qianshou330-cyber/yield-sheet-online`；
2. 选择 `Dockerfile` 部署，挂载持久盘至 `/app/data` 并设 `PORT=3000`；
3. 上线后即获支持「所有人打开同一链接直接编辑并实时共享同一份云端数据」的 HTTPS 地址。
