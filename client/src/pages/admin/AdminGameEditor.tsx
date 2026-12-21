import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Eye, FileArchive, ImagePlus, Rocket, Trash2, Upload, X } from 'lucide-react';
import { ResponsiveImage } from '../../components/ResponsiveImage';
import { ConfirmDialog, ResponsiveModal } from '../../components/ResponsiveModal';
import { ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api, errorMessage } from '../../services/api';
import { imageForm, uploadGamePackage } from '../../services/uploads';
import type { ImageAsset } from '../../services/types';
import { CATEGORY_LABELS, cx, formatDateTime } from '../../utils/format';
import { AdminPage, Field, Notice, StatusPill, Toggle, bytes, useAction } from './adminKit';
import { gameSandbox } from '../../games/protocol';

const CONTROLS = [
  { v: 'touch', l: 'Touch' },
  { v: 'tap', l: 'Tap' },
  { v: 'swipe', l: 'Swipe' },
  { v: 'dpad', l: 'On-screen D-pad' },
  { v: 'keyboard', l: 'Keyboard' },
  { v: 'pointer', l: 'Mouse / pointer' },
] as const;

const optionalNumber = z.union([z.number().nonnegative(), z.nan()]).transform((n) => (Number.isNaN(n) ? null : n));

const schema = z.object({
  name: z.string().trim().min(2, 'Name is required.').max(60),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Lowercase letters, numbers and single dashes.')
    .max(60),
  shortDescription: z.string().trim().max(140),
  description: z.string().trim().max(2000),
  instructions: z.string().trim().max(2000),
  category: z.string().min(1),
  orientation: z.enum(['any', 'portrait', 'landscape']),
  mobileSupport: z.enum(['full', 'partial', 'desktop-only']),
  controls: z.array(z.string()).min(1, 'Choose at least one control type.'),
  scoreMode: z.enum(['none', 'casual', 'server']),
  scoreOrder: z.enum(['desc', 'asc']),
  scoreLabel: z.string().trim().min(1).max(20),
  scoreFormat: z.enum(['number', 'time-ms']),
  scoreVariants: z
    .array(
      z.object({
        id: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{0,23}$/, 'Ids: lowercase letters, numbers, - or _.'),
        label: z.string().trim().min(1, 'Add a label.').max(24),
      }),
    )
    .max(6)
    .refine((v) => new Set(v.map((x) => x.id)).size === v.length, 'Level ids must be unique.'),
  limits: z.object({ maxScore: optionalNumber, minSessionSeconds: z.number().min(0).max(3600), maxScorePerSecond: optionalNumber }),
  featured: z.boolean(),
  sortOrder: z.number().int(),
});
type FormIn = z.input<typeof schema>;
type FormOut = z.output<typeof schema>;

interface PackageData {
  id: string;
  version: number;
  label: string;
  notes: string;
  status: 'ready' | 'active' | 'retired';
  entryFile: string | null;
  htmlFiles: string[];
  fileCount: number;
  extractedBytes: number;
  archiveBytes: number;
  createdAt: string;
}

interface GameData extends Omit<FormOut, 'limits'> {
  id: string;
  published: boolean;
  thumbnail: ImageAsset | null;
  activePackage: string | null;
  limits: { maxScore: number | null; minSessionSeconds: number; maxScorePerSecond: number | null };
}

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

export default function AdminGameEditor() {
  const { id } = useParams();
  const isNew = !id;
  const { data, error, loading, reload } = useApi<{ game: GameData; packages: PackageData[]; hasServerValidator: boolean }>(isNew ? null : `/api/admin/games/${id}`, { staleMs: 0 });

  if (!isNew && error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (!isNew && (loading || !data)) return <Skeleton className="h-96" />;

  return (
    <AdminPage
      title={isNew ? 'New game' : data!.game.name}
      description={isNew ? 'Describe the game first; you will upload its ZIP package next.' : <span>/{data!.game.slug}</span>}
      actions={
        <Link to="/admin/games" className="btn btn-secondary">
          <ArrowLeft size={17} aria-hidden="true" /> All games
        </Link>
      }
    >
      {!isNew && <PublishBar game={data!.game} packages={data!.packages} onChange={reload} />}
      {!isNew && <ThumbnailSection game={data!.game} onChange={reload} />}
      {!isNew && <PackagesSection game={data!.game} packages={data!.packages} onChange={reload} />}
      <DetailsForm game={data?.game} hasServerValidator={!!data?.hasServerValidator} onSaved={reload} />
      {!isNew && <DangerZone game={data!.game} />}
    </AdminPage>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5">
      <div>
        <h2 className="font-sans text-[17px] font-bold">{title}</h2>
        {description && <p className="text-[13px] text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

function PublishBar({ game, packages, onChange }: { game: GameData; packages: PackageData[]; onChange: () => void }) {
  const action = useAction();
  const live = packages.find((p) => p.status === 'active');
  const blockers = [!live && 'activate a game version', !game.thumbnail && 'add a thumbnail'].filter(Boolean);
  return (
    <section className="card flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-wrap items-center gap-2">
        {game.published ? <StatusPill tone="green">Published</StatusPill> : <StatusPill tone="grey">Draft</StatusPill>}
        {live ? <span className="text-[14px] text-muted">Live: version {live.version}</span> : <span className="text-[14px] text-muted">No live version</span>}
      </div>
      <div className="flex flex-col gap-2 sm:items-end">
        <button
          type="button"
          className={cx('btn btn-lg', game.published ? 'btn-secondary' : 'btn-primary')}
          disabled={action.busy || (!game.published && blockers.length > 0)}
          onClick={() =>
            action.run(async () => {
              await api.post(`/api/admin/games/${game.id}/publish`, { published: !game.published });
              invalidate('/api/games', '/api/home', '/api/admin/games');
              onChange();
            })
          }
        >
          <Rocket size={18} aria-hidden="true" /> {game.published ? 'Unpublish' : 'Publish to library'}
        </button>
        {!game.published && blockers.length > 0 && <p className="text-[13px] text-muted">To publish, {blockers.join(' and ')}.</p>}
        <Notice tone="error">{action.error}</Notice>
      </div>
    </section>
  );
}

function ThumbnailSection({ game, onChange }: { game: GameData; onChange: () => void }) {
  const action = useAction();
  const input = useRef<HTMLInputElement>(null);
  return (
    <Section title="Thumbnail" description="Shown on game cards. Cropped to 4:3 and converted to WebP automatically.">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <ResponsiveImage image={game.thumbnail} alt="Current thumbnail" sizes="240px" className="w-full max-w-[240px] rounded-xl" />
        <div className="flex flex-col gap-2">
          <input
            ref={input}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/avif"
            className="sr-only"
            id="thumb-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              void action.run(async () => {
                await api.post(`/api/admin/games/${game.id}/thumbnail`, await imageForm(file, 'games', game.name));
                invalidate('/api/games', '/api/home');
                onChange();
              }, 'Thumbnail updated.');
            }}
          />
          <label htmlFor="thumb-input" className={cx('btn btn-secondary btn-lg', action.busy && 'pointer-events-none opacity-60')}>
            <ImagePlus size={18} aria-hidden="true" /> {action.busy ? 'Uploading…' : game.thumbnail ? 'Replace image' : 'Upload image'}
          </label>
          <p className="hint">JPEG, PNG, WebP or AVIF.</p>
          <Notice tone="error">{action.error}</Notice>
          <Notice tone="success">{action.success}</Notice>
        </div>
      </div>
    </Section>
  );
}

function PackagesSection({ game, packages, onChange }: { game: GameData; packages: PackageData[]; onChange: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [phase, setPhase] = useState<'idle' | 'reading' | 'uploading' | 'validating'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<PackageData | null>(null);
  const rowAction = useAction();

  const upload = async () => {
    if (!file) return;
    setError(null);
    setSuccess(null);
    setPhase('reading');
    setProgress(0);
    abort.current = new AbortController();
    try {
      const r = await uploadGamePackage<{ package: PackageData }>(
        game.id,
        file,
        label,
        (f, step) => {
          setProgress(f);
          setPhase(step === 'reading' ? 'reading' : step === 'uploading' ? 'uploading' : 'validating');
        },
        abort.current.signal,
      );
      setSuccess(`Version ${r.package.version} uploaded and validated (${r.package.fileCount} files). Check the entry file, preview it, then activate.`);
      setFile(null);
      setLabel('');
      onChange();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPhase('idle');
      setProgress(null);
    }
  };

  const openPreview = (pkg: PackageData) =>
    rowAction.run(async () => {
      const r = await api.get<{ url: string }>(`/api/admin/games/${game.id}/packages/${pkg.id}/preview`);
      setPreview(r.url);
    });

  return (
    <Section title="Game package" description="Upload the game as a .zip of static web files (HTML, CSS, JS, images, sounds). Server-side scripts are rejected.">
      <div className="flex flex-col gap-3 rounded-2xl border-2 border-dashed border-light-pink bg-blush/50 p-4">
        <input
          id="zip-input"
          type="file"
          accept=".zip,application/zip"
          className="sr-only"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = '';
            setError(null);
          }}
        />
        <label htmlFor="zip-input" className={cx('btn btn-secondary btn-lg w-full', phase !== 'idle' && 'pointer-events-none opacity-60')}>
          <FileArchive size={18} aria-hidden="true" /> {file ? 'Choose a different ZIP' : 'Choose ZIP package'}
        </label>
        {file && (
          <p className="text-[14px]">
            <strong className="break-all">{file.name}</strong> · {bytes(file.size)}
          </p>
        )}
        <Field label="Version label (optional)">
          {(a) => <input {...a} className="field" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Launch build" />}
        </Field>
        {phase === 'idle' ? (
          <button type="button" className="btn btn-primary btn-lg w-full" disabled={!file} onClick={upload}>
            <Upload size={18} aria-hidden="true" /> Upload package
          </button>
        ) : (
          <div className="flex flex-col gap-2" aria-live="polite">
            <div className="flex justify-between text-[13px] font-semibold">
              <span>{phase === 'reading' ? 'Opening ZIP…' : phase === 'uploading' ? 'Uploading files…' : 'Checking files…'}</span>
              <span>{Math.round((progress ?? 0) * 100)}%</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full bg-soft-pink" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress ?? 0) * 100)} aria-label="Upload progress">
              <div className={cx('h-full rounded-full bg-strawberry-ink transition-[width]', phase === 'validating' && 'animate-pulse')} style={{ width: `${(progress ?? 0) * 100}%` }} />
            </div>
            {(phase === 'uploading' || phase === 'reading') && (
              <button type="button" className="btn btn-ghost self-start" onClick={() => abort.current?.abort()}>
                <X size={16} aria-hidden="true" /> Cancel upload
              </button>
            )}
          </div>
        )}
        <Notice tone="error">{error}</Notice>
        <Notice tone="success">{success}</Notice>
      </div>

      <Notice tone="error">{rowAction.error}</Notice>
      {packages.length === 0 ? (
        <p className="text-[14px] text-muted">No versions uploaded yet.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {packages.map((p) => (
            <li key={p.id} className="rounded-2xl border border-light-pink p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <strong>Version {p.version}</strong>
                {p.label && <span className="text-muted">· {p.label}</span>}
                {p.status === 'active' ? <StatusPill tone="green">Live</StatusPill> : p.status === 'retired' ? <StatusPill tone="grey">Previous</StatusPill> : <StatusPill tone="amber">Ready</StatusPill>}
              </div>
              <p className="mt-1 text-[13px] text-muted">
                {p.fileCount} files · {bytes(p.extractedBytes)} unpacked · uploaded {formatDateTime(p.createdAt)}
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
                <Field label="HTML entry file">
                  {(a) => (
                    <select
                      {...a}
                      className="field"
                      value={p.entryFile ?? ''}
                      disabled={rowAction.busy}
                      onChange={(e) =>
                        rowAction.run(async () => {
                          await api.patch(`/api/admin/games/${game.id}/packages/${p.id}`, { entryFile: e.target.value });
                          onChange();
                        })
                      }
                    >
                      {p.htmlFiles.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn btn-secondary flex-1 sm:flex-none" onClick={() => openPreview(p)} disabled={rowAction.busy || p.status === 'retired' && p.fileCount === 0}>
                    <Eye size={16} aria-hidden="true" /> Preview
                  </button>
                  {p.status !== 'active' && (
                    <button
                      type="button"
                      className="btn btn-primary flex-1 sm:flex-none"
                      disabled={rowAction.busy}
                      onClick={() =>
                        rowAction.run(async () => {
                          await api.post(`/api/admin/games/${game.id}/packages/${p.id}/activate`);
                          invalidate('/api/games', '/api/home');
                          onChange();
                        })
                      }
                    >
                      Make live
                    </button>
                  )}
                  {p.status !== 'active' && (
                    <button type="button" className="icon-btn border border-light-pink" aria-label={`Delete version ${p.version}`} onClick={() => setToDelete(p)}>
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ResponsiveModal open={!!preview} onClose={() => setPreview(null)} title="Preview" description="Signed preview link, valid for 30 minutes. Runs in the same sandbox as the live player.">
        {preview && (
          <div className="relative mx-auto mb-2 w-full overflow-hidden rounded-xl border border-light-pink" style={{ height: 'min(70dvh, 640px)' }}>
            <iframe src={preview} title="Game preview" className="absolute inset-0 h-full w-full border-0" sandbox={gameSandbox(preview)} referrerPolicy="no-referrer" />
          </div>
        )}
      </ResponsiveModal>

      <ConfirmDialog
        open={!!toDelete}
        title={`Delete version ${toDelete?.version}?`}
        message="Its files are removed from storage. This cannot be undone."
        confirmLabel="Delete version"
        danger
        busy={rowAction.busy}
        onClose={() => setToDelete(null)}
        onConfirm={() =>
          rowAction.run(async () => {
            await api.delete(`/api/admin/games/${game.id}/packages/${toDelete!.id}`);
            setToDelete(null);
            onChange();
          })
        }
      />
    </Section>
  );
}

function DetailsForm({ game, hasServerValidator, onSaved }: { game?: GameData; hasServerValidator: boolean; onSaved: () => void }) {
  const navigate = useNavigate();
  const action = useAction();
  const isNew = !game;
  const { register, handleSubmit, watch, setValue, formState, reset } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(schema),
    defaultValues: game
      ? { ...game, scoreVariants: game.scoreVariants ?? [], limits: { maxScore: game.limits?.maxScore ?? NaN, minSessionSeconds: game.limits?.minSessionSeconds ?? 0, maxScorePerSecond: game.limits?.maxScorePerSecond ?? NaN } }
      : {
          name: '',
          slug: '',
          shortDescription: '',
          description: '',
          instructions: '',
          category: 'arcade',
          orientation: 'any',
          mobileSupport: 'full',
          controls: ['touch'],
          scoreMode: 'none',
          scoreOrder: 'desc',
          scoreLabel: 'Score',
          scoreFormat: 'number',
          scoreVariants: [],
          limits: { maxScore: NaN, minSessionSeconds: 0, maxScorePerSecond: NaN },
          featured: false,
          sortOrder: 0,
        },
  });
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const name = watch('name');
  useEffect(() => {
    if (!slugTouched) setValue('slug', slugify(name ?? ''));
  }, [name, slugTouched, setValue]);
  const scoreMode = watch('scoreMode');
  const controls = watch('controls') ?? [];
  const featured = watch('featured');
  const variants = watch('scoreVariants') ?? [];
  const setVariants = (v: { id: string; label: string }[]) => setValue('scoreVariants', v, { shouldDirty: true, shouldValidate: true });
  const e = formState.errors;

  const onSubmit = handleSubmit((values) =>
    action.run(async () => {
      if (isNew) {
        const r = await api.post<{ game: { id: string } }>('/api/admin/games', values);
        invalidate('/api/admin/games');
        navigate(`/admin/games/${r.game.id}`, { replace: true });
      } else {
        await api.patch(`/api/admin/games/${game.id}`, values);
        invalidate('/api/games', '/api/home', '/api/admin/games');
        reset(values as unknown as FormIn);
        onSaved();
      }
    }, isNew ? undefined : 'Details saved.'),
  );

  return (
    <Section title="Details" description="Everything customers see about the game. No code changes are needed to add games.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Game name" error={e.name?.message}>
            {(a) => <input {...a} {...register('name')} className="field" />}
          </Field>
          <Field label="Slug (URL)" hint="Used in /games/slug" error={e.slug?.message}>
            {(a) => <input {...a} {...register('slug', { onChange: () => setSlugTouched(true) })} className="field" autoCapitalize="none" spellCheck={false} />}
          </Field>
        </div>
        <Field label="Short description" hint="Shown on game cards (max 140 characters)." error={e.shortDescription?.message}>
          {(a) => <input {...a} {...register('shortDescription')} className="field" maxLength={140} />}
        </Field>
        <Field label="Description" error={e.description?.message}>
          {(a) => <textarea {...a} {...register('description')} className="field min-h-24" rows={3} />}
        </Field>
        <Field label="How to play" error={e.instructions?.message}>
          {(a) => <textarea {...a} {...register('instructions')} className="field min-h-24" rows={3} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Category">
            {(a) => (
              <select {...a} {...register('category')} className="field">
                {Object.entries(CATEGORY_LABELS).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Preferred orientation">
            {(a) => (
              <select {...a} {...register('orientation')} className="field">
                <option value="any">Any orientation</option>
                <option value="portrait">Portrait preferred</option>
                <option value="landscape">Landscape preferred</option>
              </select>
            )}
          </Field>
          <Field label="Mobile support">
            {(a) => (
              <select {...a} {...register('mobileSupport')} className="field">
                <option value="full">Full mobile support</option>
                <option value="partial">Partial</option>
                <option value="desktop-only">Best on desktop</option>
              </select>
            )}
          </Field>
        </div>
        <fieldset>
          <legend className="label">Controls supported</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CONTROLS.map((c) => (
              <label key={c.v} className="flex min-h-11 items-center gap-2 rounded-xl border border-light-pink bg-white px-3 text-[14px] font-semibold">
                <input
                  type="checkbox"
                  className="h-5 w-5 accent-[var(--cb-strawberry-ink)]"
                  checked={controls.includes(c.v)}
                  onChange={(ev) =>
                    setValue('controls', ev.target.checked ? [...controls, c.v] : controls.filter((x) => x !== c.v), { shouldValidate: true, shouldDirty: true })
                  }
                />
                {c.l}
              </label>
            ))}
          </div>
          {e.controls && <p className="error-text">{e.controls.message}</p>}
          <p className="hint">“On-screen D-pad” shows direction and A/B buttons on touch devices; they send CB_INPUT messages to the game.</p>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Score integration" hint={scoreMode === 'casual' ? 'Game reports scores; the server checks plausibility (not verified).' : scoreMode === 'server' ? 'Needs a server-side validator for this game.' : 'No leaderboard.'}>
            {(a) => (
              <select {...a} {...register('scoreMode')} className="field">
                <option value="none">No score tracking</option>
                <option value="casual">Casual scores (game-reported)</option>
                <option value="server" disabled={!hasServerValidator}>
                  Server-verified {hasServerValidator ? '' : '(no validator registered)'}
                </option>
              </select>
            )}
          </Field>
          {scoreMode !== 'none' && (
            <Field label="Ranking">
              {(a) => (
                <select {...a} {...register('scoreOrder')} className="field">
                  <option value="desc">Higher score is better</option>
                  <option value="asc">Lower is better (e.g. fastest time)</option>
                </select>
              )}
            </Field>
          )}
        </div>
        {scoreMode !== 'none' && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Score label" error={e.scoreLabel?.message}>
                {(a) => <input {...a} {...register('scoreLabel')} className="field" />}
              </Field>
              <Field label="Score format">
                {(a) => (
                  <select {...a} {...register('scoreFormat')} className="field">
                    <option value="number">Number</option>
                    <option value="time-ms">Time (milliseconds)</option>
                  </select>
                )}
              </Field>
            </div>
            <fieldset>
              <legend className="label">Leaderboard levels (optional)</legend>
              <p className="hint mb-2 mt-0">
                For games with difficulty levels: each level gets its own leaderboard. The game sends the level id with each score, e.g.{' '}
                <code>CreamyBites.submitScore(42, {'{'} variant: 'easy' {'}'})</code>.
              </p>
              <ul className="flex flex-col gap-2">
                {variants.map((v, i) => (
                  <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                    <input
                      className="field"
                      aria-label={`Level ${i + 1} id`}
                      placeholder="easy"
                      autoCapitalize="none"
                      value={v.id}
                      onChange={(e) => setVariants(variants.map((x, j) => (j === i ? { ...x, id: e.target.value } : x)))}
                    />
                    <input
                      className="field"
                      aria-label={`Level ${i + 1} label`}
                      placeholder="Easy"
                      value={v.label}
                      onChange={(e) => setVariants(variants.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
                    />
                    <button type="button" className="icon-btn" aria-label={`Remove level ${i + 1}`} onClick={() => setVariants(variants.filter((_, j) => j !== i))}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
              {e.scoreVariants && <p className="error-text">{e.scoreVariants.message ?? 'Check the level ids and labels.'}</p>}
              <button type="button" className="btn btn-ghost -ml-2 mt-1" disabled={variants.length >= 6} onClick={() => setVariants([...variants, { id: '', label: '' }])}>
                + Add level
              </button>
            </fieldset>
            <fieldset className="grid gap-4 rounded-2xl bg-blush/60 p-3.5 sm:grid-cols-3">
              <legend className="sr-only">Plausibility limits</legend>
              <Field label="Max score" hint="Blank = no limit">
                {(a) => <input {...a} {...register('limits.maxScore', { valueAsNumber: true })} type="number" inputMode="numeric" min={0} className="field" />}
              </Field>
              <Field label="Min seconds before a score" hint="0 = off">
                {(a) => <input {...a} {...register('limits.minSessionSeconds', { valueAsNumber: true })} type="number" inputMode="numeric" min={0} className="field" />}
              </Field>
              <Field label="Max points per second" hint="Blank = no limit">
                {(a) => <input {...a} {...register('limits.maxScorePerSecond', { valueAsNumber: true })} type="number" inputMode="decimal" min={0} step="any" className="field" />}
              </Field>
            </fieldset>
          </>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Toggle checked={!!featured} onChange={(v) => setValue('featured', v, { shouldDirty: true })} label="Featured game" description="Highlighted on the homepage and library." />
          <Field label="Display order" hint="Lower numbers appear first.">
            {(a) => <input {...a} {...register('sortOrder', { valueAsNumber: true })} type="number" inputMode="numeric" className="field" />}
          </Field>
        </div>
        <Notice tone="error">{action.error}</Notice>
        <Notice tone="success">{action.success}</Notice>
        <button type="submit" className="btn btn-primary btn-lg sm:self-start" disabled={action.busy}>
          {action.busy ? 'Saving…' : isNew ? 'Create game & continue' : 'Save details'}
        </button>
      </form>
    </Section>
  );
}

function DangerZone({ game }: { game: GameData }) {
  const [open, setOpen] = useState(false);
  const action = useAction();
  const navigate = useNavigate();
  return (
    <section className="card flex flex-col gap-2 p-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h2 className="font-sans text-[16px] font-bold">Delete game</h2>
        <p className="text-[13px] text-muted">{game.published ? 'Unpublish the game before deleting it.' : 'Removes the game, all versions, scores and sessions.'}</p>
      </div>
      <button type="button" className="btn btn-danger" disabled={game.published} onClick={() => setOpen(true)}>
        <Trash2 size={16} aria-hidden="true" /> Delete game
      </button>
      <ConfirmDialog
        open={open}
        title={`Delete ${game.name}?`}
        message={
          <>
            All versions, scores and play history for this game will be permanently removed.
            {action.error && <span className="error-text block">{action.error}</span>}
          </>
        }
        confirmLabel="Delete permanently"
        danger
        busy={action.busy}
        onClose={() => setOpen(false)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/games/${game.id}`);
            invalidate('/api/admin/games', '/api/games', '/api/home');
            navigate('/admin/games', { replace: true });
          })
        }
      />
    </section>
  );
}
