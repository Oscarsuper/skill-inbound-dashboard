/* La lectura corre aquí y no en la ventanita, que Chrome cierra apenas se hace
   clic en otra parte. Lo leído queda en la memoria del navegador, no en disco,
   y se borra al cerrar Chrome. */
let leyendo = false;
async function leer(tabId){
  leyendo = true;
  const vivo = setInterval(() => chrome.runtime.getPlatformInfo(() => {}), 20000);
  await chrome.storage.session.set({ lectura: { estado: 'leyendo' } });
  let r;
  try {
    const res = (await chrome.scripting.executeScript({ target: { tabId, allFrames: true }, files: ['lector.js'] }))
      .map(x => x.result).filter(Boolean);
    /* Si hay varias tablas a la vista, la de más filas es la de agentes */
    const tabla = res.flatMap(x => x.tablas).sort((a, b) => b.filas.length - a.filas.length)[0] || null;
    r = { estado: 'lista', cuando: Date.now(), tabla, filtros: res.flatMap(x => x.filtros), diag: res.map(x => x.diag) };
  } catch (e) { r = { estado: 'error', error: e.message, diag: { error: e.message } }; }
  await chrome.storage.session.set({ lectura: r });
  clearInterval(vivo); leyendo = false;
}
chrome.runtime.onMessage.addListener((m, _, responder) => {
  if (m.pide === 'leer' && !leyendo) leer(m.tabId);
  if (m.pide === 'vivo') responder(leyendo);
});
