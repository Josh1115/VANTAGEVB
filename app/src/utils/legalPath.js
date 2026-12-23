// Which legal page a web address points to: 'terms', 'privacy', or null.
export function legalPageFor(pathname) {
  const path = String(pathname ?? '').replace(/\/+$/, '').toLowerCase();
  return path === '/terms' ? 'terms' : path === '/privacy' ? 'privacy' : null;
}
