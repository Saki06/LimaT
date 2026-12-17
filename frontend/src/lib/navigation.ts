export function updateNavigation(update: (url: URL) => void, replace = false) {
  const url = new URL(window.location.href);
  update(url);
  const next = url.pathname + url.search + url.hash;
  if (next === window.location.pathname + window.location.search + window.location.hash) return;
  if (replace) window.history.replaceState(null, '', next);
  else window.history.pushState(null, '', next);
}

export function workspaceHref(role: string) {
  const url = new URL(window.location.href);
  url.pathname = '/';
  url.searchParams.set('portal', role);
  url.searchParams.delete('view');
  url.searchParams.delete('landing');
  url.searchParams.delete('auth');
  url.searchParams.delete('authTab');
  url.searchParams.delete('authRole');
  return url.pathname + url.search + url.hash;
}
