/* Solo mientras se enseña el recorrido: anota qué botones del informe se
   tocan. Los filtros no se anotan aquí, se leen al final como quedaron. */
document.addEventListener('click', async ev => {
  if (!ev.isTrusted) return;
  const mandar = m => chrome.runtime.sendMessage({ ruta: __bi.ruta(), ...m }).catch(() => {});
  const d = __bi.describir(ev); if (d) return mandar({ pide: 'anotar', d });
  /* Dentro de la tabla solo cuenta el clic que abre un nivel, o que lo cierra */
  const f = __bi.describirFila(ev); if (!f) return;
  const c = await __bi.hastaQueCambie(__bi.cuantas(), 9000);
  if (c > 0) mandar({ pide: 'anotar', d: f }); else if (c < 0) mandar({ pide: 'cerro', fila: f.fila });
}, true);
