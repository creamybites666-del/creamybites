import { startTransition, useId, useState } from 'react';
import { Play } from 'lucide-react';
import { AVATAR_EMOJI, AVATAR_KEYS, Avatar } from '../components/Avatar';
import { usePlayer } from '../hooks/usePlayer';
import { revealOnFocus } from '../hooks/useDom';
import { ApiError, errorMessage } from '../services/api';
import { tapFeedback } from '../games/celebrate';
import { cx } from '../utils/format';

/**
 * Nickname rules (mirrors the server's Zod schema). Kept dependency-free on purpose: this form is
 * on the homepage critical path, so it must not pull form/validation libraries into the first load.
 */
export function validateNickname(raw: string): string | null {
  const v = raw.trim();
  if (v.length < 2) return 'Your name needs at least 2 characters.';
  if (v.length > 20) return 'Please keep it to 20 characters.';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._'-]*$/u.test(v)) return 'Use letters, numbers, spaces, dots, dashes or apostrophes.';
  return null;
}

export function PlayerAvatarSelector({ value, onChange, name = 'avatar' }: { value: string; onChange: (v: string) => void; name?: string }) {
  const labelId = useId();
  return (
    <fieldset className="min-w-0">
      <legend id={labelId} className="label">
        Pick an avatar <span className="font-normal text-muted">(optional)</span>
      </legend>
      <div role="radiogroup" aria-labelledby={labelId} className="scroll-row -mx-1 px-1 pb-1">
        {AVATAR_KEYS.map((key) => {
          const a = AVATAR_EMOJI[key]!;
          const checked = value === key;
          return (
            <label
              key={key}
              className={cx(
                'relative flex h-12 w-12 flex-none snap-start items-center justify-center rounded-full text-2xl transition-shadow',
                checked ? 'anim-pop ring-[3px] ring-strawberry-ink ring-offset-2 ring-offset-white' : 'ring-1 ring-light-pink transition-transform active:scale-90',
              )}
              style={{ background: a.bg }}
            >
              <input
                type="radio"
                name={name}
                value={key}
                checked={checked}
                onChange={() => onChange(key)}
                className="peer absolute inset-0 cursor-pointer opacity-0"
                aria-label={a.label}
              />
              <span aria-hidden="true">{a.emoji}</span>
              {checked && (
                <span key={key} className="absolute -right-0.5 -bottom-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-strawberry-ink text-[11px] text-white" aria-hidden="true">
                  ✓
                </span>
              )}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

/**
 * "What's your name, player?" — guest identity only (no account, email or password).
 */
export function PlayerNameForm({
  onSaved,
  submitLabel = 'Start Playing',
  compact = false,
  inline = false,
  idPrefix = 'player',
}: {
  onSaved?: () => void;
  submitLabel?: string;
  /** Compact: the avatar picker is tucked behind the avatar button inside the field. */
  compact?: boolean;
  /** Inline: field and button share a row on wider screens (desktop hero card). */
  inline?: boolean;
  idPrefix?: string;
}) {
  const [showAvatars, setShowAvatars] = useState(!compact);
  const { player, savePlayer } = usePlayer();
  const [serverError, setServerError] = useState<string | null>(null);
  const [nickname, setNickname] = useState(player?.nickname ?? '');
  const [avatar, setAvatar] = useState(player?.avatar ?? 'cupcake');
  const [touched, setTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const inputId = `${idPrefix}-nickname`;
  const errorId = `${idPrefix}-nickname-error`;
  const clientError = touched || submitted ? validateNickname(nickname) : null;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    const problem = validateNickname(nickname);
    if (problem) {
      document.getElementById(inputId)?.focus();
      return;
    }
    setIsSubmitting(true);
    tapFeedback();
    try {
      await savePlayer({ nickname: nickname.trim().replace(/\s+/g, ' '), avatar });
      onSaved?.();
    } catch (err) {
      setServerError(err instanceof ApiError && err.issues?.[0] ? err.issues[0].message : errorMessage(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  const errorMsg = clientError ?? serverError;

  return (
    <form onSubmit={onSubmit} noValidate className={cx('flex flex-col', compact ? 'gap-3' : 'gap-4')}>
      <div className={cx(inline && 'sm:grid sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start sm:gap-3')}>
      <div>
        <label htmlFor={inputId} className={compact ? 'sr-only' : 'label'}>
          Nickname
        </label>
        <div className="relative">
        {compact && (
          <button
            type="button"
            className="absolute top-1/2 left-1.5 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full"
            aria-label={`Choose avatar (current: ${AVATAR_EMOJI[avatar]?.label ?? 'Cupcake'})`}
            aria-expanded={showAvatars}
            aria-controls={`${idPrefix}-avatars`}
            onClick={() => startTransition(() => setShowAvatars((v) => !v))}
          >
            <Avatar avatar={avatar} size="sm" />
          </button>
        )}
        <input
          id={inputId}
          type="text"
          inputMode="text"
          autoComplete="nickname"
          autoCapitalize="words"
          enterKeyHint="go"
          maxLength={20}
          placeholder={compact ? 'Enter your nickname' : 'e.g. Cupcake Queen'}
          className={cx('field', compact && 'rounded-full bg-white pl-[3.25rem]')}
          aria-invalid={errorMsg ? 'true' : 'false'}
          aria-describedby={errorMsg ? errorId : `${inputId}-hint`}
          name="nickname"
          value={nickname}
          onChange={(e) => {
            setNickname(e.target.value);
            setServerError(null);
          }}
          onBlur={() => nickname && setTouched(true)}
          onFocus={(e) => revealOnFocus(e.currentTarget.closest('form'))}
        />
        </div>
        {errorMsg ? (
          <p id={errorId} className="error-text" role="alert">
            {errorMsg}
          </p>
        ) : (
          <p id={`${inputId}-hint`} className={cx('hint', compact && 'text-center sm:text-left')}>
            No sign-up needed{compact ? ' · tap the avatar to change it' : '. Your name appears on leaderboards.'}
          </p>
        )}
      </div>
      {inline && (
        <button type="submit" className="btn btn-primary btn-lg mt-3 hidden w-full sm:mt-0 sm:inline-flex sm:w-auto sm:px-8" disabled={isSubmitting}>
          <Play size={17} fill="currentColor" aria-hidden="true" />
          {isSubmitting ? 'Saving…' : submitLabel}
        </button>
      )}
      </div>
      {showAvatars && (
        <div id={`${idPrefix}-avatars`}>
          <PlayerAvatarSelector value={avatar} onChange={setAvatar} name={`${idPrefix}-avatar`} />
        </div>
      )}
      <button type="submit" className={cx('btn btn-primary btn-lg w-full', inline && 'sm:hidden')} disabled={isSubmitting}>
        <Play size={17} fill="currentColor" aria-hidden="true" />
        {isSubmitting ? 'Saving…' : submitLabel}
      </button>
    </form>
  );
}
