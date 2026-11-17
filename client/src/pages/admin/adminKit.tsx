import { createContext, useCallback, useContext, useEffect, useId, useState, type ReactNode } from 'react';
import { CheckCircle2, CircleAlert } from 'lucide-react';
import { api, errorMessage } from '../../services/api';
import { cx } from '../../utils/format';

export interface AdminUser {
  username: string;
  displayName: string;
  role: string;
}

interface AdminCtx {
  admin: AdminUser | null;
  loading: boolean;
  setAdmin: (a: AdminUser | null) => void;
  refresh: () => Promise<void>;
}
const Ctx = createContext<AdminCtx | null>(null);

export function AdminProvider({ children }: { children: ReactNode }) {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const refresh = useCallback(async () => {
    try {
      const r = await api.get<{ admin: AdminUser }>('/api/admin/me');
      setAdmin(r.admin);
    } catch {
      setAdmin(null);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  return <Ctx.Provider value={{ admin, loading, setAdmin, refresh }}>{children}</Ctx.Provider>;
}

export function useAdmin() {
  const c = useContext(Ctx);
  if (!c) throw new Error('useAdmin outside AdminProvider');
  return c;
}

export function AdminPage({ title, description, actions, children }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · Creamy Bites Admin`;
  }, [title]);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {description && <p className="mt-1 text-[14px] text-muted">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
      </div>
      {children}
    </div>
  );
}

export function Notice({ tone, children }: { tone: 'success' | 'error' | 'info'; children: ReactNode }) {
  if (!children) return null;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-2 rounded-2xl px-3.5 py-3 text-[14px]',
        tone === 'error' && 'bg-[#fdecea] text-[#8a1c13]',
        tone === 'success' && 'bg-[#e9f7ef] text-[#1d5e3a]',
        tone === 'info' && 'bg-blush text-muted-strong',
      )}
    >
      {tone === 'error' ? <CircleAlert size={18} className="mt-0.5 flex-none" aria-hidden="true" /> : <CheckCircle2 size={18} className="mt-0.5 flex-none" aria-hidden="true" />}
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** Runs an async action with busy + error + success state for buttons and forms. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>, successMessage?: string): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setSuccess(null);
    try {
      const r = await fn();
      if (successMessage) setSuccess(successMessage);
      return r;
    } catch (err) {
      setError(errorMessage(err));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, success, run, setError, setSuccess };
}

export function Field({
  label,
  hint,
  error,
  children,
  id,
}: {
  label: string;
  hint?: ReactNode;
  error?: string | null;
  children: (props: { id: string; 'aria-invalid': 'true' | 'false'; 'aria-describedby'?: string }) => ReactNode;
  id?: string;
}) {
  const auto = useId();
  const fieldId = id ?? auto;
  const describedBy = error ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div>
      <label htmlFor={fieldId} className="label">
        {label}
      </label>
      {children({ id: fieldId, 'aria-invalid': error ? 'true' : 'false', 'aria-describedby': describedBy })}
      {error ? (
        <p id={`${fieldId}-err`} className="error-text" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={`${fieldId}-hint`} className="hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, description }: { checked: boolean; onChange: (v: boolean) => void; label: string; description?: string }) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex min-h-12 cursor-pointer items-center justify-between gap-3 rounded-2xl border border-light-pink bg-white px-3.5 py-2">
      <span className="min-w-0">
        <span className="block text-[15px] font-semibold">{label}</span>
        {description && <span className="block text-[13px] text-muted">{description}</span>}
      </span>
      <span className="relative inline-flex flex-none items-center">
        <input id={id} type="checkbox" role="switch" className="peer sr-only" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="h-7 w-12 rounded-full bg-light-pink transition-colors peer-checked:bg-strawberry-ink peer-focus-visible:outline-3 peer-focus-visible:outline-strawberry-ink" />
        <span className="absolute left-1 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
        <span className="sr-only">{checked ? 'On' : 'Off'}</span>
      </span>
    </label>
  );
}

export function StatusPill({ tone, children }: { tone: 'green' | 'grey' | 'pink' | 'amber'; children: ReactNode }) {
  const styles = {
    green: 'bg-[#e3f4ea] text-[#1d5e3a]',
    grey: 'bg-[#efe9eb] text-muted-strong',
    pink: 'bg-soft-pink text-strawberry-ink',
    amber: 'bg-[#fbefd5] text-[#7a5410]',
  };
  return <span className={cx('inline-flex items-center rounded-full px-2.5 py-0.5 text-[12px] font-semibold whitespace-nowrap', styles[tone])}>{children}</span>;
}

export function Pager({ page, total, pageSize, onPage }: { page: number; total: number; pageSize: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1) return null;
  return (
    <nav className="flex items-center justify-between gap-2" aria-label="Pagination">
      <button type="button" className="btn btn-secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      <span className="text-[14px] text-muted">
        Page {page} of {pages}
      </span>
      <button type="button" className="btn btn-secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

export function toDateInput(d: string | Date) {
  const date = new Date(d);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function bytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
