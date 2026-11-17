import { useState } from 'react';
import { ErrorState, Skeleton } from '../../components/States';
import { useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import { formatDateTime } from '../../utils/format';
import { AdminPage, Field, Notice, Pager, useAction } from './adminKit';

interface AuditEntry {
  id: string;
  action: string;
  adminName: string;
  targetType: string;
  targetId: string;
  createdAt: string;
}

export default function AdminSettings() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<{ entries: AuditEntry[]; total: number; page: number; pageSize: number }>(`/api/admin/audit?page=${page}`, { staleMs: 0 });
  const action = useAction();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  return (
    <AdminPage title="Security & audit" description="Change your password and review admin activity.">
      <section className="card flex flex-col gap-3.5 p-4 sm:p-5">
        <h2 className="font-sans text-[17px] font-bold">Change password</h2>
        <form
          className="grid gap-3.5 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void action.run(async () => {
              await api.post('/api/admin/me/password', { currentPassword: current, newPassword: next });
              setCurrent('');
              setNext('');
            }, 'Password changed. Other sessions were signed out.');
          }}
        >
          <Field label="Current password">{(a) => <input {...a} className="field" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />}</Field>
          <Field label="New password" hint="At least 12 characters with letters and numbers.">
            {(a) => <input {...a} className="field" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />}
          </Field>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Notice tone="error">{action.error}</Notice>
            <Notice tone="success">{action.success}</Notice>
            <button type="submit" className="btn btn-primary btn-lg sm:self-start" disabled={action.busy || !current || !next}>
              Update password
            </button>
          </div>
        </form>
      </section>

      <section className="card flex flex-col gap-3 p-4 sm:p-5">
        <h2 className="font-sans text-[17px] font-bold">Audit log</h2>
        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : loading && !data ? (
          <Skeleton className="h-40" />
        ) : (
          <ul className="divide-y divide-soft-pink">
            {data!.entries.map((e) => (
              <li key={e.id} className="flex flex-col gap-0.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                <span className="font-semibold">
                  <code className="text-[13px]">{e.action}</code>
                  {e.targetType && <span className="text-[13px] font-normal text-muted"> · {e.targetType}</span>}
                </span>
                <span className="text-[13px] text-muted">
                  {e.adminName || 'system'} · {formatDateTime(e.createdAt)}
                </span>
              </li>
            ))}
          </ul>
        )}
        {data && <Pager page={data.page} total={data.total} pageSize={data.pageSize} onPage={setPage} />}
      </section>
    </AdminPage>
  );
}
