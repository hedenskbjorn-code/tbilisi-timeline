// Photo source labels and fullscreen lightbox viewer for object cards.
export const MAX_PHOTOS = 4;

export function photoSrc(f, full) {
  const pg = String((f && f.page) || "");
  if (/commons\.wikimedia\.org/.test(pg)) return full ? "Wikimedia Commons" : "Commons";
  if (/nplg\.gov\.ge/.test(pg)) return "Iverieli";
  try { return new URL(pg).hostname.replace(/^www\./, ""); } catch (e) { return "?"; }
}

export function initPhotoBox({ $, t, attachSwipe, bigSrc }) {
  let pbList = [], pbIdx = 0, pbAlt = "", pbFocus = null;

  function showPhoto() {
    const f = pbList[pbIdx], img = $("pbImg"), big = bigSrc(f), L = t();
    img.alt = pbAlt;
    img.src = f.thumb;
    if (big !== f.thumb) {
      const im = new Image();
      im.onload = () => { if (pbList[pbIdx] === f) img.src = big; };
      im.src = big;
    }
    const many = pbList.length > 1;
    $("pbPrev").hidden = $("pbNext").hidden = !many;
    $("pbPrev").setAttribute("aria-label", L.viewPrev);
    $("pbPrev").title = L.viewPrev;
    $("pbNext").setAttribute("aria-label", L.viewNext);
    $("pbNext").title = L.viewNext;
    $("photoModal").setAttribute("aria-label", pbAlt);
    const l1 = document.createElement("div"), l2 = document.createElement("div");
    l1.textContent = [pbAlt, many ? (pbIdx + 1) + " / " + pbList.length : ""].filter(Boolean).join(" · ");
    l2.appendChild(document.createTextNode([f.author || "?", f.license || ""].filter(Boolean).join(" · ") + " · "));
    const a = document.createElement("a");
    a.href = f.page;
    a.target = "_blank";
    a.rel = "noopener";
    a.textContent = photoSrc(f, true);
    l2.appendChild(a);
    $("pbCap").replaceChildren(l1, l2);
  }

  function openPhotoBox(list, i, alt, from) {
    if ($("photoModal").hidden) pbFocus = from || document.activeElement;
    pbList = list;
    pbIdx = i;
    pbAlt = alt || "";
    showPhoto();
    $("photoModal").hidden = false;
    $("pbClose").focus();
  }

  function closePhotoBox() {
    if ($("photoModal").hidden) return;
    $("photoModal").hidden = true;
    $("pbImg").removeAttribute("src");
    if (pbFocus && pbFocus.isConnected) pbFocus.focus();
    pbFocus = null;
  }

  function stepPhoto(d) {
    const n = pbList.length;
    if (n < 2) return;
    pbIdx = (pbIdx + d + n) % n;
    showPhoto();
  }

  function zoomable(a, items, i, alt) {
    a.addEventListener("click", (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
      e.preventDefault();
      openPhotoBox(items, i, alt, a);
    });
  }

  $("pbClose").addEventListener("click", closePhotoBox);
  $("photoModal").addEventListener("click", (e) => {
    if (e.target === $("photoModal") || e.target === $("pbImg").parentNode) closePhotoBox();
  });
  $("pbPrev").addEventListener("click", () => stepPhoto(-1));
  $("pbNext").addEventListener("click", () => stepPhoto(1));
  document.addEventListener("keydown", (e) => {
    if ($("photoModal").hidden) return;
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePhotoBox(); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); stepPhoto(-1); }
    else if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); stepPhoto(1); }
  }, true);
  attachSwipe($("pbImg").parentNode, stepPhoto);

  return { openPhotoBox, closePhotoBox, zoomable };
}
