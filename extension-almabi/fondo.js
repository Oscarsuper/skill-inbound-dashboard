/* La lectura corre aquí y no en la ventanita, que Chrome cierra apenas se hace
   clic en otra parte. A mano: lo leído queda en memoria. Cada 6 horas: se
   guarda en este Chrome la última lectura de cada informe, para el portal. */
const CADA = 360, REINTENTO = 30;
const S = chrome.storage.session, L = chrome.storage.local;
const espera = ms => new Promise(r => setTimeout(r, ms));
let leyendo = false, ocupado = false, cola = Promise.resolve();

const mantener = () => { const v = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000); return () => clearInterval(v); };
const conTope = (p, ms, que) => Promise.race([p, espera(ms).then(() => { throw new Error(que); })]);

async function leer(tabId){
  leyendo = true; const soltar = mantener();
  await S.set({ lectura: { estado: 'leyendo' } });
  let r;
  try {
    const res = (await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['lector.js'] })).map(x => x.result).filter(Boolean);
    /* Si hay varias tablas a la vista, la de más filas es la de agentes */
    const tabla = res.flatMap(x => x.tablas).sort((a, b) => b.filas.length - a.filas.length)[0] || null;
    r = { estado: 'lista', cuando: Date.now(), tabla, filtros: res.flatMap(x => x.filtros), diag: res.map(x => x.diag) };
  } catch (e) { r = { estado: 'error', error: e.message, diag: { error: e.message } }; }
  await S.set({ lectura: r });
  soltar(); leyendo = false;
}

/* ── Correr cosas dentro del informe ── */
async function marcos(tabId){
  const r = await conTope(chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['pasos.js'] })
    .then(() => chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => globalThis.__bi ? __bi.ruta() : null })), 25000, 'La página no respondió.');
  const m = {}; r.forEach(x => { if (typeof x.result === 'string') m[x.result] = x.frameId; }); return m;
}
const en = async (tabId, frameId, func, args = []) => (await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func, args }))[0].result;
const tablaDe = async (tabId, frameId) => {
  const r = (await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: ['lector.js'] }))[0].result;
  return r && r.tablas.sort((a, b) => b.filas.length - a.filas.length)[0] || null;
};
const sinHash = u => String(u || '').split('#')[0];
class Entrar extends Error {}

/* ── De qué mes se lee ──
   El BI va con un día de atraso: el 1 todavía se cierra el mes anterior. */
const MESES = { en: ['January','February','March','April','May','June','July','August','September','October','November','December'],
  es: ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'] };
const ayer = () => { const d = new Date(); d.setDate(d.getDate() - 1); return d; };
const igual = (a, b) => a.toLowerCase() === b.toLowerCase();
const ES_ANIO = /^(año|year)$/i, ES_MES = /^(mes|month)$/i, ES_FECHA = /^(semestre|trimestre|semana|d[ií]a|quarter|week|day)$/i;
function deFecha(f){
  const d = ayer();
  if (ES_ANIO.test(f.t)) return [String(d.getFullYear())];
  const l = MESES[f.idioma], m = l[d.getMonth()];
  return [f.mayus ? m[0].toUpperCase() + m.slice(1) : m];
}
function revisarFiltros(F){
  const d = ayer(), hoy = new Date();
  const mal = F.find(f => ES_FECHA.test(f.t) && f.v.length); if (mal) return 'Deja «' + mal.t + '» en Todas y toca otra vez «Ya quedó».';
  const a = F.find(f => ES_ANIO.test(f.t)), m = F.find(f => ES_MES.test(f.t));
  if (!a || !m) return 'Este informe no muestra los filtros de Año y Mes; así no sé de qué mes son los datos.';
  if (a.v.length !== 1 || m.v.length !== 1) return 'Deja un solo año y un solo mes, y toca otra vez «Ya quedó».';
  const idioma = Object.keys(MESES).find(k => MESES[k].some(x => igual(x, m.v[0])));
  const n = idioma ? MESES[idioma].findIndex(x => igual(x, m.v[0])) : -1;
  if (n < 0) return 'No reconozco el mes «' + m.v[0] + '».';
  if (![d, hoy].some(x => +a.v[0] === x.getFullYear() && n === x.getMonth())) return 'Deja puesto el mes actual y toca otra vez «Ya quedó».';
  a.fecha = m.fecha = true; m.idioma = idioma; m.mayus = m.v[0][0] !== m.v[0][0].toLowerCase();
  return '';
}

/* ── Enseñarle el recorrido, una sola vez ── */
async function ensenar(tabId){
  const tab = await chrome.tabs.get(tabId);
  await S.set({ clase: { tabId, pasos: [], aviso: '' } });
  await chrome.scripting.unregisterContentScripts({ ids: ['graba'] }).catch(() => {});
  await chrome.scripting.registerContentScripts([{ id: 'graba', matches: ['https://*.powerbi.com/*'], js: ['pasos.js', 'graba.js'], allFrames: true, runAt: 'document_start', persistAcrossSessions: false }]);
  await chrome.tabs.update(tab.id, { url: tab.url }); if (tab.url.includes('#')) await chrome.tabs.reload(tab.id);
}
async function dejarDeEnsenar(){ await chrome.scripting.unregisterContentScripts({ ids: ['graba'] }).catch(() => {}); await S.remove('clase'); }
function anotar(m, tabId){
  cola = cola.then(async () => {
    const { clase } = await S.get('clase'); if (!clase || clase.tabId !== tabId) return;
    clase.pasos.push({ ruta: m.ruta, d: m.d }); await S.set({ clase });
  }).catch(() => {});
}
/* Cerró un nivel que había abierto: ese ya no cuenta */
function cerro(m, tabId){
  cola = cola.then(async () => {
    const { clase } = await S.get('clase'); if (!clase || clase.tabId !== tabId) return;
    const i = clase.pasos.map(p => p.d.fila).lastIndexOf(m.fila); if (i >= 0) clase.pasos.splice(i, 1);
    await S.set({ clase });
  }).catch(() => {});
}
async function yaQuedo(){
  await cola; let { clase } = await S.get('clase'); if (!clase || clase.guardando) return;
  const soltar = mantener(), decir = async aviso => S.set({ clase: { ...clase, guardando: false, aviso } });
  await S.set({ clase: { ...clase, guardando: true, aviso: '' } });
  try {
    const tab = await chrome.tabs.get(clase.tabId), M = await marcos(tab.id); let mejor = null;
    for (const [ruta, id] of Object.entries(M)) { const t = await tablaDe(tab.id, id).catch(() => null); if (t && (!mejor || t.filas.length > mejor.t.filas.length)) mejor = { ruta, id, t }; }
    if (!mejor) return await decir('No veo la tabla de los agentes. Déjala a la vista y toca otra vez «Ya quedó».');
    const c = await en(tab.id, mejor.id, () => __bi.capturar());
    if (c.error) return await decir(c.error + ' Toca otra vez «Ya quedó».');
    const mal = revisarFiltros(c.filtros); if (mal) return await decir(mal);
    await cola; clase = (await S.get('clase')).clase || clase;   // un nivel recién abierto pudo confirmarse mientras tanto
    const pasos = clase.pasos.filter(p => p.ruta === mejor.ruta).map(p => p.d);
    const cab = mejor.t.filas[0], id = sinHash(tab.url), { recetas = {} } = await L.get('recetas');
    const titulo = cab.some(x => /adh/i.test(x)) ? 'Adherencia' : cab.some(x => /aus/i.test(x)) ? 'Ausentismo' : 'Informe ' + (Object.keys(recetas).length + 1);
    recetas[id] = { id, titulo, ruta: mejor.ruta, pasos: pasos.filter(d => !d.fila && !d.tarde), abrir: pasos.filter(d => d.fila || d.tarde), filas: mejor.t.filas.length - 1, filtros: c.filtros, cab };
    await L.set({ recetas, pausa: false }); await dejarDeEnsenar(); await programar(CADA);
    correr();
  } catch (e) { await decir('No pude guardar el recorrido: ' + e.message); } finally { soltar(); }
}

/* ── La lectura sola ── */
async function programar(min){ await chrome.alarms.create('bi', { delayInMinutes: min, periodInMinutes: CADA }); }
async function asegurar(){
  const { recetas = {}, pausa, estado } = await L.get(['recetas', 'pausa', 'estado']);
  if (!Object.keys(recetas).length || pausa || await chrome.alarms.get('bi')) return;
  await programar(Math.max(2, CADA - (estado ? (Date.now() - estado.cuando) / 60000 : CADA)));
}
async function pideEntrar(tabId, url){
  const t = await chrome.tabs.get(tabId);
  if (sinHash(t.url) !== sinHash(url)) return true;
  try { return await en(tabId, 0, () => [...document.querySelectorAll('input[type=password]')].some(e => e.getBoundingClientRect().width > 0)); } catch (e) { return true; }
}
async function cargada(tabId){ for (let i = 0; i < 120; i++) { if ((await chrome.tabs.get(tabId)).status === 'complete') return; await espera(500); } throw new Error('El AlmaBI no terminó de cargar.'); }

async function leerReceta(R){
  /* Ventana aparte y al frente: el BI no dibuja en una pestaña escondida */
  const w = await chrome.windows.create({ url: R.id, focused: true, width: 1400, height: 940 }), tabId = w.tabs[0].id;
  try {
    await cargada(tabId); await espera(1500);
    if (await pideEntrar(tabId, R.id)) throw new Entrar();
    let marco = null;
    const hacer = async (func, args, seg, que) => {
      for (const fin = Date.now() + seg * 1000; Date.now() < fin; await espera(1200)) {
        try { marco = (await marcos(tabId))[R.ruta]; if (marco !== undefined) { const r = await en(tabId, marco, func, args); if (r) return r; } } catch (e) {}
      }
      if (await pideEntrar(tabId, R.id)) throw new Entrar();
      throw new Error(que);
    };
    for (const d of R.pasos) {
      await hacer(d => __bi.paso(d), [d], 60, 'No encontré el botón «' + (d.nom || 'sin nombre') + '» del recorrido.');
      await en(tabId, marco, () => __bi.quieta(1200)).catch(() => {});
    }
    const F = R.filtros.map(f => ({ t: f.t, v: f.fecha ? deFecha(f) : f.v })), mes = F.filter((_, i) => R.filtros[i].fecha);
    await hacer(t => __bi.comoEstan().some(f => f.t === t), [mes[0].t], 60, 'No aparecieron los filtros del informe.');
    /* Unos filtros dependen de otros: se repasan hasta que todos queden */
    let mal = '';
    for (let n = 0; n < 3; n++) {
      mal = '';
      for (const f of [...mes, ...F.filter(f => !mes.includes(f))]) {
        const r = await en(tabId, marco, (t, v) => __bi.poner(t, v), [f.t, f.v]);
        if (r && r.falta) mal = 'El AlmaBI todavía no muestra «' + r.falta.join(', ') + '» en ' + f.t + '.';
        else if (!r || r.error) mal = r ? r.error : 'El informe se recargó a la mitad.';
      }
      if (!mal && await en(tabId, marco, F => __bi.cumple(F), [F])) break;
      mal = mal || 'Los filtros no quedaron como estaban.';
    }
    if (mal) throw new Error(mal);
    if ((R.abrir || []).length) await en(tabId, marco, () => __bi.quieta(1500));
    for (const d of R.abrir || []) {
      if (!d.fila) { await hacer(d => __bi.paso(d), [d], 30, 'No encontré el botón «' + d.nom + '».'); await en(tabId, marco, () => __bi.quieta(1500)); }
      else if (!await en(tabId, marco, d => __bi.desplegar(d), [d])) throw new Error('No pude abrir el nivel «' + d.fila + '». Si cambió, enséñame otra vez este informe.');
    }
    /* Vale cuando dos lecturas seguidas salen iguales */
    let previa = '';
    for (let n = 0; n < 6; n++) {
      await en(tabId, marco, ms => __bi.quieta(ms), [previa ? 800 : 2000]);
      const t = await tablaDe(tabId, marco);
      if (!t) mal = 'No apareció la tabla de los agentes.';
      else if (t.filas[0].join('|') !== R.cab.join('|')) mal = 'La tabla salió con otras columnas.';
      else if (t.dice !== null && t.leidas < t.dice) mal = 'Leí ' + t.leidas + ' de ' + t.dice + ' filas.';
      else if (t.filas.length - 1 < (R.filas || 0) * 0.6) mal = 'Salieron ' + (t.filas.length - 1) + ' filas y me enseñaste ' + R.filas + '.';
      else if (t.huecos) mal = 'El AlmaBI iba muy lento y quedaron celdas sin leer.';
      else if (!await en(tabId, marco, F => __bi.cumple(F), [F])) mal = 'Los filtros cambiaron durante la lectura.';
      else if (JSON.stringify(t.filas) !== previa) { previa = JSON.stringify(t.filas); mal = 'La tabla seguía cambiando mientras la leía.'; continue; }
      else {
        const l = MESES[R.filtros.find(f => f.idioma).idioma], nm = l.findIndex(x => igual(x, F.find(f => ES_MES.test(f.t)).v[0]));
        return { id: R.id, titulo: R.titulo, cuando: Date.now(), mes: F.find(f => ES_ANIO.test(f.t)).v[0] + '-' + String(nm + 1).padStart(2, '0') + '-01', filas: t.filas };
      }
      await espera(3000);
    }
    throw new Error(mal);
  } catch (e) {
    if (!(e instanceof Entrar)) await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['lector.js'] })
      .then(r => L.set({ diagAuto: { error: e.message.replace(/«.*?»/g, '«…»'), marcos: r.map(x => x.result && x.result.diag).filter(d => d && d.forma.length) } })).catch(() => {});
    throw e;
  } finally { chrome.windows.remove(w.id).catch(() => {}); }
}

function avisar(titulo, message){ chrome.notifications.create('bi', { type: 'basic', iconUrl: 'icono.png', title: titulo, message, requireInteraction: true }); }
async function correr(){
  if (ocupado) return; ocupado = true; const soltar = mantener();
  await S.set({ corriendo: true });
  try {
    const { recetas = {}, fallas = 0 } = await L.get(['recetas', 'fallas']); const bien = [], mal = []; let entrar = '';
    for (const R of Object.values(recetas)) {
      try { const l = await leerReceta(R); const { lecturas = {} } = await L.get('lecturas'); lecturas[R.id] = l; await L.set({ lecturas }); bien.push(R.titulo + ': ' + (l.filas.length - 1) + ' filas'); }
      catch (e) { if (e instanceof Entrar) { entrar = R.id; break; } mal.push(R.titulo + ': ' + e.message); }
    }
    const texto = entrar ? 'El AlmaBI pide entrar. Entra con tu usuario y se lee solo.' : [...bien, ...mal].join(' · ');
    await L.set({ estado: { cuando: Date.now(), ok: !entrar && !mal.length, texto }, entrar, fallas: mal.length ? fallas + 1 : 0 });
    await chrome.action.setBadgeBackgroundColor({ color: '#b42318' }); await chrome.action.setBadgeText({ text: entrar || mal.length ? '!' : '' });
    if (entrar) avisar('El AlmaBI pide entrar', 'Toca aquí, entra con tu usuario y la lectura sigue sola.');
    else if (mal.length) { avisar('No pude leer el AlmaBI', mal.join(' · ')); if (fallas < 2) await chrome.alarms.create('reintento', { delayInMinutes: REINTENTO }); }
    else chrome.notifications.clear('bi');
  } finally { await S.set({ corriendo: false }); soltar(); ocupado = false; }
}

chrome.alarms.onAlarm.addListener(async a => { if (!(await L.get('pausa')).pausa) correr(); });
chrome.runtime.onStartup.addListener(asegurar);
chrome.runtime.onInstalled.addListener(asegurar);
chrome.notifications.onClicked.addListener(async () => { const { entrar } = await L.get('entrar'); if (entrar) chrome.windows.create({ url: entrar, focused: true }); chrome.notifications.clear('bi'); });
/* Apenas vuelve a entrar al AlmaBI, se hace la lectura que quedó pendiente */
chrome.tabs.onUpdated.addListener(async (id, c, tab) => {
  if (c.status !== 'complete' || ocupado) return;
  const { entrar, pausa } = await L.get(['entrar', 'pausa']); if (!entrar || pausa || !tab.url || new URL(tab.url).origin !== new URL(entrar).origin) return;
  await espera(1500);
  const clave = await en(id, 0, () => !!document.querySelector('input[type=password]')).catch(() => true);
  if (clave || !(await L.get('entrar')).entrar) return;
  await L.set({ entrar: '' }); correr();
});
chrome.runtime.onMessage.addListener((m, quien, responder) => {
  if (m.pide === 'anotar') { if (quien.tab) anotar(m, quien.tab.id); return; }
  if (m.pide === 'cerro') { if (quien.tab) cerro(m, quien.tab.id); return; }
  if (quien.tab && !String(quien.url).startsWith(chrome.runtime.getURL(''))) return;
  if (m.pide === 'leer' && !leyendo) leer(m.tabId);
  if (m.pide === 'vivo') responder(leyendo);
  if (m.pide === 'ensenar') ensenar(m.tabId);
  if (m.pide === 'yaquedo') yaQuedo();
  if (m.pide === 'cancelar') dejarDeEnsenar();
  if (m.pide === 'ahora') correr();
  if (m.pide === 'pausa') L.set({ pausa: m.si }).then(() => m.si ? chrome.alarms.clearAll() : asegurar());
});
/* Si Chrome apagó la extensión a la mitad, que no quede «leyendo» para siempre */
S.get(['corriendo', 'clase']).then(x => { if (x.corriendo && !ocupado) S.set({ corriendo: false }); if (x.clase && x.clase.guardando) S.set({ clase: { ...x.clase, guardando: false } }); });
