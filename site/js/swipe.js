// Touch/pen horizontal swipe navigation and full-res Wikimedia URL helper for photo & view modals.
export function bigSrc(f) {
  const u = (f && f.thumb) || "";
  return /wikimedia\.org\//.test(u) ? u.replace(/\/(\d+)px-([^/]+)$/, (m, w, n) => (+w < 1280 ? "/1280px-" + n : m)) : u;
}

export function attachSwipe(wrap, onStep) {
  if (!wrap) return;
  let sw = null, swiped = false;
  wrap.addEventListener("pointerdown", (e) => {
    swiped = false;
    sw = (e.pointerType === "touch" || e.pointerType === "pen") && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
  });
  wrap.addEventListener("pointerup", (e) => {
    if (!sw || sw.id !== e.pointerId) return;
    const dx = e.clientX - sw.x, dy = e.clientY - sw.y;
    sw = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
      swiped = true;
      onStep(dx < 0 ? 1 : -1);
    }
  });
  wrap.addEventListener("pointercancel", () => { sw = null; });
  wrap.addEventListener("click", (e) => {
    if (swiped) {
      swiped = false;
      e.preventDefault();
      e.stopPropagation();
    }
  }, true);
}
