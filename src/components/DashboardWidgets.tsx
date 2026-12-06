import { CheckCircle2, Clock, CircleDot } from 'lucide-react';
import type { DashboardWidget, VisualDashboard } from '../types';

const PALETTE = ['#22D3EE', '#6366F1', '#10B981', '#F59E0B', '#F43F5E', '#A855F7'];

const TONE_CLASSES: Record<string, string> = {
  cyan: 'border-cyan-500/30 bg-cyan-500/5 text-cyan-300',
  indigo: 'border-indigo-500/30 bg-indigo-500/5 text-indigo-300',
  emerald: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-300',
  amber: 'border-amber-500/30 bg-amber-500/5 text-amber-300',
  rose: 'border-rose-500/30 bg-rose-500/5 text-rose-300',
};

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function KpiWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'kpi' }> }) {
  const cls = TONE_CLASSES[widget.tone || 'cyan'] || TONE_CLASSES.cyan;
  return (
    <div className={`rounded-2xl border p-4 bg-[#090B10] ${cls} space-y-1.5`}>
      <div className="text-[11px] uppercase tracking-wider text-slate-400 font-medium">{widget.title}</div>
      <div className="text-2xl font-semibold text-white">{widget.value}</div>
      {widget.delta && <div className="text-xs opacity-90">{widget.delta}</div>}
    </div>
  );
}

export function BarChartWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'bar' }> }) {
  const max = Math.max(1, ...widget.items.map((i) => Math.abs(i.value)));
  return (
    <div className="bg-[#090B10] border border-white/10 rounded-2xl p-4 space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">{widget.title}</h4>
      <div className="space-y-2.5">
        {widget.items.map((item, idx) => {
          const pct = Math.max(4, Math.round((Math.abs(item.value) / max) * 100));
          const color = PALETTE[idx % PALETTE.length];
          return (
            <div key={idx} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 truncate pr-2">{item.label}</span>
                <span className="text-white font-mono shrink-0">
                  {item.value.toLocaleString('pt-BR')}
                  {item.unit ? ` ${item.unit}` : ''}
                </span>
              </div>
              <div className="h-2 rounded-full bg-slate-800/80 overflow-hidden">
                <div
                  className="h-full rounded-full transition-all duration-500"
                  style={{ width: `${pct}%`, backgroundColor: color }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function LineChartWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'line' }> }) {
  const items = widget.items;
  const width = 420;
  const height = 160;
  const padX = 28;
  const padY = 20;
  const values = items.map((i) => i.value);
  const minVal = Math.min(...values);
  const maxVal = Math.max(...values);
  const range = Math.max(1e-6, maxVal - minVal);

  const coords = items.map((item, idx) => {
    const x =
      items.length === 1
        ? width / 2
        : padX + (idx / (items.length - 1)) * (width - padX * 2);
    const y =
      maxVal === minVal
        ? height / 2
        : height - padY - ((item.value - minVal) / range) * (height - padY * 2);
    return { x, y, item };
  });

  const polylinePoints = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const areaPoints =
    coords.length > 0
      ? `${coords[0].x},${height - padY} ${polylinePoints} ${coords[coords.length - 1].x},${height - padY}`
      : '';

  return (
    <div className="bg-[#090B10] border border-white/10 rounded-2xl p-4 space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">{widget.title}</h4>
      <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-44 overflow-visible">
        <defs>
          <linearGradient id={`area-${widget.id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.35" />
            <stop offset="100%" stopColor="#22D3EE" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="rgba(255,255,255,0.08)" />
        {areaPoints && <polygon points={areaPoints} fill={`url(#area-${widget.id})`} />}
        {polylinePoints && (
          <polyline
            fill="none"
            stroke="#22D3EE"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={polylinePoints}
          />
        )}
        {coords.map((c, idx) => (
          <g key={idx}>
            <circle cx={c.x} cy={c.y} r="4" fill="#090B10" stroke="#22D3EE" strokeWidth="2.2" />
            <text x={c.x} y={c.y - 9} textAnchor="middle" fill="#E2E8F0" fontSize="10">
              {c.item.value.toLocaleString('pt-BR')}
            </text>
            <text x={c.x} y={height - 4} textAnchor="middle" fill="#94A3B8" fontSize="9.5">
              {c.item.label.slice(0, 10)}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function DonutChartWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'donut' }> }) {
  const total = Math.max(
    1,
    widget.items.reduce((acc, i) => acc + Math.max(0, i.value), 0)
  );
  const r = 46;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div className="bg-[#090B10] border border-white/10 rounded-2xl p-4 space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">{widget.title}</h4>
      <div className="flex flex-col sm:flex-row items-center gap-4">
        <svg viewBox="0 0 120 120" className="w-32 h-32 shrink-0">
          <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="14" />
          {widget.items.map((item, idx) => {
            const val = Math.max(0, item.value);
            const len = (val / total) * c;
            const dashArray = `${len} ${c - len}`;
            const dashOffset = -offset;
            offset += len;
            return (
              <circle
                key={idx}
                cx="60"
                cy="60"
                r={r}
                fill="none"
                stroke={PALETTE[idx % PALETTE.length]}
                strokeWidth="14"
                strokeDasharray={dashArray}
                strokeDashoffset={dashOffset}
                transform="rotate(-90 60 60)"
              />
            );
          })}
          <text x="60" y="57" textAnchor="middle" fill="#FFFFFF" fontSize="15" fontWeight="600">
            {total.toLocaleString('pt-BR')}
          </text>
          <text x="60" y="72" textAnchor="middle" fill="#94A3B8" fontSize="9">
            TOTAL
          </text>
        </svg>

        <div className="flex-1 w-full space-y-1.5 text-xs">
          {widget.items.map((item, idx) => {
            const pct = Math.round((Math.max(0, item.value) / total) * 100);
            return (
              <div key={idx} className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                  />
                  <span className="text-slate-300 truncate">{item.label}</span>
                </div>
                <span className="text-slate-400 font-mono shrink-0">
                  {item.value.toLocaleString('pt-BR')} ({pct}%)
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function TableWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'table' }> }) {
  return (
    <div className="bg-[#090B10] border border-white/10 rounded-2xl p-4 space-y-3 overflow-x-auto">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">{widget.title}</h4>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-white/10 text-slate-400">
            {widget.columns.map((col, idx) => (
              <th key={idx} className="py-2 pr-4 font-semibold">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {widget.rows.map((row, rIdx) => (
            <tr key={rIdx} className="text-slate-200">
              {row.map((cell, cIdx) => (
                <td key={cIdx} className="py-2 pr-4">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TimelineWidget({ widget }: { widget: Extract<DashboardWidget, { type: 'timeline' }> }) {
  return (
    <div className="bg-[#090B10] border border-white/10 rounded-2xl p-4 space-y-3">
      <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-300">{widget.title}</h4>
      <div className="space-y-3">
        {widget.items.map((item, idx) => {
          const Icon =
            item.status === 'done'
              ? CheckCircle2
              : item.status === 'active'
                ? CircleDot
                : Clock;
          const colorCls =
            item.status === 'done'
              ? 'text-emerald-400'
              : item.status === 'active'
                ? 'text-cyan-400'
                : 'text-slate-400';
          return (
            <div key={idx} className="flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${colorCls}`} />
              <div className="min-w-0">
                <div className="text-xs font-medium text-white">{item.title}</div>
                <div className="text-[11px] text-slate-400">{item.date}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function exportDashboardToPrintHtml(dashboard: VisualDashboard): void {
  const win = window.open('', '_blank', 'width=960,height=760');
  if (!win) return;

  const widgetHtml = dashboard.widgets
    .map((w) => {
      if (w.type === 'kpi') {
        return `<div class="card kpi"><div class="label">${escapeHtml(w.title)}</div><div class="val">${escapeHtml(w.value)}</div>${w.delta ? `<div class="delta">${escapeHtml(w.delta)}</div>` : ''}</div>`;
      }
      if (w.type === 'bar' || w.type === 'line' || w.type === 'donut') {
        const rows = w.items
          .map((i) => `<li><strong>${escapeHtml(i.label)}:</strong> ${i.value.toLocaleString('pt-BR')}</li>`)
          .join('');
        return `<div class="card"><h3>${escapeHtml(w.title)}</h3><ul>${rows}</ul></div>`;
      }
      if (w.type === 'table') {
        const head = w.columns.map((c) => `<th>${escapeHtml(c)}</th>`).join('');
        const body = w.rows
          .map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join('')}</tr>`)
          .join('');
        return `<div class="card full"><h3>${escapeHtml(w.title)}</h3><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
      }
      const tl = w.items
        .map((i) => `<li><strong>${escapeHtml(i.date)}</strong> — ${escapeHtml(i.title)} (${escapeHtml(i.status)})</li>`)
        .join('');
      return `<div class="card"><h3>${escapeHtml(w.title)}</h3><ul>${tl}</ul></div>`;
    })
    .join('');

  win.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(dashboard.title)}</title>
  <style>
    body{font-family:Inter,system-ui,sans-serif;padding:32px;color:#0f172a;background:#fff}
    h1{margin:0 0 4px;font-size:22px} .sub{color:#475569;font-size:13px;margin-bottom:16px}
    .summary{background:#f8fafc;border-left:4px solid #6366f1;padding:12px 16px;margin-bottom:20px;font-size:13px;line-height:1.5}
    .grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px}
    .card{border:1px solid #e2e8f0;border-radius:10px;padding:14px} .full{grid-column:span 2}
    .label{font-size:11px;text-transform:uppercase;color:#64748b} .val{font-size:22px;font-weight:700;margin-top:4px}
    .delta{font-size:12px;color:#0284c7;margin-top:2px} h3{margin:0 0 8px;font-size:13px;text-transform:uppercase;color:#334155}
    table{width:100%;border-collapse:collapse;font-size:12px} th,td{border-bottom:1px solid #e2e8f0;padding:6px 8px;text-align:left}
    ul{margin:0;padding-left:18px;font-size:12px;line-height:1.6}
    @media print { body{padding:16px} }
  </style></head><body>
    <h1>${escapeHtml(dashboard.title)}</h1>
    <div class="sub">${escapeHtml(dashboard.subtitle)} · Gerado por AURA em ${new Date(dashboard.createdAt).toLocaleString('pt-BR')}</div>
    <div class="summary">${escapeHtml(dashboard.summary)}</div>
    <div class="grid">${widgetHtml}</div>
    <script>window.onload=()=>window.print();</script>
  </body></html>`);
  win.document.close();
}
