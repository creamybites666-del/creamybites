import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { LogoFull } from '../components/Brand';

/** Shown when a route fails to render or a lazy chunk cannot be loaded (e.g. after a deploy). */
export function RouteError() {
  const error = useRouteError();
  const chunkFailed = error instanceof Error && /dynamically imported module|Loading chunk|Failed to fetch/i.test(error.message);
  const notFound = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-cream p-6 text-center">
      <LogoFull className="w-32" eager />
      <h1 className="text-2xl font-semibold">{notFound ? 'Page not found' : 'Something went a little crumbly'}</h1>
      <p className="max-w-sm text-muted">
        {chunkFailed ? 'A newer version of Creamy Bites is available. Please reload the page.' : 'Please try again in a moment.'}
      </p>
      <div className="flex gap-2">
        <button type="button" className="btn btn-primary btn-lg" onClick={() => window.location.reload()}>
          Reload
        </button>
        <Link to="/" className="btn btn-secondary btn-lg" reloadDocument>
          Home
        </Link>
      </div>
    </div>
  );
}
