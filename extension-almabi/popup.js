const $ = id => document.getElementById(id);
let DIAG = null;
const decir = (t, c) => { $('est').textContent = t; $('est').className = c || ''; };
const aTexto = f => f.map(r => r.map(x => x.replace(/[\t\n]/g, ' ')).join('\t')).join('\n');

$('leer').onclick = async () => {
  $('leer').disabled = true; $('sal').textContent = ''; $('fil').textContent = ''; $('diag').hidden = true;
  decir('Leyendo… no cierres esta ventana ni cambies de pestaña.');
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const res = (await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['lector.js'] }))
      .map(r => r.result).filter(Boolean);
    DIAG = res.map(r => r.diag);
    /* Si hay varias tablas a la vista, la de más filas es la de agentes */
    const t = res.flatMap(r => r.tablas).sort((a, b) => b.filas.length - a.filas.length)[0];
    if (!t) { decir('No encontré ninguna tabla. Toca «Copiar diagnóstico» y pégaselo a Claude.', 'mal'); $('diag').hidden = false; return; }
    const fil = res.flatMap(r => r.filtros);
    if (fil.length) $('fil').textContent = 'Filtros puestos: ' + fil.join(' · ');
    const falta = t.dice !== null && t.leidas < t.dice;
    await navigator.clipboard.writeText(aTexto(t.filas));
    decir((falta ? 'Ojo: leí ' + t.leidas + ' de ' + t.dice + ' filas. ' : '✔ ' + t.leidas + ' filas (con el Total, si lo trae) y ' + t.filas[0].length + ' columnas. ')
      + 'Ya quedó copiado: pégalo en «Pegar del BI».', falta ? 'mal' : 'ok');
    if (falta || t.huecos) $('diag').hidden = false;
    const caja = document.createElement('div'), tb = document.createElement('table'); caja.className = 'caja';
    t.filas.forEach((f, i) => { const tr = tb.insertRow(); f.forEach(x => { const c = document.createElement(i ? 'td' : 'th'); c.textContent = x; tr.append(c); }); });
    caja.append(tb); $('sal').append(caja);
  } catch (e) {
    decir('No pude leer esta página: ' + e.message, 'mal');
    DIAG = { error: e.message }; $('diag').hidden = false;
  } finally { $('leer').disabled = false; }
};
$('diag').onclick = async () => {
  await navigator.clipboard.writeText(JSON.stringify(DIAG, null, 1));
  decir('Diagnóstico copiado. No lleva nombres ni resultados, solo cómo está armada la página.', 'ok');
};
