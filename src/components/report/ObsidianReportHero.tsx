import { Activity, Award, Layers, ShieldCheck, TrendingUp } from 'lucide-react';
import type { ReportAnalytics } from '../../../shared/analytics.ts';
import type {
  ComputedTierSheet,
  MonthSheet,
  NumberFormatMode,
  PrincipalPlan,
} from '../../../shared/types.ts';
import { formatMoney, formatSignedMoney, formatSignedRate } from '../../utils/format.ts';

interface ObsidianReportHeroProps {
  month: MonthSheet;
  plan: PrincipalPlan;
  sheet: ComputedTierSheet;
  analytics: ReportAnalytics;
  numberFormat: NumberFormatMode;
}

export function ObsidianReportHero({
  month,
  plan,
  sheet,
  analytics,
  numberFormat,
}: ObsidianReportHeroProps) {
  const filledCount = analytics.filledRows.length;
  const peakLabel = analytics.peakDay
    ? `${analytics.peakDay.dateLabel} ${formatSignedMoney(analytics.peakDay.profit, numberFormat)}`
    : '待录入';

  return (
    <header className="obs-report-hero">
      {/* Left Editorial Column + Dark Embossed Squircle Feature Tiles */}
      <div className="obs-hero-left">
        <div>
          <span className="obs-hero-eyebrow">
            <ShieldCheck size={12} />
            <span>OBSIDIAN WEALTH REPORT · {month.year}年{month.month}月阶段实盘月报</span>
          </span>
          <h2 className="obs-hero-headline">
            {month.monthLabel}复利业绩战报 ·{' '}
            <span className="em tabular-nums">
              {formatSignedRate(sheet.summary.totalReturnRate)}
            </span>
          </h2>
          <p className="obs-hero-sub">
            {plan.name} · {sheet.meta.label}（{sheet.meta.badge}）· 统计周期 {analytics.periodLabel}
          </p>
        </div>

        <div className="obs-hero-features tabular-nums">
          <div className="obs-feat-item">
            <div className="obs-feat-tile" aria-hidden="true">
              <Layers size={16} />
            </div>
            <div>
              <span className="obs-feat-lbl">初始本金</span>
              <strong className="obs-feat-val">
                {formatMoney(sheet.summary.basePrincipal, numberFormat)}
              </strong>
            </div>
          </div>

          <div className="obs-feat-item">
            <div className="obs-feat-tile" aria-hidden="true">
              <TrendingUp size={16} />
            </div>
            <div>
              <span className="obs-feat-lbl">单日峰值收益</span>
              <strong className="obs-feat-val pos">{peakLabel}</strong>
            </div>
          </div>

          <div className="obs-feat-item">
            <div className="obs-feat-tile" aria-hidden="true">
              <Award size={16} />
            </div>
            <div>
              <span className="obs-feat-lbl">正向收益胜率</span>
              <strong className="obs-feat-val">
                {analytics.positiveDays}/{filledCount} 天（{analytics.positiveDayRatio}%）
              </strong>
            </div>
          </div>

          <div className="obs-feat-item">
            <div className="obs-feat-tile" aria-hidden="true">
              <Activity size={16} />
            </div>
            <div>
              <span className="obs-feat-lbl">累计执行订单</span>
              <strong className="obs-feat-val">
                {analytics.totalOrders} 笔 · {analytics.tradingDays} 交易日
              </strong>
            </div>
          </div>
        </div>
      </div>

      {/* Right Frosted Brushed Titanium Dot-Matrix Showcase + Floating Alabaster Card */}
      <div className="obs-hero-stage">
        <div className="obs-settle-card tabular-nums">
          <div className="obs-settle-top">
            <span className="obs-settle-tag">MONTHLY COMPOUND SETTLEMENT · 复利结算单</span>
            <span className="obs-settle-pill">{sheet.meta.shortLabel}</span>
          </div>
          <div className="obs-settle-main">
            <div>
              <div className="obs-settle-lbl">本月累计净收益</div>
              <div className="obs-settle-profit">
                {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
              </div>
            </div>
            <div className="obs-settle-right">
              <div className="obs-settle-lbl">月末最新仓位</div>
              <div className="obs-settle-pos">
                {formatMoney(sheet.summary.latestPosition, numberFormat)}
              </div>
              <div className="obs-settle-roi">
                日均 {formatSignedMoney(sheet.summary.avgDailyProfit, numberFormat)} / 天
              </div>
            </div>
          </div>
        </div>

        {/* Luminous Dashed Compounding Nodes */}
        <div className="obs-flow-strip tabular-nums">
          <svg className="obs-flow-svg" viewBox="0 0 400 16" preserveAspectRatio="none" aria-hidden="true">
            <line
              x1="0"
              y1="8"
              x2="400"
              y2="8"
              stroke="rgba(246, 245, 241, 0.55)"
              strokeWidth="2"
              strokeDasharray="6 6"
            />
            <line
              className="obs-flow-pulse"
              x1="0"
              y1="8"
              x2="400"
              y2="8"
              stroke="#34d399"
              strokeWidth="2.5"
              strokeDasharray="16 96"
            />
          </svg>
          <div className="obs-flow-node">
            <span className="obs-flow-node-lbl">期初起投仓位</span>
            <strong className="obs-flow-node-val">
              {formatMoney(sheet.summary.initialStartPosition, numberFormat)}
            </strong>
          </div>
          <div className="obs-flow-node">
            <span className="obs-flow-node-lbl">工作日 + 周末复利</span>
            <strong className="obs-flow-node-val pos">
              {formatSignedMoney(sheet.summary.totalProfit, numberFormat)}
            </strong>
          </div>
          <div className="obs-flow-node">
            <span className="obs-flow-node-lbl">结转下月起投</span>
            <strong className="obs-flow-node-val">
              {formatMoney(sheet.summary.latestPosition, numberFormat)}
            </strong>
          </div>
        </div>
      </div>
    </header>
  );
}
