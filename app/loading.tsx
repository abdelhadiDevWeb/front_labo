/**
 * Keep the root Suspense fallback empty.
 * A full AppLoadingScreen here trapped users on /login (and other public
 * routes) after logout while the page chunk compiled — looking like an
 * endless "load". Route groups that need a spinner use their own loading.tsx
 * or client gates (dashboard layouts, /home).
 */
export default function RootLoading() {
  return null;
}
