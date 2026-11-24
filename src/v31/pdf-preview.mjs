// Keep the full sheet stack scrollable while allocating pixels only near the viewport.
export async function renderPdfPreview(pdf, pages, signal, onError) {
  const rendered = new Map();
  let observer;
  let closed = false;

  function forget(canvas) {
    const entry = rendered.get(canvas);
    if (!entry) return;
    rendered.delete(canvas);
    entry.task?.cancel();
    canvas.width = 0;
    canvas.height = 0;
  }

  function close() {
    if (closed) return;
    closed = true;
    signal.removeEventListener('abort', close);
    observer?.disconnect();
    for (const canvas of rendered.keys()) forget(canvas);
    void pdf.destroy().catch(() => {});
  }

  function fail(error) {
    if (closed || signal.aborted) return;
    close();
    pages.replaceChildren();
    onError(error);
  }

  if (signal.aborted) { close(); return; }
  signal.addEventListener('abort', close, {once:true});
  try {
    const first = await pdf.getPage(1);
    if (closed) return;
    const {width, height} = first.getViewport({scale:1.25});
    observer = new IntersectionObserver((changes) => {
      for (const {target:canvas, isIntersecting} of changes) {
        if (!isIntersecting) forget(canvas);
        else if (!rendered.has(canvas)) void draw(canvas);
      }
    }, {root:pages, rootMargin:'650px 0px'});

    async function draw(canvas) {
      const entry = {};
      rendered.set(canvas, entry);
      try {
        const index = Number(canvas.dataset.sheet);
        const page = index === 1 ? first : await pdf.getPage(index);
        if (closed || rendered.get(canvas) !== entry) return;
        const viewport = page.getViewport({scale:1.25});
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        entry.task = page.render({canvas, canvasContext:canvas.getContext('2d'), viewport});
        await entry.task.promise;
      } catch (error) {
        if (rendered.get(canvas) === entry) fail(error);
      }
    }

    for (let index = 1; index <= pdf.numPages; index += 1) {
      const canvas = document.createElement('canvas');
      canvas.dataset.sheet = String(index);
      canvas.width = 0;
      canvas.height = 0;
      canvas.style.aspectRatio = `${Math.ceil(width)} / ${Math.ceil(height)}`;
      canvas.style.background = 'white';
      canvas.setAttribute('aria-label', `Sheet ${index} of ${pdf.numPages}`);
      pages.append(canvas);
      observer.observe(canvas);
    }
  } catch (error) {
    fail(error);
  }
}
