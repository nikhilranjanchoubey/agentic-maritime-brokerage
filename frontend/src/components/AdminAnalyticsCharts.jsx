import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  DollarSign,
  BarChart3,
  PieChart,
  Route,
  Package,
  Ship,
  ArrowUpRight,
} from 'lucide-react';

function formatUsd(val, compact = false) {
  const num = Number(val || 0);
  if (compact && Math.abs(num) >= 1000) {
    return `$${(num / 1000).toFixed(num >= 10000 ? 1 : 1)}k`;
  }
  return `$${num.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`;
}

const RANGE_LABELS = {
  '7d': 'Last 7 Days',
  '30d': 'Last 30 Days',
  all: 'All Time',
};

const STATUS_META = {
  Approved: { color: '#059669', bg: '#ECFDF5', label: 'Approved' },
  Pending: { color: '#D97706', bg: '#FFFBEB', label: 'Pending' },
  Cancelled: { color: '#DC2626', bg: '#FEF2F2', label: 'Cancelled' },
  Rejected: { color: '#64748B', bg: '#F1F5F9', label: 'Rejected' },
};

const CARGO_COLORS = ['#1769AA', '#0891B2', '#059669', '#D97706', '#7C3AED', '#475569'];

/**
 * Interactive SVG Grouped Bar + Trend Line Chart for Daily Freight & Net Profit
 */
function FreightProfitTrendChart({ series = [], range }) {
  const [hoveredIdx, setHoveredIdx] = useState(null);
  const [metricView, setMetricView] = useState('both'); // 'both' | 'profit' | 'volume'

  const chartData = useMemo(() => {
    if (!Array.isArray(series)) return [];
    return series;
  }, [series]);

  const svgWidth = 760;
  const svgHeight = 290;
  const pad = { top: 24, right: 24, bottom: 44, left: 66 };
  const plotW = svgWidth - pad.left - pad.right;
  const plotH = svgHeight - pad.top - pad.bottom;

  const maxVal = useMemo(() => {
    if (chartData.length === 0) return 1000;
    let rawMax = 0;
    for (const d of chartData) {
      if (metricView === 'profit') {
        rawMax = Math.max(rawMax, Number(d.profit_usd || 0));
      } else if (metricView === 'volume') {
        rawMax = Math.max(rawMax, Number(d.containers || 0), Number(d.bookings_count || 0));
      } else {
        rawMax = Math.max(rawMax, Number(d.freight_usd || 0), Number(d.profit_usd || 0));
      }
    }
    if (rawMax <= 0) return metricView === 'volume' ? 5 : 1000;
    if (metricView === 'volume') {
      return Math.max(4, Math.ceil(rawMax * 1.2));
    }
    const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
    return Math.ceil((rawMax * 1.18) / (magnitude / 2)) * (magnitude / 2);
  }, [chartData, metricView]);

  const yTicks = useMemo(() => {
    const steps = 4;
    return Array.from({ length: steps + 1 }, (_, i) => (maxVal / steps) * i);
  }, [maxVal]);

  const count = Math.max(chartData.length, 1);
  const slotW = plotW / count;
  const maxBarW = count <= 10 ? 28 : count <= 20 ? 16 : 10;

  const xLabelStep = count <= 10 ? 1 : count <= 20 ? 2 : Math.ceil(count / 7);

  const profitLinePoints = useMemo(() => {
    if (metricView === 'volume' || chartData.length === 0) return '';
    return chartData
      .map((d, i) => {
        const val = Number(d.profit_usd || 0);
        const cx = pad.left + i * slotW + slotW / 2;
        const cy = pad.top + plotH - (val / maxVal) * plotH;
        return `${cx.toFixed(1)},${cy.toFixed(1)}`;
      })
      .join(' ');
  }, [chartData, slotW, plotH, maxVal, metricView, pad.left, pad.top]);

  const activePoint = hoveredIdx !== null ? chartData[hoveredIdx] : null;

  return (
    <div className="analytics-card analytics-card-wide">
      <div className="analytics-card-header">
        <div>
          <div className="analytics-card-kicker">
            <TrendingUp size={14} />
            <span>Revenue & Margin Velocity</span>
          </div>
          <h4 className="analytics-card-title">
            Freight Booked & Profit Trend ({RANGE_LABELS[range] || 'Last 7 Days'})
          </h4>
        </div>

        <div className="analytics-pill-switch" role="group" aria-label="Chart metric mode">
          <button
            type="button"
            className={`analytics-pill-btn ${metricView === 'both' ? 'active' : ''}`}
            onClick={() => setMetricView('both')}
          >
            Freight & Profit
          </button>
          <button
            type="button"
            className={`analytics-pill-btn ${metricView === 'profit' ? 'active' : ''}`}
            onClick={() => setMetricView('profit')}
          >
            Profit Focus
          </button>
          <button
            type="button"
            className={`analytics-pill-btn ${metricView === 'volume' ? 'active' : ''}`}
            onClick={() => setMetricView('volume')}
          >
            Bookings & TEU
          </button>
        </div>
      </div>

      <div className="analytics-chart-legend">
        {metricView === 'both' && (
          <>
            <span className="legend-item">
              <span className="legend-swatch swatch-freight" />
              Total Freight Booked (USD)
            </span>
            <span className="legend-item">
              <span className="legend-swatch swatch-profit" />
              Estimated Net Profit (USD)
            </span>
          </>
        )}
        {metricView === 'profit' && (
          <span className="legend-item">
            <span className="legend-swatch swatch-profit" />
            Daily Net Profit (USD)
          </span>
        )}
        {metricView === 'volume' && (
          <>
            <span className="legend-item">
              <span className="legend-swatch swatch-freight" />
              Total Bookings
            </span>
            <span className="legend-item">
              <span className="legend-swatch swatch-teal" />
              Approved TEUs
            </span>
          </>
        )}
      </div>

      <div className="analytics-svg-wrap">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="analytics-svg"
          role="img"
          aria-label="Freight and profit chart"
        >
          <defs>
            <linearGradient id="gradFreight" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#1769AA" />
              <stop offset="100%" stopColor="#3B82F6" stopOpacity="0.82" />
            </linearGradient>
            <linearGradient id="gradProfit" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#059669" />
              <stop offset="100%" stopColor="#34D399" stopOpacity="0.88" />
            </linearGradient>
            <linearGradient id="gradTeal" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#0891B2" />
              <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.85" />
            </linearGradient>
          </defs>

          {/* Horizontal Gridlines & Y-Axis Labels */}
          {yTicks.map((tickVal, idx) => {
            const y = pad.top + plotH - (tickVal / maxVal) * plotH;
            return (
              <g key={idx}>
                <line
                  x1={pad.left}
                  y1={y}
                  x2={svgWidth - pad.right}
                  y2={y}
                  stroke={idx === 0 ? '#CBD5E1' : '#E2E8F0'}
                  strokeDasharray={idx === 0 ? undefined : '4 4'}
                  strokeWidth="1"
                />
                <text
                  x={pad.left - 10}
                  y={y + 4}
                  textAnchor="end"
                  className="chart-axis-text"
                >
                  {metricView === 'volume'
                    ? Math.round(tickVal)
                    : formatUsd(tickVal, true)}
                </text>
              </g>
            );
          })}

          {/* Hover Column Highlight */}
          {hoveredIdx !== null && chartData[hoveredIdx] && (
            <rect
              x={pad.left + hoveredIdx * slotW + 2}
              y={pad.top}
              width={Math.max(slotW - 4, 8)}
              height={plotH}
              rx="6"
              fill="#EAF3FB"
              opacity="0.65"
            />
          )}

          {/* Bars per day */}
          {chartData.map((d, idx) => {
            const slotX = pad.left + idx * slotW;
            const centerX = slotX + slotW / 2;
            const isHovered = hoveredIdx === idx;

            const showXLabel = idx % xLabelStep === 0 || idx === chartData.length - 1;

            if (metricView === 'both') {
              const bw = Math.min(maxBarW * 0.68, Math.max((slotW - 10) / 2.2, 5));
              const gap = Math.min(4, bw * 0.35);
              const fVal = Number(d.freight_usd || 0);
              const pVal = Number(d.profit_usd || 0);
              const fH = fVal > 0 ? Math.max((fVal / maxVal) * plotH, 4) : 0;
              const pH = pVal > 0 ? Math.max((pVal / maxVal) * plotH, 4) : 0;

              return (
                <g
                  key={d.date}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={slotX}
                    y={pad.top}
                    width={slotW}
                    height={plotH + pad.bottom}
                    fill="transparent"
                  />
                  {fH > 0 && (
                    <rect
                      x={centerX - bw - gap / 2}
                      y={pad.top + plotH - fH}
                      width={bw}
                      height={fH}
                      rx="4"
                      fill="url(#gradFreight)"
                      opacity={hoveredIdx === null || isHovered ? 1 : 0.65}
                    />
                  )}
                  {pH > 0 && (
                    <rect
                      x={centerX + gap / 2}
                      y={pad.top + plotH - pH}
                      width={bw}
                      height={pH}
                      rx="4"
                      fill="url(#gradProfit)"
                      opacity={hoveredIdx === null || isHovered ? 1 : 0.65}
                    />
                  )}
                  {showXLabel && (
                    <text
                      x={centerX}
                      y={svgHeight - 14}
                      textAnchor="middle"
                      className={`chart-axis-text ${isHovered ? 'is-active' : ''}`}
                    >
                      {d.label}
                    </text>
                  )}
                </g>
              );
            }

            if (metricView === 'profit') {
              const bw = Math.min(maxBarW, Math.max(slotW * 0.52, 6));
              const pVal = Number(d.profit_usd || 0);
              const pH = pVal > 0 ? Math.max((pVal / maxVal) * plotH, 4) : 0;
              return (
                <g
                  key={d.date}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  style={{ cursor: 'pointer' }}
                >
                  <rect
                    x={slotX}
                    y={pad.top}
                    width={slotW}
                    height={plotH + pad.bottom}
                    fill="transparent"
                  />
                  {pH > 0 && (
                    <rect
                      x={centerX - bw / 2}
                      y={pad.top + plotH - pH}
                      width={bw}
                      height={pH}
                      rx="4"
                      fill="url(#gradProfit)"
                      opacity={hoveredIdx === null || isHovered ? 1 : 0.65}
                    />
                  )}
                  {showXLabel && (
                    <text
                      x={centerX}
                      y={svgHeight - 14}
                      textAnchor="middle"
                      className={`chart-axis-text ${isHovered ? 'is-active' : ''}`}
                    >
                      {d.label}
                    </text>
                  )}
                </g>
              );
            }

            // volume view (bookings & TEU)
            const bw = Math.min(maxBarW * 0.68, Math.max((slotW - 10) / 2.2, 5));
            const gap = Math.min(4, bw * 0.35);
            const bCount = Number(d.bookings_count || 0);
            const tCount = Number(d.containers || 0);
            const bH = bCount > 0 ? Math.max((bCount / maxVal) * plotH, 4) : 0;
            const tH = tCount > 0 ? Math.max((tCount / maxVal) * plotH, 4) : 0;

            return (
              <g
                key={d.date}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: 'pointer' }}
              >
                <rect
                  x={slotX}
                  y={pad.top}
                  width={slotW}
                  height={plotH + pad.bottom}
                  fill="transparent"
                />
                {bH > 0 && (
                  <rect
                    x={centerX - bw - gap / 2}
                    y={pad.top + plotH - bH}
                    width={bw}
                    height={bH}
                    rx="4"
                    fill="url(#gradFreight)"
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.65}
                  />
                )}
                {tH > 0 && (
                  <rect
                    x={centerX + gap / 2}
                    y={pad.top + plotH - tH}
                    width={bw}
                    height={tH}
                    rx="4"
                    fill="url(#gradTeal)"
                    opacity={hoveredIdx === null || isHovered ? 1 : 0.65}
                  />
                )}
                {showXLabel && (
                  <text
                    x={centerX}
                    y={svgHeight - 14}
                    textAnchor="middle"
                    className={`chart-axis-text ${isHovered ? 'is-active' : ''}`}
                  >
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Profit Trend Overlay Line */}
          {metricView !== 'volume' && profitLinePoints && (
            <g pointerEvents="none">
              <polyline
                fill="none"
                stroke="#047857"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                strokeOpacity="0.65"
                points={profitLinePoints}
              />
              {chartData.map((d, idx) => {
                if (Number(d.profit_usd || 0) <= 0) return null;
                const cx = pad.left + idx * slotW + slotW / 2;
                const cy = pad.top + plotH - (Number(d.profit_usd || 0) / maxVal) * plotH;
                return (
                  <circle
                    key={`dot-${d.date}`}
                    cx={cx}
                    cy={cy}
                    r={hoveredIdx === idx ? 5 : 3}
                    fill="#FFFFFF"
                    stroke="#047857"
                    strokeWidth="2"
                  />
                );
              })}
            </g>
          )}
        </svg>

        {/* Live Interactive Readout Strip */}
        <div className="analytics-readout-strip">
          {activePoint ? (
            <>
              <span className="readout-date">{activePoint.label} ({activePoint.date})</span>
              <span className="readout-sep">•</span>
              <span>Freight: <strong>{formatUsd(activePoint.freight_usd)}</strong></span>
              <span className="readout-sep">•</span>
              <span className="readout-profit">Net Profit: <strong>{formatUsd(activePoint.profit_usd)}</strong></span>
              <span className="readout-sep">•</span>
              <span>Bookings: <strong>{activePoint.bookings_count}</strong> ({activePoint.approved_count} Approved)</span>
              <span className="readout-sep">•</span>
              <span>Volume: <strong>{activePoint.containers} TEU</strong></span>
            </>
          ) : (
            <span className="readout-hint">Hover over any date column to inspect daily freight revenue, net profit, and container volume.</span>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Interactive SVG Donut Chart for Booking Status Mix
 */
function StatusBreakdownCard({ statusBreakdown = [], summary = {}, range, onDrillDown }) {
  const [hoveredStatus, setHoveredStatus] = useState(null);

  const items = useMemo(() => {
    const filtered = (statusBreakdown || []).filter((s) => s.count > 0 || s.status === 'Approved' || s.status === 'Pending');
    return filtered.length > 0 ? filtered : (statusBreakdown || []);
  }, [statusBreakdown]);

  const totalCount = useMemo(
    () => (statusBreakdown || []).reduce((acc, s) => acc + Number(s.count || 0), 0),
    [statusBreakdown]
  );

  const approvedCount = useMemo(() => {
    const found = (statusBreakdown || []).find((s) => s.status === 'Approved');
    return found ? Number(found.count || 0) : 0;
  }, [statusBreakdown]);

  const approvalRate = totalCount > 0 ? Math.round((approvedCount / totalCount) * 100) : 0;

  const size = 180;
  const strokeWidth = 24;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const segments = useMemo(() => {
    if (totalCount === 0) return [];
    const active = (statusBreakdown || []).filter((s) => Number(s.count || 0) > 0);
    return active.reduce((acc, s) => {
      const prev = acc.length > 0 ? acc[acc.length - 1] : null;
      const offset = prev ? prev.offset + prev.dash : 0;
      const fraction = Number(s.count) / totalCount;
      const dash = fraction * circumference;
      acc.push({
        ...s,
        fraction,
        dash,
        offset,
        color: (STATUS_META[s.status] || STATUS_META.Pending).color,
      });
      return acc;
    }, []);
  }, [statusBreakdown, totalCount, circumference]);

  return (
    <div className="analytics-card">
      <div className="analytics-card-header">
        <div>
          <div className="analytics-card-kicker">
            <PieChart size={14} />
            <span>Booking Pipeline</span>
          </div>
          <h4 className="analytics-card-title">Status Distribution</h4>
        </div>
        <span className="analytics-range-chip">{RANGE_LABELS[range] || 'Last 7 Days'}</span>
      </div>

      <div className="donut-layout">
        <div className="donut-svg-wrap">
          <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke="#EEF2F6"
              strokeWidth={strokeWidth}
            />
            <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
              {segments.map((seg) => (
                <circle
                  key={seg.status}
                  cx={size / 2}
                  cy={size / 2}
                  r={radius}
                  fill="none"
                  stroke={seg.color}
                  strokeWidth={hoveredStatus === seg.status ? strokeWidth + 4 : strokeWidth}
                  strokeDasharray={`${seg.dash} ${circumference}`}
                  strokeDashoffset={-seg.offset}
                  onMouseEnter={() => setHoveredStatus(seg.status)}
                  onMouseLeave={() => setHoveredStatus(null)}
                  style={{ transition: 'stroke-width 0.15s ease, opacity 0.15s ease', cursor: 'pointer' }}
                  opacity={hoveredStatus && hoveredStatus !== seg.status ? 0.5 : 1}
                />
              ))}
            </g>
          </svg>
          <div className="donut-center-label">
            <div className="donut-center-val">{totalCount}</div>
            <div className="donut-center-sub">{approvalRate}% Approved</div>
          </div>
        </div>

        <div className="donut-legend-list">
          {items.map((item) => {
            const meta = STATUS_META[item.status] || STATUS_META.Pending;
            const pct = totalCount > 0 ? Math.round((Number(item.count || 0) / totalCount) * 100) : 0;
            return (
              <div
                key={item.status}
                role={onDrillDown ? 'button' : undefined}
                tabIndex={onDrillDown ? 0 : undefined}
                className={`donut-legend-row ${hoveredStatus === item.status ? 'is-hovered' : ''} ${onDrillDown ? 'is-clickable' : ''}`}
                onMouseEnter={() => setHoveredStatus(item.status)}
                onMouseLeave={() => setHoveredStatus(null)}
                onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: item.status })}
                onKeyDown={(e) => {
                  if (onDrillDown && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onDrillDown('shipments', { bookingStatus: item.status });
                  }
                }}
                title={onDrillDown ? `View ${item.status} bookings (latest first)` : undefined}
              >
                <div className="donut-legend-left">
                  <span className="legend-dot" style={{ backgroundColor: meta.color }} />
                  <span className="donut-legend-name">{item.status}</span>
                </div>
                <div className="donut-legend-right">
                  <strong>{item.count}</strong>
                  <span className="donut-legend-pct">({pct}%)</span>
                  <span className="donut-legend-usd">{formatUsd(item.freight_usd)}</span>
                </div>
              </div>
            );
          })}
          {Number(summary?.pending_freight_usd || 0) > 0 && (
            <div className="analytics-inline-note">
              Pending pipeline value: <strong>{formatUsd(summary.pending_freight_usd)}</strong>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Horizontal Bar Ranking for Top Profitable Trade Lanes
 */
function TopTradeLanesCard({ lanes = [], range, onDrillDown }) {
  const maxFreight = useMemo(
    () => Math.max(...(lanes || []).map((l) => Number(l.freight_usd || 0)), 1),
    [lanes]
  );

  return (
    <div className="analytics-card">
      <div className="analytics-card-header">
        <div>
          <div className="analytics-card-kicker">
            <Route size={14} />
            <span>Corridor Performance</span>
          </div>
          <h4 className="analytics-card-title">Top Trade Lanes</h4>
        </div>
        <span className="analytics-range-chip">{RANGE_LABELS[range] || 'Last 7 Days'}</span>
      </div>

      {(!lanes || lanes.length === 0) ? (
        <div className="analytics-empty-box">
          No approved bookings recorded in this time range. Switch to Last 30 Days or All Time to inspect corridor history.
        </div>
      ) : (
        <div className="hbar-list">
          {lanes.map((lane, idx) => {
            const pct = Math.max(8, Math.round((Number(lane.freight_usd || 0) / maxFreight) * 100));
            return (
              <div
                key={lane.lane}
                role={onDrillDown ? 'button' : undefined}
                tabIndex={onDrillDown ? 0 : undefined}
                className={`hbar-item ${onDrillDown ? 'is-clickable' : ''}`}
                onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: 'Approved', search: lane.origin })}
                onKeyDown={(e) => {
                  if (onDrillDown && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onDrillDown('shipments', { bookingStatus: 'Approved', search: lane.origin });
                  }
                }}
                title={onDrillDown ? `View approved bookings for ${lane.origin} → ${lane.destination}` : undefined}
              >
                <div className="hbar-top-row">
                  <div className="hbar-label-group">
                    <span className="hbar-rank">#{idx + 1}</span>
                    <span className="hbar-name">{lane.origin} → {lane.destination}</span>
                  </div>
                  <div className="hbar-metrics-group">
                    <span className="hbar-freight">{formatUsd(lane.freight_usd)}</span>
                    <span className="hbar-profit-pill">+{formatUsd(lane.profit_usd)} profit</span>
                  </div>
                </div>
                <div className="hbar-track">
                  <div className="hbar-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="hbar-sub-row">
                  <span>{lane.bookings_count} booking{lane.bookings_count === 1 ? '' : 's'}</span>
                  <span>•</span>
                  <span>{lane.containers} TEU</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/**
 * Cargo Type & TEU Mix Breakdown
 */
function CargoMixCard({ cargoMix = [], range }) {
  return (
    <div className="analytics-card">
      <div className="analytics-card-header">
        <div>
          <div className="analytics-card-kicker">
            <Package size={14} />
            <span>Commodity & TEU Mix</span>
          </div>
          <h4 className="analytics-card-title">Cargo Revenue Breakdown</h4>
        </div>
        <span className="analytics-range-chip">{RANGE_LABELS[range] || 'Last 7 Days'}</span>
      </div>

      {(!cargoMix || cargoMix.length === 0) ? (
        <div className="analytics-empty-box">
          No approved cargo data in this time window.
        </div>
      ) : (
        <div className="cargo-mix-list">
          {cargoMix.map((c, idx) => {
            const barColor = CARGO_COLORS[idx % CARGO_COLORS.length];
            return (
              <div key={c.cargo_type} className="cargo-mix-item">
                <div className="cargo-mix-top">
                  <span className="cargo-mix-name">
                    <span className="legend-dot" style={{ backgroundColor: barColor }} />
                    {c.cargo_type}
                  </span>
                  <span className="cargo-mix-vals">
                    <strong>{formatUsd(c.freight_usd)}</strong>
                    <span className="cargo-share-badge">{c.share_percent}%</span>
                  </span>
                </div>
                <div className="cargo-mix-track">
                  <div
                    className="cargo-mix-fill"
                    style={{ width: `${Math.max(4, c.share_percent)}%`, backgroundColor: barColor }}
                  />
                </div>
                <div className="cargo-mix-foot">
                  <span>{c.containers} TEU • {c.bookings_count} booking{c.bookings_count === 1 ? '' : 's'}</span>
                  <span className="text-emerald">Net Profit: {formatUsd(c.profit_usd)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function AdminAnalyticsSection({
  analytics,
  loading,
  range,
  onRangeChange,
  onDrillDown,
}) {
  const summary = analytics?.summary || {};
  const dailySeries = analytics?.daily_series || [];
  const statusBreakdown = analytics?.status_breakdown || [];
  const topLanes = analytics?.top_trade_lanes || [];
  const cargoMix = analytics?.cargo_mix || [];

  return (
    <section className="analytics-section" aria-label="Commercial Analytics Dashboard">
      <div className="analytics-toolbar">
        <div className="analytics-toolbar-left">
          <div className="analytics-title-badge">
            <BarChart3 size={18} />
          </div>
          <div>
            <h3 className="analytics-section-title">Commercial & Revenue Analytics</h3>
            <p className="analytics-section-sub">
              Live margin intelligence, freight revenue, and corridor utilization computed from approved bookings.
            </p>
          </div>
        </div>

        <div className="analytics-range-switcher" role="group" aria-label="Analytics Time Range">
          {[
            { key: '7d', label: 'Last 7 Days' },
            { key: '30d', label: 'Last 30 Days' },
            { key: 'all', label: 'All Time' },
          ].map((opt) => (
            <button
              key={opt.key}
              type="button"
              className={`analytics-range-btn ${range === opt.key ? 'active' : ''}`}
              onClick={() => onRangeChange(opt.key)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Period Financial Strip */}
      <div className="analytics-kpi-strip">
        <button
          type="button"
          className="analytics-mini-kpi kpi-blue is-clickable"
          onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: 'Approved' })}
          title="Open approved bookings (latest first)"
        >
          <div className="mini-kpi-icon">
            <Ship size={18} />
          </div>
          <div>
            <div className="mini-kpi-label">{RANGE_LABELS[range]} Freight Booked</div>
            <div className="mini-kpi-value">
              {loading ? '...' : formatUsd(summary.period_freight_usd)}
            </div>
            <div className="mini-kpi-sub">
              {summary.period_approved_count || 0} approved • {summary.period_teu_count || 0} TEU
            </div>
          </div>
        </button>

        <button
          type="button"
          className="analytics-mini-kpi kpi-emerald is-clickable"
          onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: 'Approved' })}
          title="Open approved bookings (latest first)"
        >
          <div className="mini-kpi-icon">
            <DollarSign size={18} />
          </div>
          <div>
            <div className="mini-kpi-label">{RANGE_LABELS[range]} Net Profit</div>
            <div className="mini-kpi-value text-emerald">
              {loading ? '...' : formatUsd(summary.period_profit_usd)}
            </div>
            <div className="mini-kpi-sub">
              Avg Margin: <strong>{summary.period_margin_percent ?? 0}%</strong>
            </div>
          </div>
        </button>

        <button
          type="button"
          className="analytics-mini-kpi kpi-navy is-clickable"
          onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: 'Approved' })}
          title="Open all approved bookings (latest first)"
        >
          <div className="mini-kpi-icon">
            <ArrowUpRight size={18} />
          </div>
          <div>
            <div className="mini-kpi-label">All-Time Net Profit</div>
            <div className="mini-kpi-value">
              {loading ? '...' : formatUsd(summary.all_time_profit_usd)}
            </div>
            <div className="mini-kpi-sub">
              {summary.avg_margin_percent ?? 0}% margin on {formatUsd(summary.all_time_freight_usd)}
            </div>
          </div>
        </button>

        <button
          type="button"
          className="analytics-mini-kpi kpi-amber is-clickable"
          onClick={() => onDrillDown && onDrillDown('shipments', { bookingStatus: 'Approved' })}
          title="Open approved bookings (latest first)"
        >
          <div className="mini-kpi-icon">
            <TrendingUp size={18} />
          </div>
          <div>
            <div className="mini-kpi-label">Operating Cost ({RANGE_LABELS[range]})</div>
            <div className="mini-kpi-value">
              {loading ? '...' : formatUsd(summary.period_cost_usd)}
            </div>
            <div className="mini-kpi-sub">
              Cancelled value: {formatUsd(summary.cancelled_freight_usd)}
            </div>
          </div>
        </button>
      </div>

      {loading && !analytics ? (
        <div className="loading-state">Loading commercial analytics charts...</div>
      ) : (
        <div className="analytics-charts-grid">
          <FreightProfitTrendChart series={dailySeries} range={range} />
          <StatusBreakdownCard
            statusBreakdown={statusBreakdown}
            summary={summary}
            range={range}
            onDrillDown={onDrillDown}
          />
          <TopTradeLanesCard lanes={topLanes} range={range} onDrillDown={onDrillDown} />
          <CargoMixCard cargoMix={cargoMix} range={range} />
        </div>
      )}
    </section>
  );
}
