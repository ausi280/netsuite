import {
  Bar,
  BarChart,
  Cell,
  ComposedChart,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';
import type { ReactNode } from 'react';
import { C } from '../../config/hrDashboardModel';

/**
 * Charts for the Headcount / HHRR dashboard, drawn to look like HR's Chart.js reference: value
 * labels above each bar, hidden value axis, rounded bars, Halyard Display.
 */

const FONT = "'Halyard Display','Helvetica Neue',Arial,sans-serif";
const tickStyle = (size = 12, color = C.gray, weight: number | string = 300) => ({ fill: color, fontSize: size, fontFamily: FONT, fontWeight: weight });

interface TipContent {
  title: string;
  lines: string[];
}

function TipBox({ title, lines }: TipContent) {
  return (
    <div style={{ background: 'rgba(0,0,0,0.8)', color: '#fff', borderRadius: 6, padding: '6px 9px', fontFamily: FONT, fontSize: 12 }}>
      <div style={{ fontWeight: 700, marginBottom: 2 }}>{title}</div>
      {lines.map((l) => (
        <div key={l}>{l}</div>
      ))}
    </div>
  );
}

type TipFn = (index: number) => TipContent;

function tipContent(tip: TipFn) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return ({ active, payload }: any) => {
    if (!active || !payload?.length) return null;
    const idx = payload[0]?.payload?.__i;
    return typeof idx === 'number' ? <TipBox {...tip(idx)} /> : null;
  };
}

export interface BarDatum {
  label: string;
  value: number;
  color: string;
}

interface DashBarsProps {
  data: BarDatum[];
  format: (v: number) => string;
  height: number;
  tip: TipFn;
  onSelect?: (index: number) => void;
  labelSize?: number;
  tickSize?: number;
  tickColor?: string;
  tickWeight?: number;
  /** Slanted category labels (brand bars). */
  slanted?: boolean;
  horizontal?: boolean;
  maxBarSize?: number;
}

export function DashBars({ data, format, height, tip, onSelect, labelSize = 15, tickSize = 12, tickColor = C.gray, tickWeight = 300, slanted, horizontal, maxBarSize = 70 }: DashBarsProps) {
  const rows = data.map((d, i) => ({ ...d, __i: i }));
  const label = { fill: C.dark, fontFamily: FONT, fontSize: labelSize, fontWeight: 600 };

  if (horizontal) {
    return (
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 56, left: 4, bottom: 4 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="label" width={170} tick={tickStyle(tickSize, C.dark, tickWeight)} axisLine={false} tickLine={false} interval={0} />
            <Tooltip cursor={{ fill: 'rgba(63,140,255,0.06)' }} content={tipContent(tip)} />
            <Bar dataKey="value" radius={[0, 5, 5, 0]} maxBarSize={maxBarSize} isAnimationActive={false}>
              {rows.map((r) => (
                <Cell key={r.__i} fill={r.color} />
              ))}
              <LabelList dataKey="value" position="right" formatter={(v: unknown) => format(Number(v))} style={label} />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: 26, right: 4, left: 4, bottom: 0 }}>
          <XAxis
            dataKey="label"
            tick={tickStyle(tickSize, tickColor, tickWeight)}
            axisLine={false}
            tickLine={false}
            interval={0}
            angle={slanted ? -50 : 0}
            textAnchor={slanted ? 'end' : 'middle'}
            height={slanted ? 80 : 28}
          />
          <YAxis hide domain={[0, 'auto']} />
          <Tooltip cursor={{ fill: 'rgba(63,140,255,0.06)' }} content={tipContent(tip)} />
          <Bar
            dataKey="value"
            radius={[6, 6, 0, 0]}
            maxBarSize={maxBarSize}
            isAnimationActive={false}
            onClick={onSelect ? (_d: unknown, i: number) => onSelect(i) : undefined}
            style={onSelect ? { cursor: 'pointer' } : undefined}
          >
            {rows.map((r) => (
              <Cell key={r.__i} fill={r.color} />
            ))}
            <LabelList dataKey="value" position="top" formatter={(v: unknown) => format(Number(v))} style={label} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface Series {
  name: string;
  color: string;
  values: number[];
}

interface DashGroupedProps {
  labels: string[];
  series: Series[];
  height: number;
  format: (v: number) => string;
  showLabels?: boolean;
  showYAxis?: boolean;
  tickSize?: number;
  tickColor?: string;
  tickWeight?: number;
  maxBarSize?: number;
}

/** Side-by-side bars per category with the legend top-right, like Chart.js' default grouped bar. */
export function DashGrouped({ labels, series, height, format, showLabels = true, showYAxis = false, tickSize = 12, tickColor = C.gray, tickWeight = 300, maxBarSize = 30 }: DashGroupedProps) {
  const rows = labels.map((label, i) => {
    const row: Record<string, string | number> = { label };
    series.forEach((s, j) => {
      row[`s${j}`] = s.values[i];
    });
    return row;
  });
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={rows} margin={{ top: showLabels ? 24 : 8, right: 4, left: showYAxis ? -8 : 4, bottom: 0 }} barCategoryGap="12%">
          {showYAxis ? <CartesianGrid vertical={false} stroke="#eee" /> : null}
          <XAxis dataKey="label" tick={tickStyle(tickSize, tickColor, tickWeight)} axisLine={false} tickLine={false} interval={0} />
          <YAxis hide={!showYAxis} tick={tickStyle(11)} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: 'rgba(63,140,255,0.06)' }}
            contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: 6, fontFamily: FONT, fontSize: 12 }}
            labelStyle={{ color: '#fff', fontWeight: 700 }}
            itemStyle={{ color: '#fff' }}
            formatter={(v: unknown) => format(Number(v))}
          />
          <Legend verticalAlign="top" align="right" iconType="square" iconSize={11} wrapperStyle={{ fontFamily: FONT, fontSize: 13, color: C.dark, paddingBottom: 10 }} />
          {series.map((s, j) => (
            <Bar key={s.name} dataKey={`s${j}`} name={s.name} fill={s.color} radius={[3, 3, 0, 0]} maxBarSize={maxBarSize} isAnimationActive={false}>
              {showLabels ? (
                <LabelList
                  dataKey={`s${j}`}
                  position="top"
                  formatter={(v: unknown) => (Number(v) > 0 ? format(Number(v)) : '')}
                  style={{ fill: C.dark, fontFamily: FONT, fontSize: 12, fontWeight: 700 }}
                />
              ) : null}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

interface DashDonutProps {
  data: BarDatum[];
  height: number;
  /** Inner radius as a % of the outer one (Chart.js "cutout"). */
  cutout: number;
  sliceLabel: (value: number, total: number) => string;
  sliceLabelSize?: number;
  tip: TipFn;
  legendRight?: boolean;
}

export function DashDonut({ data, height, cutout, sliceLabel, sliceLabelSize = 16, tip, legendRight }: DashDonutProps) {
  const rows = data.map((d, i) => ({ ...d, __i: i }));
  const total = data.reduce((s, d) => s + d.value, 0);
  const RAD = Math.PI / 180;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const renderLabel = (p: any) => {
    if (!p.value) return null;
    const r = p.innerRadius + (p.outerRadius - p.innerRadius) / 2;
    const x = p.cx + r * Math.cos(-p.midAngle * RAD);
    const y = p.cy + r * Math.sin(-p.midAngle * RAD);
    return (
      <text x={x} y={y} fill="#fff" textAnchor="middle" dominantBaseline="central" style={{ fontFamily: FONT, fontSize: sliceLabelSize, fontWeight: 700 }}>
        {sliceLabel(p.value, total)}
      </text>
    );
  };

  const chart = (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie
          data={rows}
          dataKey="value"
          nameKey="label"
          startAngle={90}
          endAngle={-270}
          innerRadius={`${cutout}%`}
          outerRadius="95%"
          stroke="#fff"
          strokeWidth={3}
          isAnimationActive={false}
          labelLine={false}
          label={renderLabel}
        >
          {rows.map((r) => (
            <Cell key={r.__i} fill={r.color} />
          ))}
        </Pie>
        <Tooltip content={tipContent(tip)} />
      </PieChart>
    </ResponsiveContainer>
  );

  if (!legendRight) return <div style={{ height }}>{chart}</div>;
  return (
    <div style={{ height, display: 'flex', alignItems: 'center', gap: 16 }}>
      <div style={{ flex: 1, height: '100%', minWidth: 0 }}>{chart}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {data.map((d) => (
          <span key={d.label} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontFamily: FONT, fontSize: 14, fontWeight: 500, color: C.dark }}>
            <span style={{ width: 12, height: 12, background: d.color, display: 'inline-block' }} />
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

interface DashLineProps {
  labels: string[];
  values: number[];
  height: number;
  format: (v: number) => string;
  name: string;
}

export function DashLine({ labels, values, height, format, name }: DashLineProps) {
  const rows = labels.map((label, i) => ({ label, value: values[i] }));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={rows} margin={{ top: 26, right: 24, left: 24, bottom: 0 }}>
          <XAxis dataKey="label" tick={tickStyle(11)} axisLine={false} tickLine={false} />
          <YAxis hide domain={[0, 'auto']} />
          <Tooltip
            contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: 6, fontFamily: FONT, fontSize: 12 }}
            labelStyle={{ color: '#fff', fontWeight: 700 }}
            itemStyle={{ color: '#fff' }}
            formatter={(v: unknown) => format(Number(v))}
          />
          <Line type="monotone" dataKey="value" name={name} stroke={C.dark} strokeWidth={3} dot={{ r: 5, fill: C.dark, stroke: C.dark }} isAnimationActive={false}>
            <LabelList dataKey="value" position="top" formatter={(v: unknown) => format(Number(v))} style={{ fill: C.dark, fontFamily: FONT, fontSize: 13, fontWeight: 600 }} />
          </Line>
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

interface DashComboProps {
  labels: string[];
  bars: number[];
  line: number[];
  barName: string;
  lineName: string;
  height: number;
  format: (v: number) => string;
}

/** Bars on the left axis + a line on the right axis (medical leave cases vs. cumulative days). */
export function DashCombo({ labels, bars, line, barName, lineName, height, format }: DashComboProps) {
  const rows = labels.map((label, i) => ({ label, bar: bars[i], line: line[i] }));
  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={rows} margin={{ top: 8, right: 0, left: -8, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="#eee" />
          <XAxis dataKey="label" tick={tickStyle(11)} axisLine={false} tickLine={false} />
          <YAxis yAxisId="l" tick={tickStyle(11)} axisLine={false} tickLine={false} allowDecimals={false} />
          <YAxis yAxisId="r" orientation="right" tick={tickStyle(11)} axisLine={false} tickLine={false} />
          <Tooltip
            contentStyle={{ background: 'rgba(0,0,0,0.8)', border: 'none', borderRadius: 6, fontFamily: FONT, fontSize: 12 }}
            labelStyle={{ color: '#fff', fontWeight: 700 }}
            itemStyle={{ color: '#fff' }}
            formatter={(v: unknown) => format(Number(v))}
          />
          <Legend verticalAlign="top" align="right" iconSize={10} wrapperStyle={{ fontFamily: FONT, fontSize: 12, color: C.gray, paddingBottom: 8 }} />
          <Bar yAxisId="l" dataKey="bar" name={barName} fill={C.blue} radius={[6, 6, 0, 0]} maxBarSize={60} isAnimationActive={false} />
          <Line yAxisId="r" type="monotone" dataKey="line" name={lineName} stroke={C.dark} strokeWidth={2} dot={{ r: 4, fill: C.dark }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Title with the highlighted (blue) middle part, e.g. "Active Headcount [by Brand]". */
export function HlTitle({ parts }: { parts: string[] }): ReactNode {
  return (
    <>
      {parts[0]}
      <span style={{ color: C.blue }}>{parts[1]}</span>
      {parts[2]}
    </>
  );
}
