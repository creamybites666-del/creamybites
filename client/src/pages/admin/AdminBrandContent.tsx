import { useEffect, useState } from 'react';
import { ImagePlus, Plus, Trash2, X } from 'lucide-react';
import { ResponsiveImage } from '../../components/ResponsiveImage';
import { ConfirmDialog, ResponsiveModal } from '../../components/ResponsiveModal';
import { ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import type { ImageAsset, VisitInfo } from '../../services/types';
import { AdminPage, Field, Notice, StatusPill, Toggle, useAction } from './adminKit';

interface BannerRow {
  id: string;
  title: string;
  text: string;
  image: ImageAsset | null;
  linkPath: string;
  linkLabel: string;
  active: boolean;
  sortOrder: number;
}
interface SiteAdmin {
  hero: { heading: string; subheading: string };
  instagramUrl: string;
  menuIntro: string;
  about: { story: string; images: ImageAsset[] };
  visit: VisitInfo;
  banners: BannerRow[];
}

function Card({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="card flex flex-col gap-3.5 p-4 sm:p-5">
      <div>
        <h2 className="font-sans text-[17px] font-bold">{title}</h2>
        {description && <p className="text-[13px] text-muted">{description}</p>}
      </div>
      {children}
    </section>
  );
}

export default function AdminBrandContent() {
  const { data, error, loading, reload } = useApi<{ site: SiteAdmin }>('/api/admin/content/site', { staleMs: 0 });
  if (error && !data) return <ErrorState error={error} onRetry={reload} />;
  if (loading || !data) return <Skeleton className="h-96" />;
  return <Editor site={data.site} reload={reload} />;
}

function Editor({ site, reload }: { site: SiteAdmin; reload: () => void }) {
  const [hero, setHero] = useState(site.hero);
  const [instagramUrl, setInstagramUrl] = useState(site.instagramUrl);
  const [menuIntro, setMenuIntro] = useState(site.menuIntro);
  const [story, setStory] = useState(site.about.story);
  const [visit, setVisit] = useState<VisitInfo>(site.visit);
  const action = useAction();
  const imgAction = useAction();
  const [banner, setBanner] = useState<(Omit<BannerRow, 'id' | 'image'> & { id: string | null }) | null>(null);
  const [removeBanner, setRemoveBanner] = useState<BannerRow | null>(null);

  useEffect(() => {
    setVisit(site.visit);
  }, [site.visit]);

  const refresh = () => {
    invalidate('/api/content/site', '/api/home', '/api/config', '/api/menu');
    reload();
  };

  const save = () =>
    action.run(async () => {
      await api.put('/api/admin/content/site', { hero, instagramUrl, menuIntro, about: { story }, visit: { ...visit, hours: visit.hours.filter((h) => h.label.trim() && h.value.trim()) } });
      refresh();
    }, 'Saved. Changes are live.');

  const setV = (p: Partial<VisitInfo>) => setVisit((v) => ({ ...v, ...p }));

  return (
    <AdminPage
      title="Brand & homepage"
      description="Owner-provided brand content. Nothing here is invented — empty fields show a friendly “coming soon” state to customers."
    >
      <Card title="Homepage welcome">
        <Field label="Heading">{(a) => <input {...a} className="field" value={hero.heading} maxLength={60} onChange={(e) => setHero({ ...hero, heading: e.target.value })} />}</Field>
        <Field label="Supporting text">{(a) => <input {...a} className="field" value={hero.subheading} maxLength={120} onChange={(e) => setHero({ ...hero, subheading: e.target.value })} />}</Field>
      </Card>

      <Card title="Our story (About page)">
        <Field label="Bakery story" hint="Separate paragraphs with a blank line.">
          {(a) => <textarea {...a} className="field min-h-40" rows={6} value={story} maxLength={5000} onChange={(e) => setStory(e.target.value)} />}
        </Field>
        <div>
          <p className="label">Brand photos</p>
          <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {site.about.images.map((img, i) => (
              <li key={img.base} className="relative">
                <ResponsiveImage image={img} alt={img.alt || `Brand photo ${i + 1}`} sizes="160px" aspect="1 / 1" className="rounded-xl" />
                <button
                  type="button"
                  className="icon-btn absolute top-1 right-1 h-9 w-9 bg-white/95"
                  aria-label={`Remove photo ${i + 1}`}
                  onClick={() =>
                    imgAction.run(async () => {
                      await api.delete(`/api/admin/content/about-images/${i}`);
                      refresh();
                    })
                  }
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
            <li>
              <input
                id="about-img"
                type="file"
                accept="image/png,image/jpeg,image/webp,image/avif"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  const form = new FormData();
                  form.append('image', f);
                  void imgAction.run(async () => {
                    await api.post('/api/admin/content/about-images', form);
                    refresh();
                  });
                }}
              />
              <label htmlFor="about-img" className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-light-pink text-[13px] font-semibold text-muted-strong">
                <ImagePlus size={20} aria-hidden="true" /> {imgAction.busy ? 'Uploading…' : 'Add photo'}
              </label>
            </li>
          </ul>
          <Notice tone="error">{imgAction.error}</Notice>
        </div>
      </Card>

      <Card title="Find Us page" description="Only enter confirmed details. The map uses the location text below.">
        <Field label="Cafe address">{(a) => <textarea {...a} className="field" rows={2} value={visit.address} maxLength={300} onChange={(e) => setV({ address: e.target.value })} />}</Field>
        <Field label="Map location" hint="Address, place name or “latitude,longitude”. Leave blank to use the address.">
          {(a) => <input {...a} className="field" value={visit.mapQuery} maxLength={200} onChange={(e) => setV({ mapQuery: e.target.value })} />}
        </Field>
        <Field label="Directions link (optional)" hint="https:// link, e.g. your Google Maps share link.">
          {(a) => <input {...a} className="field" type="url" inputMode="url" value={visit.directionsUrl} onChange={(e) => setV({ directionsUrl: e.target.value })} />}
        </Field>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Phone">{(a) => <input {...a} className="field" type="tel" inputMode="tel" value={visit.phone} onChange={(e) => setV({ phone: e.target.value })} />}</Field>
          <Field label="WhatsApp">{(a) => <input {...a} className="field" type="tel" inputMode="tel" value={visit.whatsapp} onChange={(e) => setV({ whatsapp: e.target.value })} />}</Field>
          <Field label="Email">{(a) => <input {...a} className="field" type="email" inputMode="email" value={visit.email} onChange={(e) => setV({ email: e.target.value })} />}</Field>
        </div>
        <fieldset>
          <legend className="label">Opening hours</legend>
          <ul className="flex flex-col gap-2">
            {visit.hours.map((h, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] gap-2">
                <input className="field" aria-label={`Days, row ${i + 1}`} placeholder="Mon – Fri" value={h.label} onChange={(e) => setV({ hours: visit.hours.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)) })} />
                <input className="field" aria-label={`Hours, row ${i + 1}`} placeholder="10 am – 9 pm" value={h.value} onChange={(e) => setV({ hours: visit.hours.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)) })} />
                <button type="button" className="icon-btn" aria-label={`Remove row ${i + 1}`} onClick={() => setV({ hours: visit.hours.filter((_, j) => j !== i) })}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="btn btn-ghost mt-1 -ml-2" onClick={() => setV({ hours: [...visit.hours, { label: '', value: '' }] })} disabled={visit.hours.length >= 14}>
            <Plus size={16} aria-hidden="true" /> Add hours row
          </button>
        </fieldset>
      </Card>

      <Card title="Menu page & social">
        <Field label="Menu introduction">{(a) => <textarea {...a} className="field" rows={2} value={menuIntro} maxLength={400} onChange={(e) => setMenuIntro(e.target.value)} />}</Field>
        <Field label="Instagram URL">{(a) => <input {...a} className="field" type="url" inputMode="url" value={instagramUrl} onChange={(e) => setInstagramUrl(e.target.value)} />}</Field>
      </Card>

      <div className="sticky bottom-0 z-10 -mx-[var(--cb-page-padding)] flex flex-col gap-2 border-t border-light-pink bg-cream/95 px-[var(--cb-page-padding)] py-3 backdrop-blur lg:mx-0 lg:rounded-2xl lg:border lg:px-4">
        <Notice tone="error">{action.error}</Notice>
        <Notice tone="success">{action.success}</Notice>
        <button type="button" className="btn btn-primary btn-lg w-full sm:w-auto sm:self-end" onClick={save} disabled={action.busy}>
          {action.busy ? 'Saving…' : 'Save brand content'}
        </button>
      </div>

      <Card title="Homepage banners" description="Small promotional cards on the homepage. Links must be internal pages such as /menu.">
        {site.banners.length === 0 && <p className="text-[14px] text-muted">No banners.</p>}
        <ul className="flex flex-col gap-2">
          {site.banners.map((b) => (
            <li key={b.id} className="flex flex-col gap-2 rounded-2xl border border-light-pink p-3 sm:flex-row sm:items-center">
              <ResponsiveImage image={b.image} alt="" sizes="120px" aspect="16 / 9" className="w-28 flex-none rounded-lg" />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 font-bold">
                  {b.title} {b.active ? <StatusPill tone="green">Showing</StatusPill> : <StatusPill tone="grey">Hidden</StatusPill>}
                </p>
                <p className="truncate text-[13px] text-muted">{b.text}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <input
                  id={`banner-${b.id}`}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const form = new FormData();
                    form.append('image', f);
                    void imgAction.run(async () => {
                      await api.post(`/api/admin/content/banners/${b.id}/image`, form);
                      refresh();
                    });
                  }}
                />
                <label htmlFor={`banner-${b.id}`} className="btn btn-secondary px-3">
                  <ImagePlus size={16} aria-hidden="true" /> Image
                </label>
                <button type="button" className="btn btn-secondary px-3" onClick={() => setBanner({ ...b })}>
                  Edit
                </button>
                <button type="button" className="icon-btn border border-light-pink" aria-label={`Delete banner ${b.title}`} onClick={() => setRemoveBanner(b)}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
        <button type="button" className="btn btn-secondary self-start" onClick={() => setBanner({ id: null, title: '', text: '', linkPath: '', linkLabel: '', active: true, sortOrder: site.banners.length })}>
          <Plus size={16} aria-hidden="true" /> Add banner
        </button>
      </Card>

      <ResponsiveModal
        open={!!banner}
        onClose={() => setBanner(null)}
        title={banner?.id ? 'Edit banner' : 'Add banner'}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setBanner(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary btn-lg"
              disabled={action.busy || !banner?.title.trim()}
              onClick={() =>
                action.run(async () => {
                  const { id, ...body } = banner!;
                  if (id) await api.put(`/api/admin/content/banners/${id}`, body);
                  else await api.post('/api/admin/content/banners', body);
                  setBanner(null);
                  refresh();
                })
              }
            >
              Save banner
            </button>
          </>
        }
      >
        {banner && (
          <div className="flex flex-col gap-3.5">
            <Field label="Title">{(a) => <input {...a} className="field" value={banner.title} maxLength={60} onChange={(e) => setBanner({ ...banner, title: e.target.value })} />}</Field>
            <Field label="Text">{(a) => <input {...a} className="field" value={banner.text} maxLength={160} onChange={(e) => setBanner({ ...banner, text: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Link (internal)" hint="e.g. /menu">
                {(a) => <input {...a} className="field" value={banner.linkPath} onChange={(e) => setBanner({ ...banner, linkPath: e.target.value })} />}
              </Field>
              <Field label="Link text">{(a) => <input {...a} className="field" value={banner.linkLabel} maxLength={30} onChange={(e) => setBanner({ ...banner, linkLabel: e.target.value })} />}</Field>
            </div>
            <Toggle checked={banner.active} onChange={(v) => setBanner({ ...banner, active: v })} label="Show on homepage" />
            <Notice tone="error">{action.error}</Notice>
          </div>
        )}
      </ResponsiveModal>
      <ConfirmDialog
        open={!!removeBanner}
        title={`Delete banner “${removeBanner?.title}”?`}
        message="It will no longer appear on the homepage."
        confirmLabel="Delete banner"
        danger
        busy={action.busy}
        onClose={() => setRemoveBanner(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/content/banners/${removeBanner!.id}`);
            setRemoveBanner(null);
            refresh();
          })
        }
      />
    </AdminPage>
  );
}
