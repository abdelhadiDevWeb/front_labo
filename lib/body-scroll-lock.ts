/**
 * Shared, reference-counted body scroll lock for stacked overlays.
 *
 * Several overlays can be open at the same time (e.g. the fiche technique viewer
 * renders a DashboardModal, or opens on top of another modal). Each one saving
 * and restoring `body.style.overflow` on its own breaks when they close out of
 * order: one of them restores "hidden" and the page can no longer scroll.
 * Only the first lock saves the original value; only the last release restores it.
 */
let lockCount = 0;
let savedOverflow = "";

export function lockBodyScroll(): () => void {
  if (typeof document === "undefined") return () => {};

  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  lockCount += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      document.body.style.overflow = savedOverflow;
    }
  };
}
