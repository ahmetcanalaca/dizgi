import { text } from './i18n.mjs';

const minZoom = 0.45;
const maxZoom = 4;
const maxCanvases = 5;
const pixelBudget = 4_000_000;

export function attachPreview(save, reportError) {
  const byId = id => document.getElementById(id);
  const area = byId('paper-area');
  const stack = byId('pdf-pages');
  const empty = byId('empty-paper');
  const count = byId('page-count');
  const zoomIn = byId('zoom-in');
  const zoomOut = byId('zoom-out');
  const zoomFit = byId('zoom-fit');
  const scaleLabel = byId('pdf-scale');
  const download = byId('download');
  const label = byId('preview-label');
  let doc;
  let zoom = 1;
  let scale = 1;
  let stale = false;
  let frame = 0;
  let settle;
  let drawing;
  let pinch;

  function updateControls() {
    count.value = doc ? `${doc.pageNumber} / ${doc.pages.length}` : '—';
    zoomIn.disabled = !doc || zoom >= maxZoom;
    zoomOut.disabled = !doc || zoom <= minZoom;
    zoomFit.disabled = download.disabled = !doc;
    scaleLabel.hidden = !doc;
    scaleLabel.value = `${Math.round(scale * 100)}%`;
    if (!doc) text(label, 'Çıktı bekleniyor', 'Awaiting output');
    else if (stale) text(label, 'Önceki çıktı · kaynak değişti', 'Previous output · source changed');
    else text(label, doc.name, doc.name);
  }

  function setSize(sheet) {
    sheet.element.style.width = `${sheet.natural.width * scale}px`;
    sheet.element.style.height = `${sheet.natural.height * scale}px`;
  }

  function pageAt(top) {
    const pages = doc.pages;
    let low = 0, high = pages.length - 1;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const page = pages[mid].element;
      if (page.offsetTop + page.offsetHeight < top) low = mid + 1;
      else high = mid;
    }
    return low;
  }

  function keepPoint(x, y, update) {
    const areaBounds = area.getBoundingClientRect();
    const element = doc.pages[pageAt(area.scrollTop + y - areaBounds.top)].element;
    const before = element.getBoundingClientRect();
    const dx = (x - before.left) / Math.max(before.width, 1);
    const dy = (y - before.top) / Math.max(before.height, 1);
    update();
    const after = element.getBoundingClientRect();
    area.scrollLeft += after.left + dx * after.width - x;
    area.scrollTop += after.top + dy * after.height - y;
  }

  function cancelDraw() {
    if (!drawing) return;
    drawing.cancelled = true;
    drawing.task?.cancel();
  }

  function layout() {
    if (!doc || !area.clientWidth || !area.clientHeight) return;
    const css = getComputedStyle(area);
    const width = Math.max(100, area.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight));
    const height = Math.max(100, area.clientHeight - parseFloat(css.paddingTop) - parseFloat(css.paddingBottom));
    const natural = doc.pages[0].natural;
    const fit = zoomFit.value === 'width' ? width / natural.width : Math.min(width / natural.width, height / natural.height);
    scale = Math.min(2, fit) * zoom;
    for (const sheet of doc.pages) setSize(sheet);
    updateControls();
  }

  function changeZoom(next, x, y) {
    if (!doc || !area.clientWidth || !area.clientHeight) return;
    const goal = Math.max(minZoom, Math.min(maxZoom, next));
    if (goal === zoom) return;
    const bounds = area.getBoundingClientRect();
    keepPoint(x ?? bounds.left + area.clientWidth / 2, y ?? bounds.top + area.clientHeight / 2, () => {
      zoom = goal;
      layout();
    });
    cancelDraw();
    clearTimeout(settle);
    settle = setTimeout(() => { settle = undefined; refresh(); }, 120);
    refresh();
  }

  function removeCanvas(sheet) {
    if (!sheet.canvas) return;
    sheet.canvas.width = sheet.canvas.height = 0;
    sheet.canvas.remove();
    sheet.canvas = undefined;
  }

  function refresh() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!doc || !area.clientHeight || !area.clientWidth) return;
      const middle = area.scrollTop + area.clientHeight / 2;
      const active = pageAt(middle);
      if (doc.pageNumber !== active + 1) {
        doc.pageNumber = active + 1;
        count.value = `${doc.pageNumber} / ${doc.pages.length}`;
      }
      const first = pageAt(Math.max(0, area.scrollTop - area.clientHeight * 0.25));
      const last = pageAt(area.scrollTop + area.clientHeight * 1.25);
      const wanted = doc.pages.slice(first, last + 1)
        .sort((a, b) => Math.abs(a.number - active - 1) - Math.abs(b.number - active - 1))
        .slice(0, maxCanvases);
      for (const sheet of doc.rendered) {
        if (!wanted.includes(sheet)) {
          removeCanvas(sheet);
          doc.rendered.delete(sheet);
        }
      }
      if (drawing && !wanted.includes(drawing.sheet)) cancelDraw();
      if (drawing || settle) return;
      const dpr = Math.min(devicePixelRatio, 3);
      const requested = wanted.find(sheet => {
        const key = `${scale}:${dpr}`;
        return sheet.failed !== key && (!sheet.canvas || sheet.rendered !== key);
      });
      if (requested) void render(doc, requested, scale, dpr);
    });
  }

  async function render(owner, sheet, requestedScale, dpr) {
    const job = drawing = { sheet };
    const key = `${requestedScale}:${dpr}`;
    let canvas;
    try {
      const page = await owner.pdf.getPage(sheet.number);
      if (job.cancelled || doc !== owner) return;
      const natural = page.getViewport({ scale: 1 });
      if (sheet.natural.width !== natural.width || sheet.natural.height !== natural.height) {
        const bounds = area.getBoundingClientRect();
        keepPoint(bounds.left + area.clientWidth / 2, bounds.top + area.clientHeight / 2, () => {
          sheet.natural = natural;
          setSize(sheet);
        });
      }
      const viewport = page.getViewport({ scale: requestedScale });
      const density = Math.min(dpr, Math.sqrt(pixelBudget / (viewport.width * viewport.height)));
      canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width * density);
      canvas.height = Math.ceil(viewport.height * density);
      canvas.setAttribute('aria-hidden', 'true');
      job.task = page.render({ canvas, viewport, transform: [density, 0, 0, density, 0, 0] });
      await job.task.promise;
      if (job.cancelled || doc !== owner) return;
      removeCanvas(sheet);
      sheet.element.append(canvas);
      sheet.canvas = canvas;
      sheet.rendered = key;
      owner.rendered.add(sheet);
    } catch (error) {
      if (!job.cancelled && doc === owner && error.name !== 'RenderingCancelledException') {
        sheet.failed = key;
        reportError('PDF sayfası görüntülenemedi; çıktı indirilebilir.', 'Could not render the PDF page; the PDF can still be downloaded.');
      }
    } finally {
      if (canvas && sheet.canvas !== canvas) canvas.width = canvas.height = 0;
      if (drawing === job) drawing = undefined;
      refresh();
    }
  }

  function clear() {
    cancelDraw();
    clearTimeout(settle);
    settle = undefined;
    pinch = undefined;
    const old = doc;
    doc = undefined;
    if (old) for (const sheet of old.rendered) removeCanvas(sheet);
    stack.replaceChildren();
    stack.hidden = true;
    empty.hidden = false;
    updateControls();
    if (old) void old.task.destroy().catch(error => console.warn('Dizgi could not close the PDF worker:', error));
  }

  function pinchInfo(touches) {
    const a = touches[0], b = touches[1];
    return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2, distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
  }

  area.addEventListener('scroll', refresh, { passive: true });
  area.addEventListener('wheel', event => {
    if (!doc || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? area.clientHeight : 1);
    changeZoom(zoom * Math.exp(Math.max(-0.4, Math.min(0.4, -delta * 0.004))), event.clientX, event.clientY);
  }, { passive: false });
  area.addEventListener('touchstart', event => {
    if (doc && event.touches.length === 2) pinch = pinchInfo(event.touches);
  }, { passive: true });
  area.addEventListener('touchmove', event => {
    if (!doc || event.touches.length !== 2) return;
    const next = pinchInfo(event.touches);
    if (pinch?.distance > 0) {
      event.preventDefault();
      changeZoom(zoom * (next.distance / pinch.distance), next.x, next.y);
    }
    pinch = next;
  }, { passive: false });
  for (const event of ['touchend', 'touchcancel']) area.addEventListener(event, () => { pinch = undefined; }, { passive: true });
  zoomIn.addEventListener('click', () => changeZoom(zoom * 1.2));
  zoomOut.addEventListener('click', () => changeZoom(zoom / 1.2));
  zoomFit.addEventListener('change', () => {
    if (!doc) return;
    const bounds = area.getBoundingClientRect();
    keepPoint(bounds.left + area.clientWidth / 2, bounds.top + area.clientHeight / 2, () => { zoom = 1; layout(); });
    cancelDraw();
    refresh();
  });
  download.addEventListener('click', () => { if (doc) save(doc.blob, doc.name); });
  new ResizeObserver(() => {
    if (!doc || !area.clientWidth || !area.clientHeight) return;
    const bounds = area.getBoundingClientRect();
    if (doc.pages[0].element.offsetHeight > 0 && doc.layoutReady) {
      keepPoint(bounds.left + area.clientWidth / 2, bounds.top + area.clientHeight / 2, layout);
    } else {
      layout();
      doc.layoutReady = true;
    }
    refresh();
  }).observe(area);
  updateControls();

  return {
    clear,
    setStale(value) {
      stale = value;
      updateControls();
    },
    async load(bytes, name, signal) {
      const root = new URL('./pdf/', import.meta.url);
      const renderer = await import('./pdf/pdf.mjs');
      signal.throwIfAborted();
      renderer.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.mjs', root).href;
      const task = renderer.getDocument({
        data: bytes.slice(), isEvalSupported: false, enableXfa: false,
        cMapUrl: new URL('cmaps/', root).href,
        cMapPacked: true,
        standardFontDataUrl: new URL('standard_fonts/', root).href,
        wasmUrl: new URL('wasm/', root).href,
      });
      let pdf, natural;
      try {
        pdf = await task.promise;
        natural = (await pdf.getPage(1)).getViewport({ scale: 1 });
        signal.throwIfAborted();
      } catch (error) {
        await task.destroy();
        throw error;
      }
      clear();
      const pages = [];
      const fragment = document.createDocumentFragment();
      for (let number = 1; number <= pdf.numPages; number++) {
        const element = document.createElement('div');
        element.className = 'pdf-sheet';
        element.dataset.page = String(number);
        element.setAttribute('role', 'img');
        element.setAttribute('aria-label', `PDF ${number} / ${pdf.numPages}`);
        fragment.append(element);
        pages.push({ number, element, natural });
      }
      doc = { task, pdf, name, pages, pageNumber: 1, rendered: new Set(), blob: new Blob([bytes], { type: 'application/pdf' }) };
      zoom = scale = 1;
      stack.append(fragment);
      stack.hidden = false;
      empty.hidden = true;
      area.scrollTo(0, 0);
      layout();
      doc.layoutReady = Boolean(area.clientWidth && area.clientHeight);
      updateControls();
      refresh();
    },
  };
}
