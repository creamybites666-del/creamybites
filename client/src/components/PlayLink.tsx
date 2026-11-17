import { Link, type LinkProps } from 'react-router';
import { enterGameFullscreen } from '../games/fullscreen';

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
        enterGameFullscreen(game.orientation);
      }}
    />
  );
}
