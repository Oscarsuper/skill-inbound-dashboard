/* Le pasa al Centro de Mando la última lectura. Todo queda en este PC. */
const pasar = l => document.dispatchEvent(new CustomEvent('mando-bi', { detail: JSON.stringify(Object.values(l || {})) }));
chrome.storage.local.get('lecturas').then(x => { if (x.lecturas) pasar(x.lecturas); });
chrome.storage.onChanged.addListener((c, zona) => { if (zona === 'local' && c.lecturas && c.lecturas.newValue) pasar(c.lecturas.newValue); });
