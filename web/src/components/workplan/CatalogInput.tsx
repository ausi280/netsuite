import { useEffect, useRef, useState } from 'react';
import type { WorkPlanCatalogOption } from '../../api/types';
import { searchWorkPlanCatalog } from '../../api/reportsApi';
import { useApiToken } from '../../auth/useApiToken';
import styles from '../../pages/WorkPlanPage.module.css';

export interface CatalogPick {
  netsuite_id: string | null;
  nombre: string;
}

/**
 * Text box with NetSuite suggestions (médicos / hospitales, scoped to the vendedor's subsidiarias).
 * Picking one keeps its NetSuite id; typing freely is allowed too - a vendedor may visit someone
 * who isn't in NetSuite yet - and then only the name is saved.
 */
export function CatalogInput({
  catalog,
  value,
  onChange,
  vendedor,
  placeholder,
  extraOptions,
  search,
}: {
  catalog: 'medicos' | 'hospitales';
  value: CatalogPick;
  onChange: (value: CatalogPick) => void;
  vendedor?: string;
  placeholder: string;
  /** Names already used in this plan, offered first so a repeat visit is one click. */
  extraOptions: CatalogPick[];
  /** Replaces the Plan de trabajo catalog search (e.g. the CRM's médico search). */
  search?: (token: string | null, q: string) => Promise<WorkPlanCatalogOption[]>;
}) {
  const { getAccessToken } = useApiToken();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<WorkPlanCatalogOption[]>([]);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const query = value.nombre.trim();

  useEffect(() => {
    if (!open || value.netsuite_id || query.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const token = await getAccessToken();
        const data = search ? await search(token, query) : await searchWorkPlanCatalog(token, catalog, query, vendedor);
        if (!cancelled) setResults(data);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, value.netsuite_id, catalog, vendedor, getAccessToken, search]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const lower = query.toLowerCase();
  const used = value.netsuite_id
    ? []
    : extraOptions.filter((o) => o.nombre.toLowerCase().includes(lower) && o.nombre.toLowerCase() !== lower).slice(0, 5);
  const usedNames = new Set(used.map((o) => o.nombre.toLowerCase()));
  const netsuite = query.length >= 2 && !value.netsuite_id ? results.filter((r) => !usedNames.has(r.nombre.toLowerCase())) : [];
  const options: Array<CatalogPick & { source: string }> = [
    ...used.map((o) => ({ ...o, source: 'Ya en tu plan' })),
    ...netsuite.map((o) => ({ ...o, source: 'NetSuite' })),
  ];

  function pick(option: CatalogPick) {
    onChange({ netsuite_id: option.netsuite_id, nombre: option.nombre });
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className={styles.combo} ref={boxRef}>
      <input
        className={styles.input}
        value={value.nombre}
        placeholder={placeholder}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onChange({ netsuite_id: null, nombre: event.target.value });
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(event) => {
          if (!open || options.length === 0) return;
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setActive((i) => Math.min(i + 1, options.length - 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
          } else if (event.key === 'Enter' && active >= 0) {
            event.preventDefault();
            pick(options[active]);
          } else if (event.key === 'Escape') {
            setOpen(false);
          }
        }}
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-autocomplete="list"
      />
      {value.netsuite_id ? <span className={styles.comboTag}>✓ De NetSuite</span> : null}
      {open && options.length > 0 ? (
        <ul className={styles.suggestions} role="listbox">
          {options.map((option, index) => (
            <li key={`${option.source}-${option.netsuite_id ?? option.nombre}`}>
              <button
                type="button"
                className={`${styles.suggestion} ${index === active ? styles.suggestionActive : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(option)}
              >
                {option.nombre}
                <span className={styles.suggestionMeta}> · {option.source}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

