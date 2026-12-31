/* Solo mientras se enseña el recorrido: anota qué botones del informe se
   tocan. Los filtros no se anotan aquí, se leen al final como quedaron. */
document.addEventListener('click', ev => {
  if (!ev.isTrusted) return;
  const d = __bi.describir(ev);
  if (d) chrome.runtime.sendMessage({ pide: 'anotar', ruta: __bi.ruta(), d }).catch(() => {});
}, true);
