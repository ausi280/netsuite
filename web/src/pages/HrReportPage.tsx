import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/layout/AppShell';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { EmptyState } from '../components/common/EmptyState';
import { HrTrendChart } from '../components/charts/HrTrendChart';
import { DashBars, DashCombo, DashDonut, DashGrouped, DashLine, HlTitle, type BarDatum } from '../components/charts/HrDashCharts';
import { useHrEmployees } from '../hooks/useHrEmployees';
import { useEntities } from '../hooks/useEntities';
import { AsistenciaView } from '../components/hr/AsistenciaView';
import { VacacionesView } from '../components/hr/VacacionesView';
import { useHrLeave } from '../hooks/useHrLeave';
import { useHrDaily } from '../hooks/useHrDaily';
import {
  AREA_TR,
  COUNTRY_TR,
  GENDER_TR,
  HR_DICT,
  HR_LANGS,
  LEAVE_STATE_TR,
  LOCALES,
  MONTH_NAMES,
  TERM_TR,
  tr,
  type HrDict,
  type HrLang,
} from '../config/hrDashboardI18n';
import {
  AREA_COLORS,
  BUDGET_BY_YEAR,
  C,
  COUNTRIES,
  COUNTRY_PALETTE,
  GENDER_COLORS,
  activeAt,
  annualSeries,
  buildMonths,
  countBy,
  extendedPalette,
  monthlySeries,
  noCalidad,
  normalizeEmployees,
  normalizeIncapacities,
  turnoverBy,
  type Emp,
  type Incap,
  type Month,
  type TermFilter,
} from '../config/hrDashboardModel';
import s from './HrDashboard.module.css';

interface Ctx {
  t: HrDict;
  lang: HrLang;
  fmt: (v: number) => string;
  monthLabel: (mo: Month) => string;
}

const LANG_KEY = 'hrDashboardLang';
const pct1 = (v: number) => `${v.toFixed(1)}%`;
const cx = (...names: Array<string | false | undefined>) => names.filter(Boolean).join(' ');

function readLang(): HrLang {
  try {
    const v = localStorage.getItem(LANG_KEY);
    if (v === 'es' || v === 'en' || v === 'pt') return v;
  } catch {
    /* storage unavailable */
  }
  return 'en';
}

/* ------------------------------------------------------------------ */
/* Shared year / month picker                                         */
/* ------------------------------------------------------------------ */

interface PickerProps {
  ctx: Ctx;
  months: Month[];
  idx: number;
  onSelect: (idx: number) => void;
}

function MonthPicker({ ctx, months, idx, onSelect }: PickerProps) {
  const year = months[idx].y;
  const years = Array.from(new Set(months.map((m) => m.y)));
  const selectYear = (y: number) => {
    const ofYear = months.filter((m) => m.y === y);
    onSelect(months.indexOf(ofYear[ofYear.length - 1]));
  };
  return (
    <div className={s.tabbarWrap}>
      <div className={s.tabbarLabel}>{ctx.t.tabbarLabel}</div>
      <div className={cx(s.tabbar, s.yearbar)}>
        {years.map((y) => (
          <button key={y} type="button" className={cx(s.yearBtn, y === year && s.yearBtnActive)} onClick={() => selectYear(y)}>
            {y}
          </button>
        ))}
      </div>
      <div className={s.tabbar}>
        {months.map((mo, i) =>
          mo.y === year ? (
            <button key={mo.key} type="button" className={cx(s.tabBtn, i === idx && s.tabBtnActive, i === months.length - 1 && s.latest)} onClick={() => onSelect(i)}>
              {MONTH_NAMES[ctx.lang][mo.m]}
            </button>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Delta({ cls, text }: { cls: 'up' | 'down' | 'flat'; text: string }) {
  return <div className={cx(s.kpiDelta, s[cls])}>{text}</div>;
}

/* ------------------------------------------------------------------ */
/* Headcount module                                                   */
/* ------------------------------------------------------------------ */

function HeadcountView({ ctx, emps, months }: { ctx: Ctx; emps: Emp[]; months: Month[] }) {
  const { t, lang, fmt, monthLabel } = ctx;
  const [idx, setIdx] = useState(months.length - 1);
  const mo = months[idx];
  const year = mo.y;
  const series = useMemo(() => monthlySeries(emps, months), [emps, months]);
  const active = useMemo(() => activeAt(emps, mo.endDate), [emps, mo]);
  const cur = series[idx];
  const prev = idx > 0 ? series[idx - 1] : null;
  const yearIdx = series.map((_, i) => i).filter((i) => series[i].y === year);

  // KPI deltas
  const hcDelta = prev ? cur.hcEnd - prev.hcEnd : 0;
  const hcPct = prev && prev.hcEnd ? (hcDelta / prev.hcEnd) * 100 : 0;
  const rDelta = prev ? cur.rate - prev.rate : 0;

  // Brand
  const brandEntries = Object.entries(countBy(active, 'brand')).sort((a, b) => b[1] - a[1]);
  const brandColors = extendedPalette(brandEntries.length);
  const brandData: BarDatum[] = brandEntries.map(([k, v], i) => ({ label: k, value: v, color: brandColors[i] }));

  // Gender
  const gCounts = countBy(active, 'gender');
  const gOrder = ['Female', 'Male', 'Not specified'].filter((k) => gCounts[k]);
  const gTotal = gOrder.reduce((sum, k) => sum + gCounts[k], 0);
  const genderData: BarDatum[] = gOrder.map((k) => ({ label: tr(GENDER_TR, k, lang), value: gCounts[k], color: GENDER_COLORS[k] }));

  // Area by brand
  const brandsByTotal = brandEntries.map(([k]) => k);
  const areas = ['Sales', 'Collection', 'Other Areas'];
  const areaSeries = areas.map((a) => ({
    name: tr(AREA_TR, a, lang),
    color: AREA_COLORS[a],
    values: brandsByTotal.map((b) => active.filter((e) => e.brand === b && e.area === a).length),
  }));

  // Country
  const cEntries = Object.entries(countBy(active, 'country')).sort((a, b) => b[1] - a[1]);
  const cTotal = cEntries.reduce((sum, [, v]) => sum + v, 0);
  const countryData: BarDatum[] = cEntries.map(([k, v], i) => ({ label: tr(COUNTRY_TR, k, lang), value: v, color: COUNTRY_PALETTE[i % COUNTRY_PALETTE.length] }));

  // Comparative vs prior year vs budget
  const budget = BUDGET_BY_YEAR[year]?.[mo.m] ?? null;
  const hasLastYear = year - 1 >= 2024;
  const lyList = hasLastYear ? activeAt(emps, new Date(year - 1, mo.m + 1, 0)) : [];
  const compSeries = [{ name: t.legendCurrent, color: C.blue, values: COUNTRIES.map((c) => active.filter((e) => e.country === c).length) }];
  if (hasLastYear) compSeries.push({ name: t.legendLastYear, color: C.grayTint1, values: COUNTRIES.map((c) => lyList.filter((e) => e.country === c).length) });
  if (budget) compSeries.push({ name: t.legendBudget, color: C.dark, values: COUNTRIES.map((c) => (budget[c] ?? 0) + (c === 'Mexico' ? budget.Corporate ?? 0 : 0)) });

  // Turnover by country / department
  const byCountry = turnoverBy(emps, mo, 'country')
    .filter((r) => r.key !== 'Unassigned' || r.bajas > 0)
    .sort((a, b) => b.rate - a.rate);
  const byDept = turnoverBy(emps, mo, 'department')
    .filter((r) => r.bajas > 0)
    .sort((a, b) => b.rate - a.rate);
  const deptColors = extendedPalette(byDept.length);

  return (
    <>
      <MonthPicker ctx={ctx} months={months} idx={idx} onSelect={setIdx} />
      <div className={s.grid}>
        <div className={cx(s.card, s.span3, s.kpiBox)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box1Title} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          <div className={s.kpiValue}>{fmt(cur.hcEnd)}</div>
          <div className={s.kpiLabel}>{t.kpiLabel}</div>
          {prev ? (
            <Delta
              cls={hcDelta > 0 ? 'up' : hcDelta < 0 ? 'down' : 'flat'}
              text={`${hcDelta > 0 ? '▲' : hcDelta < 0 ? '▼' : '▬'} ${hcDelta > 0 ? '+' : ''}${fmt(hcDelta)} (${hcPct > 0 ? '+' : ''}${hcPct.toFixed(1)}%)`}
            />
          ) : (
            <Delta cls="flat" text={t.noPriorMonth} />
          )}
          <div className={s.kpiPrev}>{prev ? `${t.vsLabel} ${monthLabel(prev)}: ${fmt(prev.hcEnd)}` : ''}</div>
        </div>

        <div className={cx(s.card, s.span6)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box2Title} />
          </div>
          <div className={s.cardSub}>{t.box2Sub}</div>
          <DashBars
            height={240}
            data={yearIdx.map((i) => ({ label: MONTH_NAMES[lang][series[i].m], value: series[i].hcEnd, color: i === idx ? C.blue : C.blueTint3 }))}
            format={fmt}
            labelSize={17}
            tickSize={14}
            maxBarSize={90}
            onSelect={(i) => setIdx(yearIdx[i])}
            tip={(i) => ({ title: monthLabel(series[yearIdx[i]]), lines: [`${t.kpiLabel}: ${fmt(series[yearIdx[i]].hcEnd)}`] })}
          />
        </div>

        <div className={cx(s.card, s.span3, s.kpiBox)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box1bTitle} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          <div className={s.kpiValue}>{pct1(cur.rate)}</div>
          <div className={s.kpiLabel}>{`${t.tipDepartures}: ${fmt(cur.bajas)}`}</div>
          {prev ? (
            // Higher turnover is bad, so an increase shows red and a decrease green.
            <Delta
              cls={rDelta > 0.05 ? 'down' : rDelta < -0.05 ? 'up' : 'flat'}
              text={`${rDelta > 0.05 ? '▲' : rDelta < -0.05 ? '▼' : '▬'} ${rDelta > 0 ? '+' : ''}${rDelta.toFixed(1)} ${t.ptsLabel}`}
            />
          ) : (
            <Delta cls="flat" text={t.noPriorMonth} />
          )}
          <div className={s.kpiPrev}>{prev ? `${t.vsLabel} ${monthLabel(prev)}: ${pct1(prev.rate)}` : ''}</div>
        </div>

        <div className={cx(s.card, s.span6)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box3Title} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          <DashBars height={280} data={brandData} format={fmt} labelSize={13.5} tickSize={10} maxBarSize={30} slanted tip={(i) => ({ title: brandData[i].label, lines: [fmt(brandData[i].value)] })} />
        </div>

        <div className={cx(s.card, s.span6)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box4Title} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          <DashDonut
            height={220}
            cutout={62}
            data={genderData}
            sliceLabelSize={18}
            sliceLabel={(v, total) => (total ? `${((v / total) * 100).toFixed(0)}%` : '0%')}
            tip={(i) => ({ title: genderData[i].label, lines: [fmt(genderData[i].value)] })}
          />
          <div className={s.genderInfo}>
            {gOrder.map((k) => (
              <div className={s.gItem} key={k}>
                <span className={s.gNum}>
                  <span className={s.gSwatch} style={{ background: GENDER_COLORS[k] }} />
                  {fmt(gCounts[k])}
                </span>
                <span className={s.gLbl}>{tr(GENDER_TR, k, lang)}</span>
              </div>
            ))}
          </div>
          {gTotal === 0 ? <EmptyState message={t.noData} /> : null}
        </div>

        <div className={cx(s.card, s.span12)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box5Title} />
          </div>
          <div className={s.cardSub}>{`${monthLabel(mo)} · ${t.box5Sub}`}</div>
          <DashGrouped height={340} labels={brandsByTotal} series={areaSeries} format={fmt} tickSize={12.5} tickColor={C.dark} tickWeight={500} maxBarSize={32} />
        </div>

        <div className={cx(s.card, budget ? s.span5 : s.span12)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box6Title} />
          </div>
          <div className={s.cardSub}>{`${monthLabel(mo)} · ${t.box6Sub}`}</div>
          <DashDonut
            height={260}
            cutout={55}
            legendRight
            data={countryData}
            sliceLabelSize={14}
            sliceLabel={(v) => fmt(v)}
            tip={(i) => ({ title: countryData[i].label, lines: [cTotal ? pct1((countryData[i].value / cTotal) * 100) : '0.0%'] })}
          />
        </div>

        {budget ? (
          <div className={cx(s.card, s.span7)}>
            <div className={s.cardTitle}>
              <HlTitle parts={t.box10Title} />
            </div>
            <div className={s.cardSub}>{`${monthLabel(mo)} · ${t.box10Sub}`}</div>
            <DashGrouped height={280} labels={COUNTRIES.map((c) => tr(COUNTRY_TR, c, lang))} series={compSeries} format={fmt} tickSize={13} maxBarSize={26} />
          </div>
        ) : null}

        <div className={cx(s.card, s.span4)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box7Title} />
          </div>
          <div className={s.cardSub}>{year}</div>
          <DashBars
            height={260}
            data={yearIdx.map((i) => ({ label: MONTH_NAMES[lang][series[i].m], value: series[i].rate, color: i === idx ? C.dark : C.grayTint2 }))}
            format={pct1}
            labelSize={13}
            tickSize={11}
            maxBarSize={60}
            onSelect={(i) => setIdx(yearIdx[i])}
            tip={(i) => ({ title: monthLabel(series[yearIdx[i]]), lines: [`${t.tipTurnover}: ${pct1(series[yearIdx[i]].rate)}`, `${t.tipDepartures}: ${fmt(series[yearIdx[i]].bajas)}`] })}
          />
        </div>

        <div className={cx(s.card, s.span4)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box8Title} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          <DashBars
            height={300}
            data={byCountry.map((r, i) => ({ label: tr(COUNTRY_TR, r.key, lang), value: r.rate, color: COUNTRY_PALETTE[i % COUNTRY_PALETTE.length] }))}
            format={pct1}
            labelSize={17}
            tickSize={12.5}
            tickColor={C.dark}
            tickWeight={500}
            tip={(i) => ({ title: tr(COUNTRY_TR, byCountry[i].key, lang), lines: [`${t.tipTurnover}: ${pct1(byCountry[i].rate)}`, `${t.tipDepartures}: ${fmt(byCountry[i].bajas)}`] })}
          />
        </div>

        <div className={cx(s.card, s.span4)}>
          <div className={s.cardTitle}>
            <HlTitle parts={t.box9Title} />
          </div>
          <div className={s.cardSub}>{monthLabel(mo)}</div>
          {byDept.length === 0 ? (
            <EmptyState message={t.noData} />
          ) : (
            <DashBars
              height={300}
              data={byDept.map((r, i) => ({ label: r.key, value: r.rate, color: deptColors[i] }))}
              format={pct1}
              labelSize={15}
              tickSize={byDept.length > 4 ? 10 : 12.5}
              tickColor={C.dark}
              tickWeight={500}
              slanted={byDept.length > 3}
              tip={(i) => ({
                title: byDept[i].key,
                lines: [`${t.tipTurnover}: ${pct1(byDept[i].rate)}`, `${t.tipDepartures}: ${fmt(byDept[i].bajas)}`, `${t.tipCurrentActive}: ${fmt(byDept[i].hcEnd)}`],
              })}
            />
          )}
        </div>
      </div>
      <footer className={s.notes}>{t.footer}</footer>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* HHRR module                                                        */
/* ------------------------------------------------------------------ */

function GenderPictos({ ctx, list, cutoff }: { ctx: Ctx; list: Emp[]; cutoff: Date }) {
  const act = activeAt(list, cutoff);
  const female = act.filter((e) => e.gender === 'Female').length;
  const male = act.filter((e) => e.gender === 'Male').length;
  const other = act.length - female - male;
  const total = act.length || 1;
  const rows = [
    { key: 'Female', count: female },
    { key: 'Male', count: male },
  ];
  if (other > 0) rows.push({ key: 'Not specified', count: other });
  return (
    <div className={s.genderPictos}>
      {rows.map((r) => {
        const p = Math.round((r.count / total) * 100);
        return (
          <div className={s.picto} key={r.key}>
            <div className={s.pictoFigure}>
              <div className={cx(s.pictoShape, s.pictoBg)} />
              <div className={s.pictoFill} style={{ height: `${p}%` }}>
                <div className={s.pictoShape} style={{ background: GENDER_COLORS[r.key] }} />
              </div>
              <div className={s.pictoPct}>{p}%</div>
            </div>
            <div className={s.pictoCount}>{ctx.fmt(r.count)}</div>
            <div className={s.pictoLabel}>{tr(GENDER_TR, r.key, ctx.lang)}</div>
          </div>
        );
      })}
    </div>
  );
}

function SectionHeading({ num, title, sub }: { num: string; title: string; sub: string }) {
  return (
    <div className={s.sectionHeading}>
      <h2>
        <span className={s.hl}>{num}</span> &nbsp;{title}
      </h2>
      <p>{sub}</p>
    </div>
  );
}

function YearFilter({ ctx, years, value, onChange }: { ctx: Ctx; years: number[]; value: 'total' | number; onChange: (v: 'total' | number) => void }) {
  return (
    <>
      <div className={s.filterLabel}>{ctx.t.hrYearLabel}</div>
      <div className={cx(s.condBar, s.condBarSpaced)}>
        {(['total', ...years] as Array<'total' | number>).map((y) => (
          <button key={String(y)} type="button" className={cx(s.condBtn, value === y && s.condBtnActive)} onClick={() => onChange(y)}>
            {y === 'total' ? ctx.t.hrTodos : y}
          </button>
        ))}
      </div>
    </>
  );
}

function HhrrView({ ctx, emps, incaps, months }: { ctx: Ctx; emps: Emp[]; incaps: Incap[]; months: Month[] }) {
  const { t, lang, fmt, monthLabel } = ctx;
  const [country, setCountry] = useState<'LATAM' | string>('LATAM');
  const [cond, setCond] = useState<TermFilter>('total');
  const [calYear, setCalYear] = useState<'total' | number>('total');
  const [incYear, setIncYear] = useState<'total' | number>('total');

  // Default month: last one with departures, so a barely-started month doesn't read 0%.
  const [idx, setIdx] = useState(() => {
    const all = monthlySeries(emps, months);
    for (let i = all.length - 1; i >= 0; i -= 1) if (all[i].bajas > 0) return i;
    return months.length - 1;
  });

  const list = useMemo(() => (country === 'LATAM' ? emps : emps.filter((e) => e.country === country)), [emps, country]);
  const series = useMemo(() => monthlySeries(list, months, cond), [list, months, cond]);
  const mo = series[idx];
  const prev = idx > 0 ? series[idx - 1] : null;
  const year = mo.y;
  const yearIdx = series.map((_, i) => i).filter((i) => series[i].y === year);
  const years = Array.from(new Set(months.map((m) => m.y)));
  const condLabel = tr(TERM_TR, cond, lang);

  const annual = useMemo(() => annualSeries(list, months, cond), [list, months, cond]);
  let running = 0;
  const cumulative = annual.map((a) => {
    running += a.bajas;
    return running;
  });

  const rDelta = prev ? mo.rate - prev.rate : 0;

  const byCountry = COUNTRIES.map((c) => {
    const st = monthlySeries(emps.filter((e) => e.country === c), [months[idx]], cond)[0];
    return { country: c, bajas: st.bajas, rate: st.rate };
  }).sort((a, b) => b.rate - a.rate);

  // Selection quality
  const calStats = noCalidad(list, calYear);
  const perYear = years.map((y) => noCalidad(list, y));
  const byDept: Record<string, { total: number; nc: number }> = {};
  calStats.detail.forEach((d) => {
    byDept[d.department] = byDept[d.department] ?? { total: 0, nc: 0 };
    byDept[d.department].total += 1;
    if (d.noCalidad) byDept[d.department].nc += 1;
  });
  const deptRows = Object.entries(byDept)
    .map(([dept, v]) => ({ dept, total: v.total, nc: v.nc, pct: v.total ? (v.nc / v.total) * 100 : 0 }))
    .filter((r) => r.nc > 0)
    .sort((a, b) => b.pct - a.pct || b.nc - a.nc)
    .slice(0, 10);
  const deptColors = extendedPalette(deptRows.length);

  // Medical leave
  const incCountry = country === 'LATAM' ? incaps : incaps.filter((r) => r.country === country);
  const incYears = Array.from(new Set(incaps.map((r) => r.year))).sort((a, b) => a - b);
  const incFiltered = incYear === 'total' ? incCountry : incCountry.filter((r) => r.year === incYear);
  const incDays = incFiltered.reduce((sum, r) => sum + r.days, 0);
  const incCasesPerYear = incYears.map((y) => incCountry.filter((r) => r.year === y).length);
  let incRun = 0;
  const incCum = incYears.map((y) => {
    incRun += incCountry.filter((r) => r.year === y).reduce((sum, r) => sum + r.days, 0);
    return incRun;
  });
  const incByCountry = COUNTRIES.map((c) => {
    const rows = (incYear === 'total' ? incaps : incaps.filter((r) => r.year === incYear)).filter((r) => r.country === c);
    return { country: c, cases: rows.length, days: rows.reduce((sum, r) => sum + r.days, 0) };
  }).sort((a, b) => b.cases - a.cases);

  const yearOrAll = (v: 'total' | number) => (v === 'total' ? t.hrTodos : String(v));

  return (
    <>
      <div className={s.topbar}>
        <div className={s.titleBlock}>
          <div className={s.eyebrow}>
            <span className={s.dot2} />
            {t.hrEyebrow}
          </div>
          <h1>{t.hrMainTitle}</h1>
          <p>{t.hrMainSubtitle}</p>
          <span className={s.updated}>
            <span className={s.dot} /> {t.updatedPrefix} {monthLabel(months[months.length - 1])}
          </span>
        </div>
      </div>

      <div className={s.filterLabel}>{t.hrCountryLabel}</div>
      <div className={s.countryBar}>
        {['LATAM', 'Argentina', 'Brazil', 'Colombia', 'Mexico', 'Peru'].map((c) => (
          <button key={c} type="button" className={cx(s.countryBtn, country === c && s.countryBtnActive)} onClick={() => setCountry(c)}>
            {c === 'LATAM' ? t.hrLatam : tr(COUNTRY_TR, c, lang)}
          </button>
        ))}
      </div>

      <div className={s.genderWrap}>
        <div className={s.filterLabel}>{t.hrGenderLabel}</div>
        <GenderPictos ctx={ctx} list={list} cutoff={months[months.length - 1].endDate} />
      </div>

      {/* 01 Turnover */}
      <div className={s.section}>
        <SectionHeading num="01" title={t.hrSec1Title} sub={t.hrSec1Sub} />
        <MonthPicker ctx={ctx} months={months} idx={idx} onSelect={setIdx} />
        <div className={s.filterLabel}>{t.hrCondLabel}</div>
        <div className={cx(s.condBar, s.condBarSpaced)}>
          {(['total', 'Voluntario', 'Involuntario', 'Mutuo acuerdo'] as TermFilter[]).map((c) => (
            <button key={c} type="button" className={cx(s.condBtn, cond === c && s.condBtnActive)} onClick={() => setCond(c)}>
              {tr(TERM_TR, c, lang)}
            </button>
          ))}
        </div>

        <div className={s.grid}>
          <div className={cx(s.card, s.span3, s.kpiBox)}>
            <div className={s.cardTitle}>{t.hrBox1Title}</div>
            <div className={s.cardSub}>{`${monthLabel(mo)} · ${condLabel}`}</div>
            <div className={s.kpiValue}>{pct1(mo.rate)}</div>
            <div className={s.kpiLabel}>{t.hrKpiRotacionLabel}</div>
            {prev ? (
              <Delta
                cls={Math.abs(rDelta) < 0.05 ? 'flat' : rDelta > 0 ? 'down' : 'up'}
                text={`${rDelta > 0 ? '▲' : rDelta < 0 ? '▼' : '—'} ${Math.abs(rDelta).toFixed(1)} ${t.ptsLabel}`}
              />
            ) : (
              <Delta cls="flat" text={t.hrNoPriorMonth} />
            )}
            <div className={s.kpiPrev}>{prev ? `${monthLabel(prev)}: ${pct1(prev.rate)}` : ''}</div>
          </div>

          <div className={cx(s.card, s.span9)}>
            <div className={s.cardTitle}>{t.hrBox2Title}</div>
            <div className={s.cardSub}>{`${year} · ${condLabel}`}</div>
            <DashGrouped
              height={240}
              labels={yearIdx.map((i) => MONTH_NAMES[lang][series[i].m])}
              series={[
                { name: t.hrAltas, color: C.blueTint2, values: yearIdx.map((i) => series[i].altas) },
                { name: t.hrBajas, color: C.dark, values: yearIdx.map((i) => series[i].bajas) },
              ]}
              format={fmt}
              showLabels={false}
              showYAxis
              tickSize={11}
              maxBarSize={34}
            />
          </div>

          <div className={cx(s.card, s.span6)}>
            <div className={s.cardTitle}>{t.hrBox3Title}</div>
            <div className={s.cardSub}>{`${year} · ${condLabel}`}</div>
            <DashBars
              height={240}
              data={yearIdx.map((i) => ({ label: MONTH_NAMES[lang][series[i].m], value: series[i].rate, color: i === idx ? C.dark : C.grayTint2 }))}
              format={pct1}
              labelSize={14}
              tickSize={11}
              maxBarSize={50}
              onSelect={(i) => setIdx(yearIdx[i])}
              tip={(i) => ({ title: monthLabel(series[yearIdx[i]]), lines: [`${t.hrTipRotacion}: ${pct1(series[yearIdx[i]].rate)}`, `${t.hrTipBajas}: ${fmt(series[yearIdx[i]].bajas)}`] })}
            />
          </div>

          <div className={cx(s.card, s.span6)}>
            <div className={s.cardTitle}>{t.hrBox4Title}</div>
            <div className={s.cardSub}>{t.hrBox4Sub}</div>
            <DashBars
              height={240}
              data={annual.map((a) => ({ label: String(a.y), value: a.rate, color: C.blue }))}
              format={pct1}
              labelSize={14}
              tickSize={11}
              maxBarSize={60}
              tip={(i) => ({ title: String(annual[i].y), lines: [`${t.hrTipRotacion}: ${pct1(annual[i].rate)}`, `${t.hrTipBajas}: ${fmt(annual[i].bajas)}`] })}
            />
          </div>

          <div className={cx(s.card, s.span6)}>
            <div className={s.cardTitle}>{t.hrBox4bTitle}</div>
            <div className={s.cardSub}>{t.hrBox4bSub}</div>
            <DashLine height={240} labels={annual.map((a) => String(a.y))} values={cumulative} format={fmt} name={t.hrAcumulado} />
          </div>

          {country === 'LATAM' ? (
            <div className={cx(s.card, s.span12)}>
              <div className={s.cardTitle}>{t.hrBox5Title}</div>
              <div className={s.cardSub}>{`${monthLabel(mo)} · ${condLabel}`}</div>
              <DashBars
                height={240}
                data={byCountry.map((r, i) => ({ label: tr(COUNTRY_TR, r.country, lang), value: r.rate, color: COUNTRY_PALETTE[i] }))}
                format={pct1}
                labelSize={15}
                tickSize={12.5}
                tickColor={C.dark}
                tickWeight={500}
                tip={(i) => ({ title: tr(COUNTRY_TR, byCountry[i].country, lang), lines: [`${t.hrTipRotacion}: ${pct1(byCountry[i].rate)}`, `${t.hrTipBajas}: ${fmt(byCountry[i].bajas)}`] })}
              />
            </div>
          ) : null}
        </div>
      </div>

      {/* 02 Selection quality */}
      <div className={s.section}>
        <SectionHeading num="02" title={t.hrSec2Title} sub={t.hrSec2Crit} />
        <YearFilter ctx={ctx} years={years} value={calYear} onChange={setCalYear} />
        <div className={s.grid}>
          <div className={cx(s.card, s.span3, s.kpiBox)}>
            <div className={s.cardTitle}>{t.hrBox6Title}</div>
            <div className={s.cardSub}>{yearOrAll(calYear)}</div>
            <div className={cx(s.kpiValue, s.kpiValueSmall)}>{calStats.total ? pct1(calStats.pct) : '—'}</div>
            <div className={s.kpiLabel}>{t.hrKpiNoCalidadLabel}</div>
            <div className={s.kpiPrev}>{`${t.hrTipNoCalidad}: ${fmt(calStats.noCalidad)} / ${t.hrTipTotalBajas.toLowerCase()}: ${fmt(calStats.total)}`}</div>
          </div>

          <div className={cx(s.card, s.span9)}>
            <div className={s.cardTitle}>{t.hrBox7Title}</div>
            <div className={s.cardSub}>{t.hrBox7Sub}</div>
            <DashBars
              height={240}
              data={perYear.map((p, i) => ({ label: String(years[i]), value: p.pct, color: C.blue }))}
              format={pct1}
              labelSize={14}
              tickSize={11}
              maxBarSize={60}
              tip={(i) => ({ title: String(years[i]), lines: [`${t.hrTipPct}: ${pct1(perYear[i].pct)}`, `${t.hrTipNoCalidad}: ${fmt(perYear[i].noCalidad)}`, `${t.hrTipTotalBajas}: ${fmt(perYear[i].total)}`] })}
            />
          </div>

          <div className={cx(s.card, s.span12)}>
            <div className={s.cardTitle}>{t.hrBox8Title}</div>
            <div className={s.cardSub}>{yearOrAll(calYear)}</div>
            {deptRows.length === 0 ? (
              <EmptyState message={t.noData} />
            ) : (
              <DashBars
                horizontal
                height={Math.max(220, deptRows.length * 34)}
                data={deptRows.map((r, i) => ({ label: r.dept, value: r.pct, color: deptColors[i] }))}
                format={pct1}
                labelSize={12}
                tickSize={12}
                tickColor={C.dark}
                maxBarSize={36}
                tip={(i) => ({ title: deptRows[i].dept, lines: [`${t.hrTipPct}: ${pct1(deptRows[i].pct)}`, `${t.hrTipNoCalidad}: ${fmt(deptRows[i].nc)}`, `${t.hrTipTotalBajas}: ${fmt(deptRows[i].total)}`] })}
              />
            )}
          </div>
        </div>
      </div>

      {/* 03 Selection & recruitment */}
      <div className={s.section}>
        <SectionHeading num="03" title={t.hrSec3Title} sub={t.hrSec3Sub} />
        <div className={s.grid}>
          <div className={cx(s.card, s.span12, s.placeholderCard)}>
            <div className={s.phIcon}>&#128203;</div>
            <div className={s.phTitle}>{t.hrPlaceholderTitle}</div>
            <p>{t.hrPlaceholderText}</p>
          </div>
        </div>
      </div>

      {/* 04 Medical leave */}
      <div className={s.section}>
        <SectionHeading num="04" title={t.hrSec4Title} sub={t.hrSec4Sub} />
        <YearFilter ctx={ctx} years={incYears} value={incYear} onChange={setIncYear} />
        <div className={s.grid}>
          <div className={cx(s.card, s.span3, s.kpiBox)}>
            <div className={s.cardTitle}>{t.hrBox13Title}</div>
            <div className={s.cardSub}>{yearOrAll(incYear)}</div>
            <div className={cx(s.kpiValue, s.kpiValueSmall)}>{fmt(incFiltered.length)}</div>
            <div className={s.kpiLabel}>{t.hrKpiIncapCountLabel}</div>
          </div>
          <div className={cx(s.card, s.span3, s.kpiBox)}>
            <div className={s.cardTitle}>{t.hrBox14Title}</div>
            <div className={s.cardSub}>{yearOrAll(incYear)}</div>
            <div className={cx(s.kpiValue, s.kpiValueSmall)}>{fmt(Math.round(incDays))}</div>
            <div className={s.kpiLabel}>{t.hrKpiIncapDiasLabel}</div>
          </div>
          <div className={cx(s.card, s.span6)}>
            <div className={s.cardTitle}>{t.hrBox15Title}</div>
            <div className={s.cardSub}>{t.hrBox15Sub}</div>
            <DashCombo height={240} labels={incYears.map(String)} bars={incCasesPerYear} line={incCum} barName={t.hrIncapCasos} lineName={t.hrIncapDiasAcum} format={fmt} />
          </div>
          {country === 'LATAM' ? (
            <div className={cx(s.card, s.span12)}>
              <div className={s.cardTitle}>{t.hrBox16Title}</div>
              <div className={s.cardSub}>{yearOrAll(incYear)}</div>
              <DashBars
                height={240}
                data={incByCountry.map((r, i) => ({ label: tr(COUNTRY_TR, r.country, lang), value: r.cases, color: COUNTRY_PALETTE[i] }))}
                format={fmt}
                labelSize={15}
                tickSize={12.5}
                tickColor={C.dark}
                tickWeight={500}
                tip={(i) => ({ title: tr(COUNTRY_TR, incByCountry[i].country, lang), lines: [`${t.hrIncapCasos}: ${fmt(incByCountry[i].cases)}`, `${t.hrIncapDiasTotal}: ${fmt(Math.round(incByCountry[i].days))}`] })}
              />
            </div>
          ) : null}
        </div>
      </div>

      <LeaveSection ctx={ctx} country={country} />
      <DailySection ctx={ctx} country={country} />

      <footer className={s.notes}>{t.hrFooter}</footer>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 05 Vacations & absences, 06 Daily history (PeopleForce)            */
/* ------------------------------------------------------------------ */

function LeaveSection({ ctx, country }: { ctx: Ctx; country: string }) {
  const { t, lang, fmt } = ctx;
  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState(currentYear);
  const { data, isLoading, isError, error, refetch } = useHrLeave(year, country);
  const years = (data?.years ?? [currentYear]).filter((y) => y >= currentYear - 3);
  const dayFmt = new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: 1 });
  const fmtDays = (v: number) => dayFmt.format(v);
  const shortDate = new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fmtDate = (v: string | null) => (v ? shortDate.format(new Date(`${v}T00:00:00Z`)) : '—');
  const ymLabel = (key: string) => {
    const [y, m] = key.split('-').map(Number);
    return y && m ? `${MONTH_NAMES[lang][m - 1]} ${y}` : key;
  };

  const barPanel = (title: string, rows: Array<{ key: string; count: number }>, format: (v: number) => string, colorFor: (k: string, i: number) => string, labelFor: (k: string) => string, span: string) => (
    <div className={cx(s.card, span)}>
      <div className={s.cardTitle}>{title}</div>
      <div className={s.cardSub}>{year}</div>
      {rows.length === 0 ? (
        <EmptyState message={t.noDataYear} />
      ) : (
        <DashBars
          height={280}
          data={rows.map((r, i) => ({ label: labelFor(r.key), value: r.count, color: colorFor(r.key, i) }))}
          format={format}
          labelSize={13}
          tickSize={rows.length > 6 ? 10 : 12}
          slanted={rows.length > 6}
          maxBarSize={40}
          tip={(i) => ({ title: labelFor(rows[i].key), lines: [format(rows[i].count)] })}
        />
      )}
    </div>
  );
  const palette = extendedPalette(20);
  const stateColors: Record<string, string> = { approved: C.blue, pending: C.gray, rejected: C.dark, withdrawn: C.lightgray };

  return (
    <div className={s.section}>
      <div className={s.sectionHeader}>
        <SectionHeading num="05" title={t.leaveTitle} sub="" />
        <div className={s.condBar}>
          {years.map((y) => (
            <button key={y} type="button" className={cx(s.condBtn, year === y && s.condBtnActive)} onClick={() => setYear(y)}>
              {y}
            </button>
          ))}
        </div>
      </div>
      {isLoading && !data ? <LoadingState label={t.loading} /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : t.loadError} onRetry={() => refetch()} /> : null}
      {!isError && data ? (
        <div className={s.grid}>
          {[
            { v: fmtDays(data.summary.vacationDays), l: t.leaveVacationDays(data.year) },
            { v: fmt(data.summary.employeesWithVacation), l: t.leaveEmployeesWithVacation },
            { v: fmt(data.summary.onLeaveToday), l: t.leaveOnLeaveToday },
            { v: fmt(data.summary.pendingRequests), l: t.leavePending },
          ].map((k) => (
            <div key={k.l} className={cx(s.card, s.span3, s.kpiBox)}>
              <div className={cx(s.kpiValue, s.kpiValueSmall)}>{k.v}</div>
              <div className={s.kpiLabel}>{k.l}</div>
            </div>
          ))}

          <div className={cx(s.card, s.span12)}>
            <div className={s.cardTitle}>{t.leaveByMonth}</div>
            <div className={s.cardSub}>{year}</div>
            {data.vacationByMonth.length === 0 ? (
              <EmptyState message={t.noDataYear} />
            ) : (
              <DashBars
                height={240}
                data={data.vacationByMonth.map((r) => ({ label: ymLabel(r.key), value: r.count, color: C.blue }))}
                format={fmtDays}
                labelSize={13}
                tickSize={11}
                maxBarSize={50}
                tip={(i) => ({ title: ymLabel(data.vacationByMonth[i].key), lines: [`${fmtDays(data.vacationByMonth[i].count)} ${t.days}`] })}
              />
            )}
          </div>
          {barPanel(t.leaveByDepartment, data.vacationByDepartment, fmtDays, (_k, i) => palette[i], (k) => k, s.span12)}
          {barPanel(t.leaveByType, data.requestsByType, fmt, (_k, i) => palette[i], (k) => k, s.span6)}
          {barPanel(t.leaveByState, data.requestsByState, fmt, (k) => stateColors[k] ?? C.blue, (k) => tr(LEAVE_STATE_TR, k, lang), s.span6)}

          <div className={cx(s.card, s.span12)}>
            <div className={s.cardTitle}>{t.leaveUpcoming}</div>
            {data.upcoming.length === 0 ? (
              <EmptyState message={t.leaveNoneUpcoming} />
            ) : (
              <div className={s.tableScroll}>
                <table className={s.table}>
                  <thead>
                    <tr>
                      <th>{t.colEmployee}</th>
                      <th>{t.colDepartment}</th>
                      <th>{t.colType}</th>
                      <th>{t.colFrom}</th>
                      <th>{t.colTo}</th>
                      <th>{t.colDuration}</th>
                      <th>{t.colState}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.upcoming.map((row, i) => (
                      <tr key={`${row.employee}-${row.starts_on}-${i}`}>
                        <td>{row.employee ?? '—'}</td>
                        <td>{row.department ?? '—'}</td>
                        <td>{row.leave_type ?? '—'}</td>
                        <td>{fmtDate(row.starts_on)}</td>
                        <td>{fmtDate(row.ends_on)}</td>
                        <td>{row.amount === null ? '—' : `${fmtDays(row.amount)} ${row.unit === 'hours' ? 'h' : row.amount === 1 ? t.day : t.days}`}</td>
                        <td>{row.state ? tr(LEAVE_STATE_TR, row.state, lang) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

const DAILY_RANGES = [30, 90, 365];

function DailySection({ ctx, country }: { ctx: Ctx; country: string }) {
  const { t, lang, fmt } = ctx;
  const [days, setDays] = useState(90);
  const { data, isLoading, isError, error, refetch } = useHrDaily(days, country);
  const shortDate = new Intl.DateTimeFormat(LOCALES[lang], { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const fmtDate = (v: string) => shortDate.format(new Date(`${v}T00:00:00Z`));
  const activeRows = useMemo(() => (data ?? []).map((r) => ({ key: r.date, count: r.active })), [data]);
  const leaveRows = useMemo(() => (data ?? []).map((r) => ({ key: r.date, count: r.onLeave })), [data]);

  return (
    <div className={s.section}>
      <div className={s.sectionHeader}>
        <SectionHeading num="06" title={t.dailyTitle} sub="" />
        <div className={s.condBar}>
          {DAILY_RANGES.map((d, i) => (
            <button key={d} type="button" className={cx(s.condBtn, days === d && s.condBtnActive)} onClick={() => setDays(d)}>
              {t.ranges[i]}
            </button>
          ))}
        </div>
      </div>
      {isLoading && !data ? <LoadingState label={t.loading} /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : t.loadError} onRetry={() => refetch()} /> : null}
      {!isError && data ? (
        <div className={s.grid}>
          <div className={cx(s.card, s.span12)}>
            {data.length === 0 ? (
              <EmptyState message={t.dailyEmpty} />
            ) : (
              <>
                <p className={s.panelNote}>{t.dailyActive}</p>
                <HrTrendChart rows={activeRows} metricLabel={t.colActive} formatLabel={fmtDate} formatValue={fmt} />
                <p className={s.panelNote}>{t.dailyOnLeave}</p>
                <HrTrendChart rows={leaveRows} metricLabel={t.colOnLeave} formatLabel={fmtDate} formatValue={fmt} />
                <details className={s.details}>
                  <summary>{t.showTable}</summary>
                  <div className={s.tableScroll}>
                    <table className={s.table}>
                      <thead>
                        <tr>
                          <th>{t.colDate}</th>
                          <th>{t.colActive}</th>
                          <th>{t.colOnLeave}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {[...data].reverse().map((r) => (
                          <tr key={r.date}>
                            <td>{fmtDate(r.date)}</td>
                            <td>{fmt(r.active)}</td>
                            <td>{fmt(r.onLeave)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

export function HrReportPage() {
  const [lang, setLang] = useState<HrLang>(readLang);
  // Headcount/HHRR need the 'hr' grant (or admin). Asistencia is also open to managers, scoped to
  // their own team server side - a manager without 'hr' only gets that module.
  const access = useEntities();
  const canHr = Boolean(access.data?.canAccessHr);
  const canAsistencia = Boolean(access.data?.canAccessAsistencia);
  const [chosen, setModule] = useState<'headcount' | 'hhrr' | 'asistencia' | 'vacaciones' | null>(null);
  const module = chosen ?? (canHr || !canAsistencia ? 'headcount' : 'asistencia');
  // Asistencia and Vacaciones load their own data (scoped to the viewer's team), not the HR dataset.
  const peopleModule = module === 'asistencia' || module === 'vacaciones';
  const { data, isLoading, isError, error, refetch } = useHrEmployees(canHr);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* storage unavailable */
    }
  }, [lang]);

  const ctx: Ctx = useMemo(() => {
    const nf = new Intl.NumberFormat(LOCALES[lang]);
    return {
      t: HR_DICT[lang],
      lang,
      fmt: (v: number) => nf.format(v),
      monthLabel: (mo: Month) => `${MONTH_NAMES[lang][mo.m]} ${mo.y}`,
    };
  }, [lang]);

  const emps = useMemo(() => (data ? normalizeEmployees(data.employees) : []), [data]);
  const incaps = useMemo(() => (data ? normalizeIncapacities(data.incapacities) : []), [data]);
  const months = useMemo(() => buildMonths(), []);
  const { t } = ctx;

  return (
    <AppShell breadcrumbs={[{ label: 'Reportes', to: '/' }, { label: 'HR Report' }]}>
      <div className={s.root}>
        <div className={s.topbar}>
          <div className={s.titleBlock}>
            <div className={s.langToggle}>
              {HR_LANGS.map((l) => (
                <button key={l} type="button" className={cx(s.langBtn, lang === l && s.langBtnActive)} onClick={() => setLang(l)}>
                  {l.toUpperCase()}
                </button>
              ))}
            </div>
            {module === 'headcount' ? (
              <>
                <h1>{t.mainTitle}</h1>
                <p>{t.mainSubtitle}</p>
                <span className={s.updated}>
                  <span className={s.dot} /> {t.updatedPrefix} {ctx.monthLabel(months[months.length - 1])}
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className={s.moduleSwitcher}>
          {canHr ? (
            <>
              <button type="button" className={cx(s.moduleBtn, module === 'headcount' && s.moduleBtnActive)} onClick={() => setModule('headcount')}>
                {t.modHeadcount}
              </button>
              <button type="button" className={cx(s.moduleBtn, module === 'hhrr' && s.moduleBtnActive)} onClick={() => setModule('hhrr')}>
                {t.modHhrr}
              </button>
            </>
          ) : null}
          {canAsistencia ? (
            <button type="button" className={cx(s.moduleBtn, module === 'asistencia' && s.moduleBtnActive)} onClick={() => setModule('asistencia')}>
              {t.modAsistencia}
            </button>
          ) : null}
          {canAsistencia ? (
            <button type="button" className={cx(s.moduleBtn, module === 'vacaciones' && s.moduleBtnActive)} onClick={() => setModule('vacaciones')}>
              {t.modVacaciones}
            </button>
          ) : null}
        </div>

        {access.isLoading ? <LoadingState label={t.loading} /> : null}
        {module === 'asistencia' && canAsistencia ? <AsistenciaView lang={lang} /> : null}
        {module === 'vacaciones' && canAsistencia ? <VacacionesView lang={lang} /> : null}
        {!peopleModule && canHr && isLoading && !data ? <LoadingState label={t.loading} /> : null}
        {!peopleModule && isError ? <ErrorState message={error instanceof Error ? error.message : t.loadError} onRetry={() => refetch()} /> : null}
        {!peopleModule && data && emps.length === 0 ? <EmptyState message={t.noData} /> : null}
        {!peopleModule && data && emps.length > 0 ? (
          module === 'headcount' ? (
            <HeadcountView ctx={ctx} emps={emps} months={months} />
          ) : (
            <HhrrView ctx={ctx} emps={emps} incaps={incaps} months={months} />
          )
        ) : null}
      </div>
    </AppShell>
  );
}
