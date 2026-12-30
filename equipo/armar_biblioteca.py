# -*- coding: utf-8 -*-
"""Mete la biblioteca en el portal de supervisión.

    python3 equipo/armar_biblioteca.py CARPETA SALIDA.html [--portal BASE.html]

CARPETA trae contenido.py (SECCIONES y DOCS) e img/*.webp. Ese contenido es del
banco: va en privado/, que no se sube al repositorio, y la SALIDA tampoco.
Si al lado de CARPETA hay un turnos.json, también mete la malla del equipo.
"""
import argparse, base64, importlib.util, json
from pathlib import Path

a = argparse.ArgumentParser()
a.add_argument('carpeta', type=Path); a.add_argument('salida', type=Path)
a.add_argument('--portal', type=Path, default=Path(__file__).with_name('Portal_Mando.html'))
a = a.parse_args()
sp = importlib.util.spec_from_file_location('contenido', a.carpeta / 'contenido.py')
c = importlib.util.module_from_spec(sp); sp.loader.exec_module(c)

usadas = set()
for d in c.DOCS:
    assert d['sec'] in {s['id'] for s in c.SECCIONES}, d['id']
    for f in d['fases']:
        usadas |= set(f.get('imgs', []))
        for p in f.get('pasos', []): usadas |= set(p.get('img', []))
assert len({d['id'] for d in c.DOCS}) == len(c.DOCS), 'hay dos documentos con el mismo id'
sobran = {p.stem for p in (a.carpeta / 'img').glob('*.webp')} - usadas
if sobran: print('Imágenes sin usar:', ', '.join(sorted(sobran)))
img = {n: 'data:image/webp;base64,' + base64.b64encode((a.carpeta / 'img' / (n + '.webp')).read_bytes()).decode() for n in sorted(usadas)}
j = json.dumps({'grupos': getattr(c, 'GRUPOS', []), 'secciones': c.SECCIONES, 'docs': c.DOCS, 'img': img}, ensure_ascii=False, separators=(',', ':'))
j = j.replace('<', '\\u003c').replace('>', '\\u003e').replace('\u2028', '').replace('\u2029', '')
h = a.portal.read_text('utf-8'); M = '<!--BIBLIOTECA-->\n'
assert h.count(M) == 1
t = a.carpeta.parent / 'turnos.json'
mt = '<script id="semilla-turnos" type="application/json">' + t.read_text('utf-8').replace('<', '\\u003c') + '</script>\n' if t.exists() else ''
a.salida.write_text(h.replace(M, M + mt + '<script id="biblioteca" type="application/json">' + j + '</script>\n'), 'utf-8')
print('✔ %s · %d documentos, %d imágenes, %.1f MB' % (a.salida, len(c.DOCS), len(img), a.salida.stat().st_size / 1e6))
