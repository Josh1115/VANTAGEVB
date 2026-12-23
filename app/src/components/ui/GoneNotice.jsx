import { useNavigate } from 'react-router-dom';
import { Button } from './Button';
import { EmptyState } from './EmptyState';

// Shown when a link points to something that was deleted, e.g. what="Player".
export function GoneNotice({ what, backTo, backLabel }) {
  const navigate = useNavigate();
  return (
    <EmptyState
      icon="🏐"
      title={`${what} not found`}
      description={`This ${what.toLowerCase()} may have been deleted.`}
      action={<Button onClick={() => navigate(backTo, { replace: true })}>{backLabel}</Button>}
    />
  );
}
