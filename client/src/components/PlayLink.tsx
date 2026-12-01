import { Link, type LinkProps } from 'react-router';
import { enterGameFullscreen } from '../games/fullscreen';
import { getCachedPlayAccess } from '../hooks/usePlayAccess';

/**
 * Link to the game player that switches the page to full screen on the same tap
 * (browsers require a user gesture), then opens /play/:slug.
 */
export function PlayLink({
  game,
  onClick,
  ...props
}: Omit<LinkProps, 'to'> & { game: { slug: string; orientation?: string } }) {
  return (
    <Link
      {...props}
      to={`/play/${game.slug}`}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        // Café-only and not at the café: the player shows the unlock screen, so stay out of full screen.
        if (getCachedPlayAccess()?.allowed === false) return;
        enterGameFullscreen(game.orientation);
      }}
    />
  );
}
