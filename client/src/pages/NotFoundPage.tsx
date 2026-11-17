import { Link } from 'react-router';
import { EmptyState } from '../components/States';
import { useDocumentTitle } from '../hooks/useDom';

export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <div className="page-container py-10">
      <EmptyState
        icon="🍪"
        title="This page got eaten"
        message="We couldn't find what you were looking for."
        action={
          <Link to="/games" className="btn btn-primary btn-lg">
            Browse games
          </Link>
        }
      />
    </div>
  );
}
