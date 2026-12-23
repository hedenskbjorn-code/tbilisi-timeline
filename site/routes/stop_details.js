// Shared reader for route stops. Load a register shard only when the visitor opens it.
(() => {
  const labels = {
    ru: ["Полное описание", "Закрыть", "Паспорт реестра", "Источники", "Загрузка…", "Паспорт не загрузился. Попробовать снова", "Технический паспорт реестра"],
    en: ["Full description", "Close", "Register record", "Sources", "Loading…", "Could not load the record. Try again", "Original register passport"],
    ka: ["სრული აღწერა", "დახურვა", "ძეგლის პასპორტი", "წყაროები", "იტვირთება…", "პასპორტი ვერ ჩაიტვირთა. ხელახლა ცდა", "რეესტრის ტექნიკური პასპორტი"],
  };
  const shards = new Map();
  let catalog;
  async function museumRecord(id) {
    catalog ||= fetch("../data/catalog.json").then(r => {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    }).catch(error => { catalog = null; throw error; });
    return Number(/^cat:reg:([0-9]+)$/.exec((await catalog).by_ref["mu:" + id])?.[1]);
  }
  function passport(id) {
    const bucket = id % 16;
    if (!shards.has(bucket)) {
      shards.set(bucket, fetch("../data/passports/" + bucket + ".json").then(r => {
        if (!r.ok) throw new Error(r.status);
        return r.json();
      }).catch(error => { shards.delete(bucket); throw error; }));
    }
    return shards.get(bucket).then(data => data[id]);
  }

  function add(to, tag, value) {
    const node = document.createElement(tag);
    node.textContent = value || "";
    to.appendChild(node);
    return node;
  }

  window.addStopDetails = (links, stop, lang, detail = stop, museum = false) => {
    const L = labels[lang] || labels.en;
    const text = v => typeof v === "object" && v ? v[lang] || v.en || v.ka || v.ru : v;
    const button = add(links, "button", L[0]);
    button.type = "button";
    button.className = "stop-details";
    button.setAttribute("aria-haspopup", "dialog");
    button.addEventListener("click", event => {
      event.stopPropagation();
      const modal = add(document.body, "dialog");
      modal.className = "stop-reader";
      modal.setAttribute("aria-labelledby", "stop-title");
      const head = add(modal, "header");
      add(head, "h2", text(stop.name)).id = "stop-title";
      const close = add(head, "button", "×");
      close.setAttribute("aria-label", L[1]);
      close.onclick = () => modal.close();
      modal.addEventListener("close", () => modal.remove(), { once: true });
      modal.onclick = e => {
        const rect = modal.getBoundingClientRect();
        if (e.target === modal && (e.clientX < rect.left || e.clientX > rect.right ||
          e.clientY < rect.top || e.clientY > rect.bottom)) modal.close();
      };
      const body = add(modal, "section");
      const meta = links.parentElement.querySelector(".meta");
      if (meta) add(body, "small", Array.from(meta.children, n => n.textContent).join(" · "));
      const shown = new Set();
      for (const value of [stop.address, detail.desc, detail.detail, detail.notes_public]) {
        const line = text(value);
        if (line && !shown.has(line)) { add(body, "p", line); shown.add(line); }
      }
      const now = links.parentElement.querySelector(".now");
      if (now) add(body, "p", now.textContent);
      let id = Number(detail.rid || stop.rid || stop.reg_id);
      const slot = add(body, "div");
      const sources = [...(detail.sources || stop.src || []), ...(stop.wp && Array.isArray(stop.wp) ? stop.wp : [])];
      if (detail.detailSource) sources.push(detail.detailSource);
      if (id && !sources.some((x) => String(typeof x === "string" ? x : x.url || x.u || "").includes("memkvidreoba.gov.ge"))) sources.push("https://memkvidreoba.gov.ge/immovable-monument/" + id);
      const seen = new Set();
      for (const item of sources) {
        const url = typeof item === "string" ? (/^https?:\/\//i.test(item) ? item : "") : (item.url || item.u || "");
        const lbl = typeof item === "string" ? item : (text(item.label) || text(item));
        const key = url || lbl;
        if (!key || seen.has(key)) continue;
        if (!seen.size) add(body, "h3", L[3]);
        seen.add(key);
        if (/^https?:\/\//i.test(url)) {
          const a = add(body, "a", lbl || new URL(url).hostname + (item.l ? " (" + item.l + ")" : ""));
          a.href = url;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
        } else {
          add(body, "div", lbl);
        }
      }
      modal.showModal();
      if (!id && !museum) return;
      async function render() {
        slot.textContent = L[4];
        try {
          if (!id && museum) id = await museumRecord(stop.id);
          if (!Number.isInteger(id) || id <= 0) { slot.textContent = ""; return; }
          const p = await passport(id);
          if (!slot.isConnected) return;
          slot.textContent = "";
          const content = p?.[{ru:"r",en:"e",ka:"d"}[lang]] || p?.d;
          if (!content || shown.has(content)) return;
          const record = add(add(slot, "h3"), "a", L[2] + " №" + id);
          record.href = "https://memkvidreoba.gov.ge/immovable-monument/" + id;
          record.target = "_blank";
          record.rel = "noopener";
          add(slot, "p", content).className = "stop-passport";
          const tech = p?.[{ru:"tr",en:"te",ka:"td"}[lang]] || p?.td;
          if (tech && tech !== content) {
            const det = add(slot, "details");
            det.className = "stop-passport-tech";
            add(det, "summary", L[6]);
            add(det, "p", tech).className = "stop-passport-orig";
          }
        } catch {
          slot.textContent = "";
          add(slot, "button", L[5]).onclick = render;
        }
      }
      render();
    });
  };
})();
