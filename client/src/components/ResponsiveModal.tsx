import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
}

/** Native <dialog> (focus trap, Esc to close, inert background) styled as a bottom sheet on phones. */
export function ResponsiveModal({ open, onClose, title, description, children, footer }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className="cb-modal"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="flex flex-col" style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom))' }}>
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-light-pink sm:hidden" aria-hidden="true" />
          <div className="flex items-start gap-3 px-5 pt-3">
            <div className="min-w-0 flex-1 pt-2">
              <h2 id={titleId} className="text-xl font-semibold">
                {title}
              </h2>
              {description && <div className="mt-1 text-[14px] text-muted">{description}</div>}
            </div>
            <button type="button" className="icon-btn -mr-2" onClick={onClose} aria-label="Close">
              <X size={20} aria-hidden="true" />
            </button>
          </div>
          {children && <div className="px-5 pt-4">{children}</div>}
          {footer && <div className="flex flex-col-reverse gap-2 px-5 pt-5 sm:flex-row sm:justify-end">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  busy = false,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <ResponsiveModal
      open={open}
      onClose={onClose}
      title={title}
      description={message}
      footer={
        <>
          <button type="button" className="btn btn-secondary btn-lg" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="button" className={`btn btn-lg ${danger ? 'btn-danger' : 'btn-primary'}`} onClick={onConfirm} disabled={busy}>
            {busy ? 'Please wait…' : confirmLabel}
          </button>
        </>
      }
    />
  );
}
