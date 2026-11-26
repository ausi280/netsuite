import { useEffect, useState } from 'react';
import { addDays, checkLeadDuplicates, todayLocal, type CrmMeta, type DuplicateMatch, type LeadDetail, type LeadInput, type LeadPhone, type TaskInput } from '../../api/crmApi';
import { useApiToken } from '../../auth/useApiToken';
import type { CatalogPick } from '../workplan/CatalogInput';

// Lead form state and helpers shared by the alta modal and the 360 edit mode (components in LeadForm.tsx).

/** The lead data both the alta form and the 360 edit mode capture. */
export interface LeadFormState {
  t1: { nombre: string; correo: string; ciudad: string };
  t2On: boolean;
  t2: { nombre: string; correo: string; ciudad: string };
  phones: LeadPhone[];
  fpp: string;
  servicio: string;
  medico: CatalogPick;
  asistente: string;
  referido: string;
  notas: string;
}

export function emptyLeadForm(servicio = ''): LeadFormState {
  return {
    t1: { nombre: '', correo: '', ciudad: '' },
    t2On: false,
    t2: { nombre: '', correo: '', ciudad: '' },
    phones: [{ titular: 't1', tipo: 'Celular', telefono: '', principal: true }],
    fpp: '',
    servicio,
    medico: { netsuite_id: null, nombre: '' },
    asistente: '',
    referido: '',
    notas: '',
  };
}

export function leadFormFrom(l: LeadDetail): LeadFormState {
  return {
    t1: { nombre: l.t1_nombre, correo: l.t1_correo ?? '', ciudad: l.t1_ciudad ?? '' },
    t2On: Boolean(l.t2_nombre),
    t2: { nombre: l.t2_nombre ?? '', correo: l.t2_correo ?? '', ciudad: l.t2_ciudad ?? '' },
    phones: l.phones.length ? l.phones.map((p) => ({ titular: p.titular, tipo: p.tipo, telefono: p.telefono, principal: p.principal })) : emptyLeadForm().phones,
    fpp: l.fpp ?? '',
    servicio: l.servicio,
    medico: { netsuite_id: l.medico_netsuite_id, nombre: l.medico_nombre ?? '' },
    asistente: l.asistente ?? '',
    referido: l.referido ?? '',
    notas: l.notas ?? '',
  };
}

const orNull = (s: string) => s.trim().replace(/\s+/g, ' ') || null;

export function leadInputFrom(f: LeadFormState): LeadInput {
  return {
    t1: { nombre: f.t1.nombre.trim().replace(/\s+/g, ' '), correo: orNull(f.t1.correo), ciudad: orNull(f.t1.ciudad) },
    t2: f.t2On ? { nombre: f.t2.nombre.trim().replace(/\s+/g, ' '), correo: orNull(f.t2.correo), ciudad: orNull(f.t2.ciudad) } : null,
    phones: f.phones.filter((p) => p.telefono && (p.titular === 't1' || f.t2On)),
    fpp: f.fpp || null,
    servicio: f.servicio,
    medico_netsuite_id: f.medico.netsuite_id,
    medico_nombre: orNull(f.medico.nombre),
    asistente: orNull(f.asistente),
    referido: orNull(f.referido),
    notas: orNull(f.notas),
  };
}

/** Client-side check of the obvious rules - the server re-validates everything. */
export function leadFormErrors(f: LeadFormState, meta: CrmMeta): string[] {
  const e: string[] = [];
  const t1Phones = f.phones.filter((p) => p.titular === 't1' && p.telefono);
  if (f.t1.nombre.trim().split(/\s+/).length < 2) e.push('Titular 1: nombre completo');
  if (!t1Phones.length) e.push('Titular 1: teléfono');
  if (!f.t1.ciudad.trim()) e.push('Titular 1: ciudad');
  if (!f.servicio) e.push('servicio');
  if (f.servicio && !meta.sin_embarazo.includes(f.servicio) && !f.fpp) e.push('FPP');
  const bad = f.phones.find((p) => p.telefono && p.telefono.length !== 10 && (p.titular === 't1' || f.t2On));
  if (bad) e.push(`teléfono ${bad.telefono} (10 dígitos)`);
  if (f.t2On) {
    if (f.t2.nombre.trim().split(/\s+/).length < 2) e.push('Titular 2: nombre completo');
    if (!f.phones.some((p) => p.titular === 't2' && p.telefono)) e.push('Titular 2: teléfono');
  }
  return e;
}

/** Live duplicate check against both CRMs while capturing (debounced). */
export function useDuplicates(f: LeadFormState, except?: number): { matches: DuplicateMatch[]; legacyOk: boolean; checking: boolean } {
  const { getAccessToken } = useApiToken();
  const phones = f.phones.filter((p) => p.telefono.length === 10 && (p.titular === 't1' || f.t2On)).map((p) => p.telefono);
  const names = [f.t1.nombre, f.t2On ? f.t2.nombre : ''].map((n) => n.trim()).filter((n) => n.split(/\s+/).length >= 2);
  const key = JSON.stringify([phones, names, except]);
  const [state, setState] = useState<{ key: string; matches: DuplicateMatch[]; legacyOk: boolean }>({ key: '', matches: [], legacyOk: true });
  const empty = phones.length === 0 && names.length === 0;

  useEffect(() => {
    if (empty) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      const [ph, nm] = JSON.parse(key) as [string[], string[]];
      try {
        const r = await checkLeadDuplicates(await getAccessToken(), ph, nm, except);
        if (!cancelled) setState({ key, matches: r.data, legacyOk: r.legacyOk });
      } catch {
        if (!cancelled) setState({ key, matches: [], legacyOk: true });
      }
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, empty, except, getAccessToken]);

  if (empty) return { matches: [], legacyOk: true, checking: false };
  // Until the answer for the current data arrives, keep showing the previous one as "checking".
  return { matches: state.matches, legacyOk: state.legacyOk, checking: state.key !== key };
}

/** A task proposal: tomorrow (or N days ahead) at the given hour, Llamada. */
export function defaultTask(daysAhead = 1, hora = '10:00'): TaskInput {
  return { tipo: 'Llamada', fecha: addDays(todayLocal(), daysAhead), hora, nota: '' };
}

/** What's missing in a task, or null. */
export function taskInputErrors(t: TaskInput): string | null {
  if (!t.fecha) return 'la fecha';
  if (!/^\d{2}:\d{2}$/.test(t.hora)) return 'la hora';
  return null;
}
