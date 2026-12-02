import { useEffect, useRef, useState } from 'react';
import { useApiToken } from '../../auth/useApiToken';
import { searchLogisticaContracts } from '../../api/reportsApi';
import type { LogisticaContractOption } from '../../api/types';
import styles from '../../pages/LogisticaTicketPage.module.css';

/**
 * Id Cliente box for "Recolección" / "Envío de KIT Cliente": typing shows matching NetSuite contracts (folio, contract name,
 * titular or padre); picking one hands the contract to onPick so the form can fill its contact
 * fields. Typing freely is still allowed - the folio is then sent exactly as written.
 */
export function ContractSearchInput({
  id,
  value,
  picked,
  onType,
  onPick,
}: {
  id: string;
  value: string;
  /** The contract the current value came from, or null when typed by hand. */
  picked: LogisticaContractOption | null;
  onType: (value: string) => void;
  onPick: (contract: LogisticaContractOption) => void;
}) {
  const { getAccessToken } = useApiToken();
  const [open, setOpen] = useState(false);
  const [results, setResults] = useState<LogisticaContractOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const query = value.trim();
  const searching = open && !picked && query.length >= 3;

  useEffect(() => {
    if (!searching) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const data = await searchLogisticaContracts(await getAccessToken(), query);
        if (!cancelled) setResults(data);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searching, query, getAccessToken]);

  useEffect(() => {
    function onDocClick(event: MouseEvent) {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const options = searching ? results : [];

  function pick(contract: LogisticaContractOption) {
    onPick(contract);
    setOpen(false);
    setActive(-1);
  }

  return (
    <div className={styles.combo} ref={boxRef}>
      <input
        id={id}
        className={styles.input}
        type="text"
        value={value}
        placeholder="Busca por folio, contrato o nombre del titular - o escribe el folio"
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          onType(event.target.value);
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
      {picked ? (
        <span className={styles.comboTag}>
          ✓ Contrato {picked.name}
          {picked.estatus ? ` · ${picked.estatus}` : ''}
        </span>
      ) : searching && loading ? (
        <span className={styles.hint}>Buscando contratos...</span>
      ) : searching && !loading && results.length === 0 ? (
        <span className={styles.hint}>Sin coincidencias - se enviará el folio tal como lo escribiste.</span>
      ) : null}
      {open && options.length > 0 ? (
        <ul className={styles.suggestions} role="listbox">
          {options.map((contract, index) => (
            <li key={contract.netsuite_id}>
              <button
                type="button"
                className={`${styles.suggestion} ${index === active ? styles.suggestionActive : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => pick(contract)}
              >
                {contract.folio_sistema_anterior || contract.name} · {contract.titular_nombre ?? 'Sin titular'}
                <span className={styles.suggestionMeta}>
                  {contract.name}
                  {contract.estatus ? ` · ${contract.estatus}` : ''}
                  {contract.padres_nombre ? ` · Padre/contacto: ${contract.padres_nombre}` : ''}
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
