/* Manejo del informe: reconocer botones, abrir filtros y escoger opciones.
   Solo toca filtros y botones de navegación; el informe es de consulta. */
globalThis.__bi = globalThis.__bi || (() => {
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const limpio = t => String(t || '').replace(/\s+/g, ' ').trim();
  const texto = e => limpio(e.innerText || e.textContent);
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const BOTON = 'button,a,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=option]';
  const VISUAL = 'visual-container,.visualContainer';
  const TABLA = '[role=grid],[role=treegrid],[role=table]';
  const DE_FILTRO = '.slicer-container,.slicer-dropdown-popup,.slicer-dropdown-menu,[role=listbox]';

  /* En qué marco de la página está esto: el informe va dentro de otros */
  function ruta(){
    const p = []; let w = window;
    while (w !== w.parent) { const a = w.parent; let i = 0; while (i < a.length && a[i] !== w) i++; p.unshift(i); w = a; }
    return p.join('/');
  }
  /* Espera a que la página lleve un rato sin cambiar */
  function quieta(calma = 1200, tope = 12000){
    return new Promise(listo => {
      let t;
      const fin = () => { ob.disconnect(); clearTimeout(t); clearTimeout(max); listo(); };
      const ob = new MutationObserver(() => { clearTimeout(t); t = setTimeout(fin, calma); });
      ob.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
      const max = setTimeout(fin, tope); t = setTimeout(fin, calma);
    });
  }
  function tocar(e, ctrlKey = false, x, y){
    const r = e.getBoundingClientRect();
    const o = { bubbles: true, cancelable: true, composed: true, view: window, button: 0, detail: 1, ctrlKey,
      clientX: x === undefined ? r.left + r.width / 2 : x, clientY: y === undefined ? r.top + r.height / 2 : y };
    const p = { ...o, pointerId: 1, pointerType: 'mouse', isPrimary: true };
    e.dispatchEvent(new PointerEvent('pointerdown', { ...p, buttons: 1 })); e.dispatchEvent(new MouseEvent('mousedown', { ...o, buttons: 1 }));
    e.dispatchEvent(new PointerEvent('pointerup', p)); e.dispatchEvent(new MouseEvent('mouseup', o)); e.dispatchEvent(new MouseEvent('click', o));
  }

  /* ── Botones ── */
  const nombre = e => limpio(e.getAttribute('aria-label') || e.getAttribute('title') || texto(e)).slice(0, 80);
  function lienzo(){
    const v = [...document.querySelectorAll(VISUAL)].filter(visible).map(e => e.getBoundingClientRect());
    if (!v.length) return { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const x = Math.min(...v.map(r => r.left)), y = Math.min(...v.map(r => r.top));
    return { x, y, w: Math.max(...v.map(r => r.right)) - x, h: Math.max(...v.map(r => r.bottom)) - y };
  }
  const centro = (e, L) => { const r = e.getBoundingClientRect(); return { x: (r.left + r.width / 2 - L.x) / L.w, y: (r.top + r.height / 2 - L.y) / L.h }; };
  function describir(ev){
    const o = ev.target.nodeType === 1 ? ev.target : ev.target.parentElement;
    if (!o || o.closest(DE_FILTRO) || o.closest(TABLA + ',[role=combobox],[role=menu]')) return null;
    const e = o.closest(BOTON) || o.closest(VISUAL); if (!e) return null;
    /* Un clic en el fondo solo para cerrar la lista de un filtro no es un paso */
    if (!o.closest(BOTON) && [...document.querySelectorAll('.slicer-dropdown-popup')].some(visible)) return null;
    const r = e.getBoundingClientRect(), c = centro(e, lienzo());
    /* «Expandir un nivel»: solo sirve después de poner los filtros */
    const tarde = /expand|jerarqu|hierarch|nivel|drill/i.test(nombre(e));
    return { tarde, tag: e.tagName.toLowerCase(), rol: e.getAttribute('role') || '', nom: nombre(e), x: c.x, y: c.y,
      px: (ev.clientX - r.left) / r.width, py: (ev.clientY - r.top) / r.height };
  }
  function buscar(d){
    const L = lienzo();
    const c = [...document.querySelectorAll(d.tag)].filter(e => (e.getAttribute('role') || '') === d.rol && visible(e) && nombre(e) === d.nom)
      .map(e => { const p = centro(e, L); return { e, d: Math.hypot(p.x - d.x, p.y - d.y) }; }).sort((a, b) => a.d - b.d)[0];
    return c && (c.d < (d.nom ? 0.35 : 0.04)) ? c.e : null;
  }
  function paso(d){
    const e = buscar(d); if (!e) return false;
    const r = e.getBoundingClientRect(), x = r.left + r.width * d.px, y = r.top + r.height * d.py, a = document.elementFromPoint(x, y);
    tocar(a && e.contains(a) ? a : e, false, x, y); return true;
  }

  /* ── Niveles que se abren con el «+» ──
     Se aprende del clic de la persona: en qué fila y en qué punto fue. */
  const sinOculto = e => { const c = e.cloneNode(true); c.querySelectorAll('.visually-hidden').forEach(x => x.remove()); return limpio(c.textContent); };
  const cuantas = () => Math.max(0, ...[...document.querySelectorAll(TABLA)].filter(visible).map(g => Math.max(+g.getAttribute('aria-rowcount') || 0, g.querySelectorAll('[role=row]').length)));
  const primera = f => [...f.querySelectorAll('[role=rowheader],[role=gridcell],[role=cell]')].find(c => !c.classList.contains('prefix-cell') && sinOculto(c));
  function describirFila(ev){
    const o = ev.target.nodeType === 1 ? ev.target : ev.target.parentElement, f = o && o.closest('[role=row]');
    if (!f || !f.closest(TABLA)) return null;
    const c = primera(f); if (!c) return null;
    const camino = []; for (let e = o; e !== f; e = e.parentElement) camino.unshift([...e.parentElement.children].indexOf(e));
    const r = o.getBoundingClientRect();
    return { fila: sinOculto(c), ix: +f.getAttribute('aria-rowindex') || 0, camino, tag: o.tagName.toLowerCase(), cls: String(o.getAttribute('class') || '').trim().split(/\s+/)[0] || '',
      px: (ev.clientX - r.left) / (r.width || 1), py: (ev.clientY - r.top) / (r.height || 1) };
  }
  async function hastaQueCambie(antes, ms){ for (let i = 0; i < ms / 200; i++) { await espera(200); if (cuantas() !== antes) return cuantas() - antes; } return 0; }
  async function filaDe(d){
    const g = [...document.querySelectorAll(TABLA)].filter(visible).sort((a, b) => b.querySelectorAll('[role=row]').length - a.querySelectorAll('[role=row]').length)[0]; if (!g) return null;
    const s = [g, ...g.querySelectorAll('*')].find(e => e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 30 && getComputedStyle(e).overflowY !== 'visible');
    if (s && s.scrollTop) { s.scrollTop = 0; s.dispatchEvent(new Event('scroll')); await espera(400); }
    for (let i = 0; i < 60; i++) {
      /* La misma persona puede salir en dos niveles: manda la posición */
      const c = [...g.querySelectorAll('[role=row]')].filter(f => { const p = primera(f); return p && sinOculto(p) === d.fila; })
        .sort((a, b) => Math.abs((+a.getAttribute('aria-rowindex') || 0) - d.ix) - Math.abs((+b.getAttribute('aria-rowindex') || 0) - d.ix))[0];
      if (c || !s) return c || null;
      const de = s.scrollTop; s.scrollTop = de + s.clientHeight * 0.6; s.dispatchEvent(new Event('scroll')); await espera(400);
      if (Math.abs(s.scrollTop - de) < 1) return null;
    }
    return null;
  }
  async function desplegar(d){
    for (let n = 0; n < 3; n++) {
      const f = await filaDe(d); if (!f) { await espera(1500); continue; }
      let e = f; for (const i of d.camino) e = e && e.children[i];
      if (!e || e.tagName.toLowerCase() !== d.tag || (d.cls && !e.classList.contains(d.cls))) e = (d.cls && f.querySelector(d.tag + '.' + CSS.escape(d.cls))) || primera(f);
      const antes = cuantas(), r = e.getBoundingClientRect();
      tocar(e, false, r.left + r.width * d.px, r.top + r.height * d.py);
      const c = await hastaQueCambie(antes, 9000);
      if (c > 0) { await quieta(700, 8000); return true; }
      if (c < 0) await quieta(700, 8000);   // ya estaba abierto y se cerró: se abre en la otra vuelta
    }
    return false;
  }

  /* ── Filtros ── */
  const TODO = /^(todas|todos|all)$/i, VARIOS = /m[uú]ltiple|varias|varios/i, SEL_TODO = /^(seleccionar todo|select all)$/i;
  function filtros(){
    return [...document.querySelectorAll('.slicer-container')].filter(visible).map(e => {
      const h = e.querySelector('.slicer-header-text'), c = e.querySelector('.slicer-dropdown-menu,[role=combobox]'), v = e.querySelector('.slicer-restatement');
      return { t: h ? texto(h) : '', c, v: v ? texto(v) : c ? texto(c) : '' };
    }).filter(f => f.t && f.c);
  }
  const uno = t => filtros().find(f => f.t === t);
  const lista = c => {
    const id = c.getAttribute('aria-controls'), p = id && document.getElementById(id);
    if (p && visible(p)) return p.closest('.slicer-dropdown-popup') || p;
    return [...document.querySelectorAll('.slicer-dropdown-popup')].filter(visible).pop() || null;
  };
  async function abrir(f){
    for (let n = 0; n < 3; n++) {
      if (!lista(f.c)) tocar(f.c);
      for (let i = 0; i < 25; i++) { await espera(200); const p = lista(f.c); if (p && p.querySelector('[role=option]')) { await espera(300); return p; } }
    }
    return null;
  }
  async function cerrar(f){
    if (lista(f.c)) { tocar(f.c); await espera(400); }
    if (lista(f.c)) { (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, bubbles: true })); await espera(400); }
    if (lista(f.c)) { tocar(document.body); await espera(400); }
  }
  const opTexto = o => { const s = o.querySelector('.slicerText'); return limpio(o.getAttribute('title') || (s ? texto(s) : '') || o.getAttribute('aria-label') || texto(o)); };
  const opPuesta = o => o.getAttribute('aria-selected') === 'true' || o.getAttribute('aria-checked') === 'true';
  /* Las listas largas solo dibujan lo que cabe: hay que correrlas */
  async function recorrer(p, fn){
    const s = [...p.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 30 && getComputedStyle(e).overflowY !== 'visible')[0];
    if (s && s.scrollTop) { s.scrollTop = 0; s.dispatchEvent(new Event('scroll')); await espera(250); }
    for (let i = 0; i < 80; i++) {
      for (const o of p.querySelectorAll('[role=option]')) if (fn(o, opTexto(o))) return true;
      if (!s) return false;
      const de = s.scrollTop; s.scrollTop = de + s.clientHeight * 0.7; s.dispatchEvent(new Event('scroll'));
      if (Math.abs(s.scrollTop - de) < 1) return false;
      await espera(250);
    }
    return false;
  }
  async function opciones(p){ const m = {}; await recorrer(p, (o, t) => { if (t && !SEL_TODO.test(t)) m[t] = opPuesta(o); }); return m; }

  async function capturar(){
    const r = [];
    for (const f of filtros()) {
      if (TODO.test(f.v)) { r.push({ t: f.t, v: [] }); continue; }
      if (!VARIOS.test(f.v)) { r.push({ t: f.t, v: [f.v] }); continue; }
      const p = await abrir(f); if (!p) return { error: 'No pude abrir el filtro «' + f.t + '».' };
      const m = await opciones(p); await cerrar(f);
      const v = Object.keys(m).filter(k => m[k]);
      if (!v.length) return { error: 'No pude leer qué está marcado en «' + f.t + '».' };
      r.push({ t: f.t, v });
    }
    return { filtros: r };
  }
  const calza = (f, v) => !v.length ? TODO.test(f.v) : v.length === 1 ? f.v === v[0] : null;
  async function poner(t, v){
    let f = uno(t); if (!f) return { error: 'No encontré el filtro «' + t + '».' };
    if (calza(f, v)) return { ok: true };
    const p = await abrir(f); if (!p) return { error: 'No pude abrir el filtro «' + t + '».' };
    let bien = false, falta = [];
    for (let n = 0; n < 4 && !bien; n++) {
      const q = lista(f.c) || await abrir(uno(t)); if (!q) break;
      const m = await opciones(q);
      falta = v.filter(x => !(x in m)); if (falta.length) break;
      /* Primero lo que falta y luego lo que sobra: si se quita todo antes,
         el BI entiende «Todas» y consulta de más */
      const toca = [...v.filter(x => !m[x]), ...Object.keys(m).filter(x => m[x] && !v.includes(x))];
      if (!toca.length) { bien = true; break; }
      for (const cual of toca) {
        const l = lista(f.c) || await abrir(uno(t)); if (!l) break;
        await recorrer(l, (o, x) => { if (x !== cual) return false; tocar(o.querySelector('.slicerItemContainer') || o, true); return true; });
        await espera(400); await quieta(400, 6000);
        /* Con uno solo por escoger, marcarlo suele quitar los demás */
        f = uno(t) || f; if (calza(f, v)) break;
      }
    }
    await cerrar(uno(t) || f); await quieta(900);
    if (falta.length) return { falta };
    f = uno(t);
    return bien && f && (calza(f, v) || (v.length > 1 && VARIOS.test(f.v))) ? { ok: true } : { error: 'No pude dejar el filtro «' + t + '» como estaba.' };
  }
  const comoEstan = () => filtros().map(f => ({ t: f.t, v: f.v }));
  const cumple = L => L.every(({ t, v }) => { const f = uno(t); return f && (calza(f, v) || (v.length > 1 && VARIOS.test(f.v))); });
  return { ruta, quieta, describir, describirFila, cuantas, hastaQueCambie, desplegar, paso, capturar, poner, comoEstan, cumple };
})();
