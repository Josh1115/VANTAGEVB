// Back arrow: return to the page the user actually came from (like the
// browser back button). Only when there's no in-app history — the page was
// opened directly or the app was reopened on it — fall back to `fallback`.
// React Router stores the history position in window.history.state.idx.
export function goBack(navigate, fallback, state = typeof window !== 'undefined' ? window.history.state : null) {
  if ((state?.idx ?? 0) > 0) navigate(-1);
  else navigate(fallback || '/', { replace: true });
}
