import { useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { ResponsiveImage } from '../../components/ResponsiveImage';
import { ConfirmDialog, ResponsiveModal } from '../../components/ResponsiveModal';
import { EmptyState, ErrorState, Skeleton } from '../../components/States';
import { invalidate, useApi } from '../../hooks/useApi';
import { api } from '../../services/api';
import type { ImageAsset } from '../../services/types';
import { formatPrice } from '../../utils/format';
import { AdminPage, Field, Notice, StatusPill, Toggle, useAction } from './adminKit';

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  sortOrder: number;
  active: boolean;
}
interface Item {
  id: string;
  name: string;
  description: string;
  price: number | null;
  currency: string;
  category: string | null;
  image: ImageAsset | null;
  featured: boolean;
  todaysSpecial: boolean;
  available: boolean;
  sortOrder: number;
}

type ItemDraft = Omit<Item, 'id' | 'image'>;
const emptyItem = (): ItemDraft => ({ name: '', description: '', price: null, currency: 'INR', category: null, featured: false, todaysSpecial: false, available: true, sortOrder: 0 });
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export default function AdminBakeryMenu() {
  const { data, error, loading, reload } = useApi<{ categories: Category[]; items: Item[] }>('/api/admin/menu', { staleMs: 0 });
  const action = useAction();
  const [itemEdit, setItemEdit] = useState<{ id: string | null; draft: ItemDraft } | null>(null);
  const [catEdit, setCatEdit] = useState<{ id: string | null; name: string; description: string; active: boolean } | null>(null);
  const [removeItem, setRemoveItem] = useState<Item | null>(null);
  const [removeCat, setRemoveCat] = useState<Category | null>(null);

  const refresh = () => {
    invalidate('/api/menu');
    reload();
  };
  const items = data?.items ?? [];
  const categories = data?.categories ?? [];
  const catName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'No category';

  const move = (index: number, dir: -1 | 1) => {
    const ids = items.map((i) => i.id);
    const j = index + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j]!, ids[index]!];
    void action.run(async () => {
      await api.post('/api/admin/menu/items/reorder', { ids });
      refresh();
    });
  };

  const saveItem = () =>
    action.run(async () => {
      const d = itemEdit!.draft;
      const body = { ...d, price: d.price === null || Number.isNaN(d.price) ? null : d.price };
      if (itemEdit!.id) await api.put(`/api/admin/menu/items/${itemEdit!.id}`, body);
      else await api.post('/api/admin/menu/items', { ...body, sortOrder: items.length });
      setItemEdit(null);
      refresh();
    });

  const saveCat = () =>
    action.run(async () => {
      const c = catEdit!;
      const body = { name: c.name, slug: slugify(c.name), description: c.description, active: c.active, sortOrder: 0 };
      if (c.id) await api.put(`/api/admin/menu/categories/${c.id}`, body);
      else await api.post('/api/admin/menu/categories', { ...body, sortOrder: categories.length });
      setCatEdit(null);
      refresh();
    });

  const setDraft = (p: Partial<ItemDraft>) => setItemEdit((e) => (e ? { ...e, draft: { ...e.draft, ...p } } : e));
  const d = itemEdit?.draft;

  return (
    <AdminPage
      title="Bakery menu"
      description="Informational menu only (no ordering or payments). Add real products, photos and prices — nothing is shown until you add it."
      actions={
        <button type="button" className="btn btn-primary btn-lg w-full sm:w-auto" onClick={() => setItemEdit({ id: null, draft: emptyItem() })}>
          <Plus size={18} aria-hidden="true" /> Add product
        </button>
      }
    >
      <Notice tone="error">{action.error}</Notice>
      <section className="card flex flex-col gap-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-sans text-[17px] font-bold">Categories</h2>
          <button type="button" className="btn btn-secondary" onClick={() => setCatEdit({ id: null, name: '', description: '', active: true })}>
            <Plus size={16} aria-hidden="true" /> Category
          </button>
        </div>
        {categories.length === 0 ? (
          <p className="text-[14px] text-muted">No categories yet — for example “Cakes” or “Beverages”.</p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <li key={c.id} className="flex items-center gap-1 rounded-full border border-light-pink bg-white py-1 pr-1 pl-3.5">
                <span className="text-[14px] font-semibold">{c.name}</span>
                {!c.active && <StatusPill tone="grey">Hidden</StatusPill>}
                <button type="button" className="icon-btn h-9 w-9" aria-label={`Edit ${c.name}`} onClick={() => setCatEdit({ id: c.id, name: c.name, description: c.description, active: c.active })}>
                  <Pencil size={15} aria-hidden="true" />
                </button>
                <button type="button" className="icon-btn h-9 w-9" aria-label={`Delete ${c.name}`} onClick={() => setRemoveCat(c)}>
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && !data ? (
        <ErrorState error={error} onRetry={reload} />
      ) : loading && !data ? (
        <Skeleton className="h-48" />
      ) : items.length === 0 ? (
        <EmptyState icon="🍰" title="No products yet" message="Customers currently see a friendly “menu coming soon” message." />
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((item, i) => (
            <li key={item.id} className="card flex flex-col gap-3 p-3 sm:flex-row sm:items-center">
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <ResponsiveImage image={item.image} alt="" sizes="72px" aspect="1 / 1" className="w-16 flex-none rounded-xl" />
                <div className="min-w-0">
                  <p className="truncate font-bold">{item.name}</p>
                  <p className="text-[13px] text-muted">
                    {catName(item.category)} · {formatPrice(item.price, item.currency) ?? 'No price'}
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {!item.available && <StatusPill tone="grey">Unavailable</StatusPill>}
                    {item.featured && <StatusPill tone="pink">Featured</StatusPill>}
                    {item.todaysSpecial && <StatusPill tone="amber">Today's special</StatusPill>}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button type="button" className="icon-btn border border-light-pink" aria-label={`Move ${item.name} up`} disabled={i === 0 || action.busy} onClick={() => move(i, -1)}>
                  <ArrowUp size={16} aria-hidden="true" />
                </button>
                <button type="button" className="icon-btn border border-light-pink" aria-label={`Move ${item.name} down`} disabled={i === items.length - 1 || action.busy} onClick={() => move(i, 1)}>
                  <ArrowDown size={16} aria-hidden="true" />
                </button>
                <input
                  id={`img-${item.id}`}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/avif"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (!f) return;
                    const form = new FormData();
                    form.append('image', f);
                    void action.run(async () => {
                      await api.post(`/api/admin/menu/items/${item.id}/image`, form);
                      refresh();
                    });
                  }}
                />
                <label htmlFor={`img-${item.id}`} className="btn btn-secondary px-3">
                  <ImagePlus size={16} aria-hidden="true" /> Photo
                </label>
                <button type="button" className="btn btn-secondary px-3" onClick={() => setItemEdit({ id: item.id, draft: { ...item } })}>
                  <Pencil size={16} aria-hidden="true" /> Edit
                </button>
                <button type="button" className="icon-btn border border-light-pink text-[#b42318]" aria-label={`Delete ${item.name}`} onClick={() => setRemoveItem(item)}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <ResponsiveModal
        open={!!itemEdit}
        onClose={() => setItemEdit(null)}
        title={itemEdit?.id ? 'Edit product' : 'Add product'}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setItemEdit(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-lg" onClick={saveItem} disabled={action.busy || !d?.name.trim()}>
              Save product
            </button>
          </>
        }
      >
        {d && (
          <div className="flex flex-col gap-3.5">
            <Field label="Product name">{(a) => <input {...a} className="field" value={d.name} maxLength={80} onChange={(e) => setDraft({ name: e.target.value })} />}</Field>
            <Field label="Description">{(a) => <textarea {...a} className="field" rows={2} value={d.description} maxLength={300} onChange={(e) => setDraft({ description: e.target.value })} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Price (₹)" hint="Leave blank to hide">
                {(a) => (
                  <input
                    {...a}
                    className="field"
                    type="number"
                    inputMode="decimal"
                    min={0}
                    step="any"
                    value={d.price ?? ''}
                    onChange={(e) => setDraft({ price: e.target.value === '' ? null : Number(e.target.value) })}
                  />
                )}
              </Field>
              <Field label="Category">
                {(a) => (
                  <select {...a} className="field" value={d.category ?? ''} onChange={(e) => setDraft({ category: e.target.value || null })}>
                    <option value="">None</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <Toggle checked={d.available} onChange={(v) => setDraft({ available: v })} label="Available" />
            <Toggle checked={d.featured} onChange={(v) => setDraft({ featured: v })} label="Featured product" />
            <Toggle checked={d.todaysSpecial} onChange={(v) => setDraft({ todaysSpecial: v })} label="Today's special" />
            <Notice tone="error">{action.error}</Notice>
          </div>
        )}
      </ResponsiveModal>

      <ResponsiveModal
        open={!!catEdit}
        onClose={() => setCatEdit(null)}
        title={catEdit?.id ? 'Edit category' : 'Add category'}
        footer={
          <>
            <button type="button" className="btn btn-secondary btn-lg" onClick={() => setCatEdit(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary btn-lg" onClick={saveCat} disabled={action.busy || !catEdit?.name.trim()}>
              Save category
            </button>
          </>
        }
      >
        {catEdit && (
          <div className="flex flex-col gap-3.5">
            <Field label="Name">{(a) => <input {...a} className="field" value={catEdit.name} maxLength={50} onChange={(e) => setCatEdit({ ...catEdit, name: e.target.value })} />}</Field>
            <Field label="Description (optional)">{(a) => <input {...a} className="field" value={catEdit.description} maxLength={200} onChange={(e) => setCatEdit({ ...catEdit, description: e.target.value })} />}</Field>
            <Toggle checked={catEdit.active} onChange={(v) => setCatEdit({ ...catEdit, active: v })} label="Visible on the menu" />
            <Notice tone="error">{action.error}</Notice>
          </div>
        )}
      </ResponsiveModal>

      <ConfirmDialog
        open={!!removeItem}
        title={`Delete ${removeItem?.name}?`}
        message="The product and its photo are removed from the menu."
        confirmLabel="Delete product"
        danger
        busy={action.busy}
        onClose={() => setRemoveItem(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/menu/items/${removeItem!.id}`);
            setRemoveItem(null);
            refresh();
          })
        }
      />
      <ConfirmDialog
        open={!!removeCat}
        title={`Delete category ${removeCat?.name}?`}
        message="Products in this category stay on the menu without a category."
        confirmLabel="Delete category"
        danger
        busy={action.busy}
        onClose={() => setRemoveCat(null)}
        onConfirm={() =>
          action.run(async () => {
            await api.delete(`/api/admin/menu/categories/${removeCat!.id}`);
            setRemoveCat(null);
            refresh();
          })
        }
      />
    </AdminPage>
  );
}
