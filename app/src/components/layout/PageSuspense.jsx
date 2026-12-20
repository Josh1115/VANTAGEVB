import { Suspense } from 'react';
import { Spinner } from '../ui/Spinner';

function PageFallback() {
  return (
    <div className="flex items-center justify-center h-48">
      <Spinner />
    </div>
  );
}

export function S({ children }) {
  return <Suspense fallback={<PageFallback />}>{children}</Suspense>;
}
