#!/usr/bin/env python3
"""Arma el portal de supervisión con los Excel de una carpeta ya adentro.

    python3 equipo/armar_portal.py CARPETA SALIDA.html [--columnas columnas.json]

El nombre de cada archivo dice de cuándo es:
    dia 2026-12-28.xlsx · semana 2026-12-21 ausentismo.csv · mes 2026-12.xlsx
Se leen todas las hojas donde aparezca alguien de la nómina. La columna que
trae su «Meta …» al lado se reconoce sola; las demás se declaran así:
    {"TMO": {"nombre": "TMO", "dir": "menor", "meta": "…"}}

Lee con las mismas funciones del portal, así que lo que entra por aquí queda
igual que lo pegado a mano. Lo que no entienda lo dice y sale con error: no
se inventa columnas ni fechas. La salida lleva resultados de personas: no va
al repositorio.
"""
import argparse, base64, json, pathlib, re, sys, time, urllib.request
from playwright.sync_api import sync_playwright

AQUI = pathlib.Path(__file__).resolve().parent
JS = """(a) => {
  const buf = Uint8Array.from(atob(a.b64), c => c.charCodeAt(0)).buffer, r = [];
  for (const t of tablasDeLibro(a.nombre, buf)) {
    PEG = { filas:[], cols:[], ancho:0, firma:'', modo:'ind', per:a.per, f:a.fecha, fHoy:hoyInput() };
    irA('pegar'); document.getElementById('peg-txt').value = t.txt; analizarPegado();
    const cab = PEG.filas[0] || [];
    PEG.cols.forEach((c, i) => { const d = a.columnas[String(cab[i]).trim()];
      if (d && c.tipo !== 'nombre' && c.tipo !== 'cedula') Object.assign(c, { tipo:'ind' }, d); });
    const ind = PEG.cols.filter(c => c.tipo === 'ind').map(c => c.nombre);
    const sobra = cab.filter((x, i) => PEG.cols[i].tipo === 'no' && !/^meta/i.test(x) && String(x).trim());
    const n = PEG.filas.filter(agenteDeFila).length;
    if (ind.length) aplicarPegado();
    r.push({ hoja:t.hoja, agentes:n, indicadores:ind, sin_usar:sobra });
  }
  return r;
}"""

def main():
    p = argparse.ArgumentParser(); p.add_argument('carpeta', type=pathlib.Path); p.add_argument('salida', type=pathlib.Path)
    p.add_argument('--columnas', type=pathlib.Path); p.add_argument('--xlsx', type=pathlib.Path, help='copia local de xlsx.full.min.js')
    p.add_argument('--chrome', default='/opt/pw-browsers/chromium'); a = p.parse_args()
    columnas = json.loads(a.columnas.read_text('utf-8')) if a.columnas else {}
    portal = AQUI / 'Portal_Mando.html'; html = portal.read_text('utf-8'); lista, malos = [], []
    for f in sorted(a.carpeta.iterdir()):
        if f.suffix.lower() not in ('.xlsx', '.xls', '.csv') or f.name.startswith('~$'): continue
        m = re.match(r'(d[ií]a|semana|mes)[ _-]+(\d{4}-\d{2})(-\d{2})?(?!\d)', f.name, re.I)
        per = m and {'d': 'dia', 's': 'semana', 'm': 'mes'}[m[1][0].lower()]
        if not m or (per != 'mes' and not m[3]): malos.append(f.name + ': el nombre no dice de cuándo es'); continue
        lista.append((f, per, m[2] + (m[3] or '-01')))
    # del mes más viejo al más nuevo, para que el tablero quede en el último
    lista.sort(key=lambda x: (x[2], x[0].name))
    lib = a.xlsx.read_bytes() if a.xlsx else urllib.request.urlopen(re.search(r'src="(https://[^"]*xlsx\.full\.min\.js)"', html)[1], timeout=40).read()
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=a.chrome); pg = br.new_page(); errores = []
        pg.on('pageerror', lambda e: errores.append(str(e)))
        pg.route('**/xlsx.full.min.js', lambda r: r.fulfill(content_type='application/javascript', body=lib))
        pg.goto(portal.as_uri()); pg.evaluate("abrirSesion({nombre:SUPERVISOR.nombre, cargo:SUPERVISOR.cargo, ced:''}, true)")
        for f, per, fecha in lista:
            r = pg.evaluate(JS, {'nombre': f.name, 'b64': base64.b64encode(f.read_bytes()).decode(), 'per': per, 'fecha': fecha, 'columnas': columnas})
            if not r: malos.append(f.name + ': no aparece nadie de la nómina')
            for t in r:
                print(f"{f.name} [{t['hoja']}] {t['agentes']} agentes · {', '.join(t['indicadores']) or 'NINGÚN INDICADOR'}"
                      + (f" · sin usar: {', '.join(t['sin_usar'])}" if t['sin_usar'] else ''))
                if not t['indicadores']: malos.append(f"{f.name} [{t['hoja']}]: no reconocí ningún indicador")
        d = pg.evaluate('({ind:IND, hist:HIST})'); br.close()
    malos += errores
    if d['ind'] or any(d['hist'][k] for k in ('dia', 'semana', 'mes')):
        s = json.dumps({'gen': int(time.time() * 1000), 'origen': 'Carpeta', **d}, ensure_ascii=False).replace('<', '\\u003c').replace('>', '\\u003e')
        assert html.count('<!--PAQUETE-->\n') == 1
        a.salida.write_text(html.replace('<!--PAQUETE-->\n', '<!--PAQUETE-->\n<script id="semilla" type="application/json">' + s + '</script>\n'), 'utf-8')
        print('Listo:', a.salida)
    for m in malos: print('OJO ·', m, file=sys.stderr)
    return 1 if malos else 0

if __name__ == '__main__': sys.exit(main())
