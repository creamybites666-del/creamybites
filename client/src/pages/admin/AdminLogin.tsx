import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { LogoFull } from '../../components/Brand';
import { revealOnFocus } from '../../hooks/useDom';
import { api, errorMessage } from '../../services/api';
import { Field, Notice, useAdmin, type AdminUser } from './adminKit';

const loginSchema = z.object({ username: z.string().trim().min(1, 'Enter your username.'), password: z.string().min(1, 'Enter your password.') });
const bootstrapSchema = z.object({
  token: z.string().min(1, 'Enter the bootstrap token from the server configuration.'),
  username: z.string().trim().regex(/^[a-zA-Z0-9._-]{3,40}$/, '3–40 letters, numbers, dots, dashes or underscores.'),
  displayName: z.string().trim().max(60),
  password: z
    .string()
    .min(12, 'Use at least 12 characters.')
    .refine((p) => /[a-zA-Z]/.test(p) && /\d/.test(p), 'Include letters and numbers.'),
});

export default function AdminLogin() {
  const [status, setStatus] = useState<{ needsBootstrap: boolean; bootstrapEnabled: boolean } | null>(null);
  useEffect(() => {
    document.title = 'Admin sign-in · Creamy Bites';
    api.get<{ needsBootstrap: boolean; bootstrapEnabled: boolean }>('/api/admin/status').then(setStatus, () => setStatus({ needsBootstrap: false, bootstrapEnabled: false }));
  }, []);

  return (
    <div className="flex min-h-svh flex-col items-center justify-start bg-cream px-4 pt-8 pb-16 sm:justify-center sm:pt-0">
      <div className="w-full max-w-sm">
        <div className="mb-4 flex flex-col items-center">
          <LogoFull className="w-28" eager sizes="112px" />
          <p className="mt-1 flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-muted-strong uppercase">
            <Lock size={14} aria-hidden="true" /> Admin
          </p>
        </div>
        <div className="card p-5">{status?.needsBootstrap ? <BootstrapForm enabled={status.bootstrapEnabled} /> : <LoginForm />}</div>
      </div>
    </div>
  );
}

function PasswordInput(props: React.InputHTMLAttributes<HTMLInputElement> & { autoComplete: string }) {
  const [show, setShow] = useState(false);
  return (
    <div className="relative">
      <input {...props} type={show ? 'text' : 'password'} className="field pr-12" />
      <button type="button" className="icon-btn absolute top-1/2 right-0.5 -translate-y-1/2" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'}>
        {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>
    </div>
  );
}

function LoginForm() {
  const { setAdmin } = useAdmin();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof loginSchema>>({ resolver: zodResolver(loginSchema) });
  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      const r = await api.post<{ admin: AdminUser }>('/api/admin/login', v);
      setAdmin(r.admin);
    } catch (err) {
      setServerError(errorMessage(err));
    }
  });
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <h1 className="text-xl font-semibold">Sign in</h1>
      <Notice tone="error">{serverError}</Notice>
      <Field label="Username" error={formState.errors.username?.message}>
        {(a) => <input {...a} {...register('username')} className="field" autoComplete="username" autoCapitalize="none" spellCheck={false} onFocus={(e) => revealOnFocus(e.currentTarget)} />}
      </Field>
      <Field label="Password" error={formState.errors.password?.message}>
        {(a) => <PasswordInput {...a} {...register('password')} autoComplete="current-password" onFocus={(e) => revealOnFocus(e.currentTarget)} />}
      </Field>
      <button type="submit" className="btn btn-primary btn-lg" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

function BootstrapForm({ enabled }: { enabled: boolean }) {
  const { setAdmin } = useAdmin();
  const [serverError, setServerError] = useState<string | null>(null);
  const { register, handleSubmit, formState } = useForm<z.infer<typeof bootstrapSchema>>({
    resolver: zodResolver(bootstrapSchema),
    defaultValues: { displayName: '' },
  });
  if (!enabled) {
    return (
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">Set up admin access</h1>
        <p className="text-[14px] text-muted">
          No admin account exists yet. Set <code>ADMIN_BOOTSTRAP_TOKEN</code> on the server, or run <code>npm run admin:create -- &lt;username&gt;</code>.
        </p>
      </div>
    );
  }
  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      const r = await api.post<{ admin: AdminUser }>('/api/admin/bootstrap', v);
      setAdmin(r.admin);
    } catch (err) {
      setServerError(errorMessage(err));
    }
  });
  const e = formState.errors;
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
      <div>
        <h1 className="text-xl font-semibold">Create the first admin</h1>
        <p className="mt-1 text-[14px] text-muted">This one-time setup is disabled once an admin exists.</p>
      </div>
      <Notice tone="error">{serverError}</Notice>
      <Field label="Bootstrap token" error={e.token?.message}>
        {(a) => <PasswordInput {...a} {...register('token')} autoComplete="off" />}
      </Field>
      <Field label="Username" error={e.username?.message}>
        {(a) => <input {...a} {...register('username')} className="field" autoComplete="username" autoCapitalize="none" />}
      </Field>
      <Field label="Display name" error={e.displayName?.message}>
        {(a) => <input {...a} {...register('displayName')} className="field" autoComplete="name" />}
      </Field>
      <Field label="Password" hint="At least 12 characters with letters and numbers." error={e.password?.message}>
        {(a) => <PasswordInput {...a} {...register('password')} autoComplete="new-password" />}
      </Field>
      <button type="submit" className="btn btn-primary btn-lg" disabled={formState.isSubmitting}>
        {formState.isSubmitting ? 'Creating…' : 'Create admin'}
      </button>
    </form>
  );
}
