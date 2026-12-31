/* Se ejecuta dentro del informe, en cada marco de la página. El tablero
   solo dibuja las filas y columnas que caben en pantalla, así que hay que
   correrlo por dentro e ir juntando lo que aparece. No toca filtros ni
   botones: solo lee. */
(async function(){
  const texto = e => (e.innerText || e.textContent || '').replace(/\s+/g, ' ').trim();
  /* El BI mete en la celda textos para el lector de pantalla («Formato
     condicional adicional», «barra de datos 26%») que no se ven: van fuera. */
  const valor = e => {
    if (!e.querySelector('.visually-hidden')) return texto(e);
    const c = e.cloneNode(true); c.querySelectorAll('.visually-hidden').forEach(x => x.remove());
    return (c.textContent || '').replace(/\s+/g, ' ').trim();
  };
  const visible = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const num = (e, a) => { const n = parseInt(e.getAttribute(a), 10); return isNaN(n) ? null : n; };
  const CELDA = '[role=gridcell],[role=rowheader],[role=columnheader],[role=cell]';

  /* Mueve y espera a que el tablero termine de dibujar: hasta que pase un
     rato sin cambios, no un tiempo fijo, porque el BI a veces va lento. */
  let paso = 0.7, paciencia = 300;
  function mover(g, e, eje, a){
    return new Promise(listo => {
      let t, calma = paciencia;
      const fin = () => { ob.disconnect(); clearTimeout(t); clearTimeout(tope); listo(); };
      const ob = new MutationObserver(() => { calma = 120; clearTimeout(t); t = setTimeout(fin, calma); });
      ob.observe(g, { childList: true, subtree: true, characterData: true, attributes: true });
      const tope = setTimeout(fin, 3000);
      t = setTimeout(fin, calma);
      e[eje] = a;
      e.dispatchEvent(new Event('scroll'));
    });
  }

  async function leer(g){
    const filas = new Map(), cab = new Map();
    const juntar = () => {
      g.querySelectorAll('[role=row]').forEach(f => {
        const todas = [...f.querySelectorAll(CELDA)], celdas = todas.filter(c => !c.classList.contains('prefix-cell'));
        if (!celdas.length) return;
        const esCab = celdas.every(c => c.getAttribute('role') === 'columnheader');
        const ix = num(f, 'aria-rowindex');
        const clave = ix !== null ? ix : 'y' + valor(celdas[0]);
        const destino = esCab ? cab : (filas.get(clave) || filas.set(clave, new Map()).get(clave));
        celdas.forEach((c, k) => {
          const col = num(c, 'aria-colindex');
          const t = valor(c), q = col !== null ? col : k;
          if (t || !destino.has(q)) destino.set(q, t);
        });
      });
    };
    const corre = [g, ...g.querySelectorAll('*')];
    const V = corre.filter(e => e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 30 && getComputedStyle(e).overflowY !== 'visible');
    const H = corre.filter(e => e.scrollWidth > e.clientWidth + 4 && e.clientWidth > 60 && getComputedStyle(e).overflowX !== 'visible');
    const antes = [...new Set([...V, ...H])].map(e => [e, e.scrollTop, e.scrollLeft]);
    const barrer = async (lista, eje, tam, alPaso) => {
      if (!lista.length) return alPaso();
      for (const e of lista) {
        if (e[eje] !== 0) await mover(g, e, eje, 0);
        for (let i = 0; i < 200; i++) {
          await alPaso();
          const de = e[eje];
          await mover(g, e, eje, de + Math.max(40, e[tam] * paso));
          if (Math.abs(e[eje] - de) < 1) break;
        }
      }
    };
    const dice = num(g, 'aria-rowcount');
    const total = () => dice > 0 ? dice - (cab.size ? 1 : 0) : null;
    const todo = () => barrer(V, 'scrollTop', 'clientHeight', () => barrer(H, 'scrollLeft', 'clientWidth', async () => juntar()));
    await todo();
    /* Celdas que el tablero no alcanzó a dibujar cuando se pasó por ahí. No es
       lo mismo que vacías: esas sí se vieron. La última fila es el Total. */
    const sinVer = () => {
      const c = new Set([...cab.keys(), ...[...filas.values()].flatMap(f => [...f.keys()])]), k = [...filas.keys()].sort((a, b) => a - b);
      return k.slice(0, -1).reduce((s, x) => s + [...c].filter(q => !filas.get(x).has(q)).length, 0) + [...c].filter(q => !cab.has(q)).length;
    };
    for (let n = 0; n < 3 && ((!n && total() !== null && filas.size < total()) || sinVer()); n++) { paso = n ? 0.4 : 0.55; paciencia = 450 + n * 250; await todo(); }
    const huecos = sinVer(); paso = 0.7; paciencia = 300;
    antes.forEach(([e, t, l]) => { e.scrollTop = t; e.scrollLeft = l; });

    const cols = [...new Set([...cab.keys(), ...[...filas.values()].flatMap(f => [...f.keys()])])].sort((a, b) => a - b);
    const orden = [...filas.keys()].sort((a, b) => (typeof a === 'number' && typeof b === 'number') ? a - b : 0);
    let m = [cols.map(c => cab.get(c) || ''), ...orden.map(k => cols.map(c => filas.get(k).get(c) || ''))];
    /* La primera columna suele ser la de «seleccionar fila», sin datos */
    const sirve = cols.map((_, j) => m.slice(1).some(f => f[j] !== ''));
    m = m.map(f => f.filter((_, j) => sirve[j]));
    return { filas: m, leidas: filas.size, dice: total(), huecos };
  }

  const grids = [...document.querySelectorAll('[role=grid],[role=table],[role=treegrid]')]
    .filter(g => visible(g) && !g.parentElement.closest('[role=grid],[role=table],[role=treegrid]'));
  const tablas = [];
  for (const g of grids) { const t = await leer(g); if (t.filas.length > 1) tablas.push(t); }

  /* Para cuando no la reconozca: cómo está armada la página, SIN textos,
     y de los marcos solo el dominio (el enlace puede llevar permisos). */
  const cuenta = {};
  document.querySelectorAll('[role]').forEach(e => { const r = e.getAttribute('role'); cuenta[r] = (cuenta[r] || 0) + 1; });
  const dominio = u => { try { return new URL(u, location.href).host; } catch (e) { return '?'; } };
  const muestra = grids[0] || document.querySelector('.tableEx,.pivotTable,visual-container table');
  const forma = (e, n) => n > 7 ? [] : ['  '.repeat(n) + e.tagName.toLowerCase()
      + '.' + String(e.getAttribute('class') || '').trim().split(/\s+/).join('.')
      + ' role=' + e.getAttribute('role') + ' fila=' + e.getAttribute('aria-rowindex') + ' col=' + e.getAttribute('aria-colindex')
      + (e.hasAttribute('aria-expanded') ? ' abierta=' + e.getAttribute('aria-expanded') : '') + (e.hasAttribute('aria-level') ? ' nivel=' + e.getAttribute('aria-level') : ''),
    ...[...e.children].slice(0, 3).flatMap(h => forma(h, n + 1))];
  return { dominio: location.host, tablas,
    filtros: [...document.querySelectorAll('.slicer-restatement')].filter(visible).map(texto).filter(Boolean),
    diag: { dominio: location.host, roles: cuenta, lienzos: document.querySelectorAll('canvas').length,
      marcos: [...document.querySelectorAll('iframe')].map(f => dominio(f.src)),
      filtros: [...document.querySelectorAll('.slicer-container')].map(e => {
        const c = e.querySelector('.slicer-header-text'), d = e.querySelector('[role=combobox],.slicer-dropdown-menu');
        return { titulo: c ? texto(c) : '', abre: d ? d.className + ' ' + (d.getAttribute('role') || '') : '' }; }),
      botones: ['Agente','Supervisor','Tabular','Gráficar','Filtros','Paginación'].map(n => {
        const e = [...document.querySelectorAll('button,[role=button],[role=link],[role=tab],[role=option],visual-container *')].filter(x => visible(x) && (texto(x) === n || (x.getAttribute('aria-label') || '').trim() === n)).pop();
        return n + ': ' + (e ? e.tagName.toLowerCase() + '.' + String(e.getAttribute('class') || '') + ' role=' + e.getAttribute('role') : 'no'); }),
      forma: muestra ? forma(muestra, 0).slice(0, 90) : [] } };
})();
