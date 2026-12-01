import { useId } from 'react';
import type { ReportAnalytics } from '../../../shared/analytics.ts';
import type { NumberFormatMode } from '../../../shared/types.ts';
import { formatMoney, formatSignedMoney } from '../../utils/format.ts';

interface PerformanceChartsProps {
  analytics: ReportAnalytics;
  numberFormat: NumberFormatMode;
  compact?: boolean;
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i += 1) {
    const prev = coords[i - 1];
    const curr = coords[i];
    const midX = ((prev.x + curr.x) / 2).toFixed(1);
    d += ` C ${midX} ${prev.y.toFixed(1)}, ${midX} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export function CumulativeProfitChart({
  analytics,
  numberFormat,
  compact = false,
}: PerformanceChartsProps) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const { points } = analytics;
  if (points.length === 0) {
    return (
      <div className="report-chart-card">
        <div className="report-section-head">
          <div>
            <span className="report-kicker">CUMULATIVE PERFORMANCE</span>
            <h3>累计总收益复利曲线</h3>
          </div>
        </div>
        <div className="report-empty-chart">暂无已录入数据</div>
      </div>
    );
  }

  const width = compact ? 670 : 620;
  const height = compact ? 205 : 225;
  const pad = { top: 28, right: 24, bottom: 28, left: 62 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const values = points.map((p) => p.cumulativeProfit);
  const minVal = Math.min(0, ...values);
  const maxVal = Math.max(...values, 100);
  const span = Math.max(maxVal - minVal, 1);
  const topMax = maxVal + span * 0.12;

  const toX = (i: number) =>
    points.length === 1
      ? pad.left + plotW / 2
      : pad.left + (i / (points.length - 1)) * plotW;
  const toY = (v: number) => pad.top + ((topMax - v) / (topMax - minVal)) * plotH;

  const coords = points.map((p, idx) => ({
    x: toX(idx),
    y: toY(p.cumulativeProfit),
    point: p,
  }));

  const linePath = buildSmoothPath(coords);
  const baselineY = toY(minVal);
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${coords[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`;

  const yTicks = [0, 0.33, 0.66, 1].map((t) => {
    const val = minVal + (topMax - minVal) * t;
    return { val, y: toY(val) };
  });

  const xIndices = Array.from(
    new Set([
      0,
      Math.floor((points.length - 1) * 0.25),
      Math.floor((points.length - 1) * 0.5),
      Math.floor((points.length - 1) * 0.75),
      points.length - 1,
    ]),
  );

  const last = coords[coords.length - 1];
  const gradId = `${compact ? 'cumAreaGradCompact' : 'cumAreaGradFull'}-${reactId}`;

  return (
    <div className="report-chart-card">
      <div className="report-section-head">
        <div>
          <span className="report-kicker">CUMULATIVE NET PROFIT CURVE</span>
          <h3>累计总收益复利增长曲线</h3>
        </div>
        <div className="chart-callout-badge tabular-nums">
          <span>期末累计</span>
          <strong>{formatSignedMoney(last.point.cumulativeProfit, numberFormat)}</strong>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="report-svg-chart"
        role="img"
        aria-label="累计总收益复利增长曲线图"
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#059669" stopOpacity="0.24" />
            <stop offset="75%" stopColor="#059669" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#059669" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Horizontal Grid & Y Labels */}
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={pad.left}
              y1={tick.y}
              x2={width - pad.right}
              y2={tick.y}
              stroke="#e8edf3"
              strokeDasharray={idx === 0 ? undefined : '3 3'}
              strokeWidth="1"
            />
            <text
              x={pad.left - 8}
              y={tick.y + 4}
              textAnchor="end"
              fontSize="10.5"
              fill="#64748b"
              className="tabular-nums"
            >
              {tick.val >= 1000
                ? `${(tick.val / 1000).toFixed(tick.val >= 10000 ? 1 : 2)}k`
                : tick.val.toFixed(0)}
            </text>
          </g>
        ))}

        {/* Area & Curve */}
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={linePath}
          fill="none"
          stroke="#047857"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Subtle Milestone Dots */}
        {xIndices.map((idx) => {
          const c = coords[idx];
          const isLast = idx === points.length - 1;
          return (
            <g key={idx}>
              {isLast && (
                <circle
                  cx={c.x}
                  cy={c.y}
                  r="8"
                  fill="rgba(200, 155, 60, 0.25)"
                />
              )}
              <circle
                cx={c.x}
                cy={c.y}
                r={isLast ? 4.2 : 2.8}
                fill={isLast ? '#c89b3c' : '#ffffff'}
                stroke={isLast ? '#0b1528' : '#047857'}
                strokeWidth="1.8"
              />
              <text
                x={c.x}
                y={height - 8}
                textAnchor={idx === 0 ? 'start' : isLast ? 'end' : 'middle'}
                fontSize="10.5"
                fill="#64748b"
                className="tabular-nums"
              >
                {c.point.shortDate}
              </text>
            </g>
          );
        })}

        {/* Peak/Final Label */}
        <text
          x={last.x - 4}
          y={Math.max(15, last.y - 12)}
          textAnchor="end"
          fontSize="11.5"
          fontWeight="700"
          fill="#065f46"
          className="tabular-nums"
        >
          {formatSignedMoney(last.point.cumulativeProfit, numberFormat)}
        </text>
      </svg>

      <div className="chart-footnote">
        <span>已剥离增配/收回本金流动，纯粹反映每日交易复利创造的累计净收益轨迹</span>
      </div>
    </div>
  );
}

export function DailyCadenceChart({
  analytics,
  numberFormat,
}: Omit<PerformanceChartsProps, 'compact'>) {
  const { points, maxDailyProfit, peakDay, assetStats } = analytics;
  const width = 440;
  const height = 165;
  const pad = { top: 24, right: 12, bottom: 24, left: 46 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const safeMax = Math.max(maxDailyProfit * 1.15, 1);
  const slotW = points.length > 0 ? plotW / points.length : plotW;
  const barW = Math.max(4, Math.min(12, slotW * 0.66));

  const yTicks = [0, 0.5, 1].map((t) => ({
    val: safeMax * t,
    y: pad.top + (1 - t) * plotH,
  }));

  return (
    <div className="report-chart-card">
      <div className="report-section-head">
        <div>
          <span className="report-kicker">DAILY CADENCE &amp; ASSET MIX</span>
          <h3>每日收益节奏与主力品种</h3>
        </div>
        <div className="cadence-legend">
          <span className="legend-dot trading" />
          <span>交易日</span>
          <span className="legend-dot weekend" />
          <span>周末</span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="report-svg-chart"
        role="img"
        aria-label="每日收益柱状图"
      >
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={pad.left}
              y1={tick.y}
              x2={width - pad.right}
              y2={tick.y}
              stroke="#e8edf3"
              strokeDasharray={idx === 0 ? undefined : '3 3'}
            />
            <text
              x={pad.left - 6}
              y={tick.y + 3.5}
              textAnchor="end"
              fontSize="10"
              fill="#64748b"
              className="tabular-nums"
            >
              {tick.val >= 1000 ? `${(tick.val / 1000).toFixed(1)}k` : tick.val.toFixed(0)}
            </text>
          </g>
        ))}

        {points.map((pt, idx) => {
          const barH = Math.max(2, (Math.max(0, pt.dailyProfit) / safeMax) * plotH);
          const x = pad.left + idx * slotW + (slotW - barW) / 2;
          const y = pad.top + plotH - barH;
          const isPeak = peakDay && pt.dateLabel === peakDay.dateLabel;
          const fill =
            pt.rowType === 'weekend'
              ? '#d97706'
              : isPeak
                ? '#047857'
                : '#10b981';

          return (
            <g key={pt.id}>
              <rect
                x={x}
                y={y}
                width={barW}
                height={barH}
                rx={Math.min(2.5, barW / 2)}
                fill={fill}
                opacity={pt.rowType === 'weekend' ? 0.82 : isPeak ? 1 : 0.85}
              />
              {isPeak && (
                <text
                  x={Math.min(width - 28, Math.max(pad.left + 24, x + barW / 2))}
                  y={Math.max(12, y - 6)}
                  textAnchor="middle"
                  fontSize="10"
                  fontWeight="700"
                  fill="#065f46"
                  className="tabular-nums"
                >
                  峰值 {formatMoney(pt.dailyProfit, numberFormat)}
                </text>
              )}
              {(idx === 0 || idx === Math.floor(points.length / 2) || idx === points.length - 1) && (
                <text
                  x={x + barW / 2}
                  y={height - 6}
                  textAnchor={idx === 0 ? 'start' : idx === points.length - 1 ? 'end' : 'middle'}
                  fontSize="10"
                  fill="#64748b"
                  className="tabular-nums"
                >
                  {pt.shortDate}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      {assetStats.length > 0 && (
        <div className="asset-mix-row">
          {assetStats.slice(0, 6).map((item) => (
            <span key={item.asset} className="asset-mix-chip tabular-nums">
              <strong>{item.asset}</strong>
              <span>{item.count}笔</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
