import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchVacaciones } from '../../api/reportsApi';
import { useApiToken } from '../../auth/useApiToken';
import { LoadingState } from '../common/LoadingState';
import { ErrorState } from '../common/ErrorState';
import { LOCALES, type HrLang } from '../../config/hrDashboardI18n';
import s from './AsistenciaView.module.css';

/**
 * Vacaciones (HR report module) - per collaborator: days taken in the year, PeopleForce balance,
 * next expiry (estimated, Mexico policies) and permisos by type. Same access as Asistencia: HR /
 * admin see the company (and can pick a team), a boss sees only their own people.
 */

const DICT = {
  es: {
    title: 'Vacaciones',
    sub: 'Días tomados, pendientes y próximos a vencer de tu equipo, desde PeopleForce.',
    year: 'Año',
    teamOf: 'Equipo de',
    wholeCompany: 'Toda la empresa',
    collaborator: 'Colaborador',
    all: 'Todos',
    area: 'Área',
    allAreas: 'Todas',
    csv: 'Descargar (CSV)',
    loading: 'Consultando PeopleForce...',
    loadError: 'No se pudieron cargar las vacaciones.',
    name: 'Nombre',
    taken: 'Días tomados',
    pending: 'Días pendientes',
    expiry: 'Próximo vencimiento',
    total: 'Total a disfrutar',
    permisos: 'Permisos tomados (por tipo)',
    none: '—',
    noRows: 'No hay colaboradores en esta vista.',
    days: (n: string) => `${n} días`,
    on: 'el',
    hint: 'Tomados y permisos = aprobados en PeopleForce con fecha en el año. Pendientes = saldo de vacaciones hoy en PeopleForce. Total = tomados + pendientes. Próximo vencimiento: estimado con la política México (18 meses): cada aniversario otorga los días de ley y vencen 18 meses después; se usan primero los más antiguos. Otros países no muestran vencimiento.',
    csvHead: ['Área', 'Nombre', 'Jefe', 'País', 'Ingreso', 'Política', 'Días tomados', 'Días pendientes', 'Días que vencen', 'Fecha de vencimiento', 'Total a disfrutar', 'Permisos tomados'],
  },
  en: {
    title: 'Vacations',
    sub: "Your team's days taken, pending and about to expire, from PeopleForce.",
    year: 'Year',
    teamOf: 'Team of',
    wholeCompany: 'Whole company',
    collaborator: 'Employee',
    all: 'All',
    area: 'Area',
    allAreas: 'All',
    csv: 'Download (CSV)',
    loading: 'Querying PeopleForce...',
    loadError: 'Could not load vacations.',
    name: 'Name',
    taken: 'Days taken',
    pending: 'Days pending',
    expiry: 'Next expiry',
    total: 'Total to enjoy',
    permisos: 'Leave taken (by type)',
    none: '—',
    noRows: 'No employees in this view.',
    days: (n: string) => `${n} days`,
    on: 'on',
    hint: 'Taken and leave = approved in PeopleForce, dated in the year. Pending = vacation balance in PeopleForce today. Total = taken + pending. Next expiry: estimated with the Mexico policy (18 months): each anniversary grants the statutory days, which expire 18 months later; the oldest are used first. Other countries show no expiry.',
    csvHead: ['Area', 'Name', 'Manager', 'Country', 'Hired', 'Policy', 'Days taken', 'Days pending', 'Days expiring', 'Expiry date', 'Total to enjoy', 'Leave taken'],
  },
  pt: {
    title: 'Férias',
    sub: 'Dias gozados, pendentes e a vencer da sua equipe, do PeopleForce.',
    year: 'Ano',
    teamOf: 'Equipe de',
    wholeCompany: 'Toda a empresa',
    collaborator: 'Colaborador',
    all: 'Todos',
    area: 'Área',
    allAreas: 'Todas',
    csv: 'Baixar (CSV)',
    loading: 'Consultando PeopleForce...',
    loadError: 'Não foi possível carregar as férias.',
    name: 'Nome',
    taken: 'Dias gozados',
    pending: 'Dias pendentes',
    expiry: 'Próximo vencimento',
    total: 'Total a gozar',
    permisos: 'Licenças (por tipo)',
    none: '—',
    noRows: 'Não há colaboradores nesta visão.',
    days: (n: string) => `${n} dias`,
    on: 'em',
    hint: 'Gozados e licenças = aprovados no PeopleForce com data no ano. Pendentes = saldo de férias hoje no PeopleForce. Total = gozados + pendentes. Próximo vencimento: estimado com a política do México (18 meses): cada aniversário concede os dias de lei, que vencem 18 meses depois; os mais antigos são usados primeiro. Outros países não mostram vencimento.',
    csvHead: ['Área', 'Nome', 'Gestor', 'País', 'Admissão', 'Política', 'Dias gozados', 'Dias pendentes', 'Dias a vencer', 'Data de vencimento', 'Total a gozar', 'Licenças'],
  },
} as const;

const mexicoYear = () => Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City', year: 'numeric' }).format(new Date()));

export function VacacionesView({ lang }: { lang: HrLang }) {
  const t = DICT[lang];
  const nf = new Intl.NumberFormat(LOCALES[lang], { maximumFractionDigits: 1 });
  const fmtDate = (x: string) => new Intl.DateTimeFormat(LOCALES[lang], { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${x}T00:00:00Z`));
  const thisYear = mexicoYear();
  const [year, setYear] = useState(thisYear);
  const [managerId, setManagerId] = useState<number | null>(null);
  const [empId, setEmpId] = useState<number | null>(null);
  const [area, setArea] = useState('');
  const { getAccessToken } = useApiToken();
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: ['vacaciones', year, managerId],
    queryFn: async () => fetchVacaciones(await getAccessToken(), year, managerId),
    staleTime: 5 * 60 * 1000,
    placeholderData: keepPreviousData,
  });

  const areas = useMemo(() => [...new Set((data?.rows ?? []).map((r) => r.area))].sort(), [data]);
  const rows = (data?.rows ?? []).filter((r) => (!empId || r.id === empId) && (!area || r.area === area));
  const permisosText = (p: Array<{ tipo: string; cantidad: number; unidad: string }>) => p.map((x) => `${x.tipo}: ${nf.format(x.cantidad)} ${x.unidad}`).join(' · ');

  const downloadCSV = () => {
    const out: Array<Array<string | number>> = [[...t.csvHead]];
    rows.forEach((r) =>
      out.push([
        r.area,
        r.name,
        r.manager ?? '',
        r.location ?? '',
        r.hired_on ?? '',
        r.policy ?? '',
        r.tomados,
        r.pendientes ?? '',
        r.vencimiento?.dias ?? '',
        r.vencimiento?.fecha ?? '',
        r.total ?? '',
        permisosText(r.permisos),
      ]),
    );
    const csv = `﻿${out.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n')}`;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `vacaciones_${(data?.scope.label ?? 'equipo').replace(/\s+/g, '_')}_${year}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <div className={s.root}>
      <h1 className={s.title}>{t.title}</h1>
      <p className={s.sub}>{t.sub}</p>

      <div className={s.filters}>
        <label className={s.f}>
          {t.year}
          <select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].filter((y) => y >= 2024).map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
        {data && data.managers.length > 0 ? (
          <label className={s.f}>
            {t.teamOf}
            <select
              value={managerId ?? ''}
              onChange={(e) => {
                setManagerId(e.target.value ? Number(e.target.value) : null);
                setEmpId(null);
                setArea('');
              }}
            >
              <option value="">{t.wholeCompany}</option>
              {data.managers.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {areas.length > 1 ? (
          <label className={s.f}>
            {t.area}
            <select value={area} onChange={(e) => setArea(e.target.value)}>
              <option value="">{t.allAreas}</option>
              {areas.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {data && data.rows.length > 1 ? (
          <label className={s.f}>
            {t.collaborator}
            <select value={empId ?? ''} onChange={(e) => setEmpId(e.target.value ? Number(e.target.value) : null)}>
              <option value="">{t.all}</option>
              {[...data.rows]
                .sort((a, b) => a.name.localeCompare(b.name))
                .map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
            </select>
          </label>
        ) : null}
        <button type="button" className={s.btn} onClick={downloadCSV} disabled={!rows.length}>
          {t.csv}
        </button>
        {isFetching && data ? <span className={s.hint}>…</span> : null}
      </div>
      <p className={s.hint}>{t.hint}</p>

      {isLoading && !data ? <LoadingState label={t.loading} /> : null}
      {isError ? <ErrorState message={error instanceof Error ? error.message : t.loadError} onRetry={() => refetch()} /> : null}

      {data ? (
        <section className={`${s.card} ${s.full}`}>
          <div className={s.scroll}>
            <table className={s.t}>
              <thead>
                <tr>
                  <th>{t.area}</th>
                  <th>{t.name}</th>
                  <th className={s.num}>{t.taken}</th>
                  <th className={s.num}>{t.pending}</th>
                  <th>{t.expiry}</th>
                  <th className={s.num}>{t.total}</th>
                  <th>{t.permisos}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.area}</td>
                    <td>
                      {r.name}
                      {r.manager ? <div style={{ color: 'var(--muted)', fontSize: 12 }}>{r.manager}</div> : null}
                    </td>
                    <td className={s.num}>{nf.format(r.tomados)}</td>
                    <td className={s.num}>{r.pendientes === null ? t.none : nf.format(r.pendientes)}</td>
                    <td>{r.vencimiento ? `${t.days(nf.format(r.vencimiento.dias))} ${t.on} ${fmtDate(r.vencimiento.fecha)}` : t.none}</td>
                    <td className={s.num}>{r.total === null ? t.none : nf.format(r.total)}</td>
                    <td style={{ fontSize: 12.5 }}>{r.permisos.length ? permisosText(r.permisos) : t.none}</td>
                  </tr>
                ))}
                {!rows.length ? (
                  <tr>
                    <td colSpan={7} className={s.empty}>
                      {t.noRows}
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
