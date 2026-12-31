const $ = id => document.getElementById(id);
let DIAG = null, TXT = '', PEDIDA = false;
const decir = (t, c) => { $('est').textContent = t; $('est').className = c || ''; };
const aTexto = f => f.map(r => r.map(x => x.replace(/[\t\n]/g, ' ')).join('\t')).join('\n');

/* Chrome solo deja copiar si esta ventanita tiene el foco: se intenta de dos
   formas y, si no se puede, queda el botón para hacerlo con un clic. */
async function copiar(t){
  try { window.focus(); await navigator.clipboard.writeText(t); return true; } catch (e) {}
  const a = document.createElement('textarea'); a.value = t; document.body.append(a); a.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) {}
  a.remove(); return ok;
}

async function mostrar(l){
  $('leer').disabled = l.estado === 'leyendo';
  $('sal').textContent = ''; $('fil').textContent = ''; $('diag').hidden = $('copiar').hidden = true;
  if (l.estado === 'leyendo') return decir('Leyendo… no cambies de pestaña ni toques el informe.');
  DIAG = l.diag;
  if (l.estado === 'error') { $('diag').hidden = false; return decir('No pude leer esta página: ' + l.error, 'mal'); }
  const t = l.tabla; $('diag').hidden = false;
  if (!t) return decir('No encontré ninguna tabla. Toca «Copiar diagnóstico» y pégaselo a Claude.', 'mal');
  if (l.filtros.length) $('fil').textContent = 'Filtros puestos: ' + l.filtros.join(' · ');
  const caja = document.createElement('div'), tb = document.createElement('table'); caja.className = 'caja';
  t.filas.forEach((f, i) => { const tr = tb.insertRow(); f.forEach(x => { const c = document.createElement(i ? 'td' : 'th'); c.textContent = x; tr.append(c); }); });
  caja.append(tb); $('sal').append(caja);
  TXT = aTexto(t.filas); $('copiar').hidden = false;
  const falta = t.dice !== null && t.leidas < t.dice, hora = new Date(l.cuando).toLocaleTimeString('es-CO', { hour: 'numeric', minute: '2-digit' });
  const que = (falta ? 'Ojo: leí ' + t.leidas + ' de ' + t.dice + ' filas' : '✔ ' + t.leidas + ' filas (con el Total, si lo trae) y ' + t.filas[0].length + ' columnas') + ' (' + hora + '). ';
  const ya = PEDIDA && await copiar(TXT); PEDIDA = false;
  decir(que + (ya ? 'Ya quedó copiado: pégalo en «Pegar del BI».' : 'Toca «Copiar la tabla».'), falta ? 'mal' : 'ok');
}

chrome.storage.session.onChanged.addListener(c => { if (c.lectura && c.lectura.newValue) mostrar(c.lectura.newValue); });
(async () => {
  const { lectura } = await chrome.storage.session.get('lectura');
  if (!lectura) return;
  /* Quedó a medias porque Chrome apagó la extensión: se puede volver a leer */
  if (lectura.estado === 'leyendo' && !await chrome.runtime.sendMessage({ pide: 'vivo' })) return;
  mostrar(lectura);
})();

$('leer').onclick = async () => {
  PEDIDA = true;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  chrome.runtime.sendMessage({ pide: 'leer', tabId: tab.id });
};
$('copiar').onclick = async () => decir(await copiar(TXT) ? '✔ Tabla copiada: pégala en «Pegar del BI».' : 'Chrome no dejó copiar. Selecciona la tabla de abajo y usa Ctrl + C.', '');
$('diag').onclick = async () => {
  const t = JSON.stringify(DIAG, null, 1), ok = await copiar(t);
  decir(ok ? 'Diagnóstico copiado. No lleva nombres ni resultados, solo cómo está armada la página.' : 'Chrome no dejó copiar el diagnóstico. Vuelve a tocar el botón.', ok ? 'ok' : 'mal');
};
