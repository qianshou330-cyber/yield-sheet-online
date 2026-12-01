import type { TierComparisonItem } from '../../../shared/analytics.ts';
import type { NumberFormatMode } from '../../../shared/types.ts';
import {
  formatMoney,
  formatPrincipalLabel,
  formatSignedMoney,
  formatSignedRate,
} from '../../utils/format.ts';

interface TierComparisonStripProps {
  basePrincipal: number;
  items: TierComparisonItem[];
  numberFormat: NumberFormatMode;
  vertical?: boolean;
}

export function TierComparisonStrip({
  basePrincipal,
  items,
  numberFormat,
  vertical = false,
}: TierComparisonStripProps) {
  return (
    <section
      className={`tier-compare-card ${vertical ? 'vertical' : ''}`}
      aria-label="同本金三档收益对比"
    >
      <div className="report-section-head">
        <div>
          <span className="report-kicker">SAME-PRINCIPAL TIER BENCHMARK</span>
          <h3>
            同 {formatPrincipalLabel(basePrincipal)} 本金 · 三档复利收益横向对比
          </h3>
        </div>
        <span className="compare-sub-note">基于完全相同的每日实盘行情测算</span>
      </div>

      <div className={`tier-compare-grid ${vertical ? 'vertical' : ''}`}>
        {items.map((item) => (
          <div
            key={item.tierId}
            className={`tier-compare-item ${item.isCurrent ? 'current' : ''}`}
          >
            <div className="tier-compare-top">
              <div className="tier-compare-name">
                <strong>{item.label}</strong>
                <span className="tier-compare-badge">{item.badge}</span>
              </div>
              {item.isCurrent && <span className="tier-current-tag">当前报告</span>}
            </div>

            <div className="tier-compare-metrics tabular-nums">
              <div>
                <span className="tc-label">累计总收益</span>
                <span className="tc-profit">
                  {formatSignedMoney(item.totalProfit, numberFormat)}
                </span>
              </div>
              <div style={{ textAlign: 'right' }}>
                <span className="tc-label">最新仓位</span>
                <span className="tc-pos">
                  {formatMoney(item.latestPosition, numberFormat)}
                </span>
              </div>
            </div>

            <div className="tier-bar-track">
              <div
                className={`tier-bar-fill tier-bar-${item.tierId}`}
                style={{ width: `${item.barPercent}%` }}
              />
            </div>

            <div className="tier-compare-foot tabular-nums">
              <span>收益率 {formatSignedRate(item.totalReturnRate)}</span>
              <span>日均 {formatSignedMoney(item.avgDailyProfit, numberFormat)}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
