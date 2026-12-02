"""Gera mapa_base.js (geometria real, coordenadas UTM SIRGAS 2000 24S) para o painel de dragagem.

Fontes:
- ARRANJO da topografia (ACAD-WS-F3-CON-CON-GCO-DRA-DWG-00001-R01-ARRANJO), convertido para DXF:
    * malha de quadrantes: rótulos (ATTDEF '1A', '9O'...) e círculos no centro de cada célula;
    * platôs: tabelas "COORDENADAS DOS PONTOS (PLATÔ -12,00m / -5,00m)";
    * limite externo do talude (camada C-TOPO-GRAD) e hachuras do talude.
- Projeto Executivo de dragagem (WS-F3-CON-ENG-GEN-DRA-DWG-00001-A), convertido para DXF:
    * cais e curvas batimétricas.

Uso:
  python gerar_mapa_base.py --arranjo ARRANJO.dxf --executivo EXECUTIVO.dxf
"""
import argparse
import json
import math
import os
import re

import ezdxf
import numpy as np
from ezdxf import disassemble

X0, X1, Y0, Y1 = 553400, 553800, 8567640, 8568160

# Blocos da malha (as letras da malha Norte pulam K e W, como no desenho)
BLOCOS = [
    {"id": "sul",   "nome": "Sul",          "nums": range(4, 9),  "letras": "ABCDEFGHI"},
    {"id": "sul5",  "nome": "Sul (platô -5)", "nums": range(1, 4),  "letras": "ABCDEF"},
    {"id": "norte", "nome": "Norte",        "nums": range(9, 18), "letras": "ABCDEFGHIJLMNOPQRSTUVX"},
]


def simplificar(pts, tol=0.6):
    """Douglas-Peucker simples."""
    if len(pts) < 3:
        return pts
    (x1, y1), (x2, y2) = pts[0], pts[-1]
    dx, dy = x2 - x1, y2 - y1
    L = math.hypot(dx, dy) or 1e-9
    dmax, imax = 0, 0
    for i in range(1, len(pts) - 1):
        d = abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / L
        if d > dmax:
            dmax, imax = d, i
    if dmax > tol:
        return simplificar(pts[: imax + 1], tol)[:-1] + simplificar(pts[imax:], tol)
    return [pts[0], pts[-1]]


def pontos(e):
    t = e.dxftype()
    if t == "LWPOLYLINE":
        return [[(p[0], p[1]) for p in e.get_points("xy")]]
    if t == "POLYLINE":
        return [[(v.dxf.location.x, v.dxf.location.y) for v in e.vertices]]
    if t == "LINE":
        return [[(e.dxf.start.x, e.dxf.start.y), (e.dxf.end.x, e.dxf.end.y)]]
    if t == "HATCH":
        r = []
        for p in e.paths:
            v = getattr(p, "vertices", None)
            if v:
                r.append([(x[0], x[1]) for x in v])
        return r
    return []


def dentro(q, x0=X0, x1=X1, y0=Y0, y1=Y1):
    xs = [a for a, _ in q]
    ys = [b for _, b in q]
    return not (max(xs) < x0 or min(xs) > x1 or max(ys) < y0 or min(ys) > y1)


def r1(q):
    return [(round(a, 1), round(b, 1)) for a, b in q]


# ---------------- Executivo: cais e curvas ----------------
def ler_executivo(fn):
    doc = ezdxf.readfile(fn)
    cam = {"cais": [], "curvas": []}
    for e in disassemble.recursive_decompose(doc.modelspace()):
        lay, alvo = e.dxf.layer, None
        if lay == "CAIS" and e.dxftype() == "HATCH":
            alvo = "cais"
        elif lay.endswith("_00") and e.dxftype() == "LWPOLYLINE":
            try:
                cota = int(lay.split("_")[0])
            except ValueError:
                cota = None
            if cota is not None and cota <= 0 and cota % 2 == 0:
                alvo = "curvas"
        if not alvo:
            continue
        for q in pontos(e):
            if len(q) >= 2 and dentro(q):
                item = {"p": r1(simplificar(q, 1.2 if alvo == "curvas" else 0.4))}
                if alvo == "curvas":
                    item["cota"] = lay.split("_")[0]
                cam[alvo].append(item)
    return cam


# ---------------- Arranjo: malha, platôs, talude ----------------
def ler_arranjo(fn):
    doc = ezdxf.readfile(fn)
    msp = doc.modelspace()
    # rótulos das células e círculos centrais
    circ = np.array([(c.dxf.center.x, c.dxf.center.y) for c in msp.query("CIRCLE") if abs(c.dxf.radius - 3.04) < 0.05])
    centros = {}
    for a in msp.query("ATTDEF"):
        tag = a.dxf.tag.strip().upper()
        if not re.fullmatch(r"\d{1,2}[A-Z]", tag):
            continue
        ap = a.dxf.align_point if a.dxf.hasattr("align_point") else a.dxf.insert
        p = np.array([ap.x, ap.y + a.dxf.height / 2])
        d = np.hypot(*(circ - p).T)
        k = int(d.argmin())
        centros[tag] = circ[k] if d[k] < 3 else p + np.array([0.10, -0.12])   # desvio médio rótulo->círculo
    # reticulado ajustado por bloco: centro = P0 + n*a + i*b
    malha, blocos, angs = {}, [], []
    for b in BLOCOS:
        A, B, tags = [], [], []
        for t, c in centros.items():
            n, l = int(t[:-1]), t[-1]
            if n in b["nums"] and l in b["letras"]:
                A.append([1, n, b["letras"].index(l)]); B.append(c); tags.append(t)
        A, B = np.array(A, float), np.array(B)
        sol = np.linalg.lstsq(A, B, rcond=None)[0]
        p0, va, vb = sol
        res = np.hypot(*(A @ sol - B).T)
        angs.append(math.degrees(math.atan2(va[1], va[0])))
        print(f"  bloco {b['id']}: {len(tags)} células, passo {np.hypot(*va):.2f} x {np.hypot(*vb):.2f} m, "
              f"ângulo {angs[-1]:.2f}°, resíduo médio {res.mean():.2f} m (máx {res.max():.2f})")
        for t, (_, n, i) in zip(tags, A):
            c = p0 + n * va + i * vb
            cantos = [c + sa * va / 2 + sb * vb / 2 for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            malha[t] = {"c": [round(c[0], 2), round(c[1], 2)], "p": [[round(x, 2), round(y, 2)] for x, y in cantos], "bloco": b["id"]}
        blocos.append({"id": b["id"], "nome": b["nome"], "aprox": False})
    # Junção Norte × Sul: no desenho a coluna X da malha Norte (9X, 10X) fica meia célula sobre
    # 4A/5A da malha Sul e fora do reticulado Norte (~1,8 m). Nessas células usa o círculo do desenho.
    sul = [np.array(m["c"]) for m in malha.values() if m["bloco"] == "sul"]
    for t, m in malha.items():
        c = np.array(m["c"])
        if m["bloco"] == "norte" and min(np.hypot(*(s - c)) for s in sul) < 8:
            d = centros[t] - c
            m["c"] = [round(c[0] + d[0], 2), round(c[1] + d[1], 2)]
            m["p"] = [[round(x + d[0], 2), round(y + d[1], 2)] for x, y in m["p"]]
            m["sobrepoe"] = True
            print(f"  {t}: deslocado {np.hypot(*d):.2f} m para o círculo do desenho (sobrepõe a malha Sul)")
    # platôs pelas tabelas de coordenadas
    textos = [(e.plain_text().strip(), e.dxf.insert.x, e.dxf.insert.y)
              for e in disassemble.recursive_decompose(msp) if e.dxftype() == "MTEXT"]
    platos = []
    for t, x, y in textos:
        m = re.search(r"PLAT[ÔO]\s*(-?\d+)[,.]?(\d*)\s*m", t, re.I)
        if not m:
            continue
        cota = m[1]
        linhas = {}
        for s, xx, yy in textos:          # linhas da tabela: abaixo do título, colunas PONTO/ESTE/NORTE
            if y - 70 < yy < y - 3 and abs(xx - x) < 80:
                linhas.setdefault(round(yy, 1), {})[round(xx, 1)] = s
        pts = []
        for yy in sorted(linhas, reverse=True):
            cols = [linhas[yy][k] for k in sorted(linhas[yy])]
            if len(cols) == 3 and re.fullmatch(r"\d{2}", cols[0]):
                try:
                    pts.append((int(cols[0]), float(cols[1]), float(cols[2])))
                except ValueError:
                    pass
            elif pts:
                break                       # fim da tabela
        if len(pts) >= 3:
            pts.sort()
            q = [(round(e_, 2), round(n_, 2)) for _, e_, n_ in pts]
            platos.append({"p": q + [q[0]], "cota": cota})
    # limite externo do talude e hachuras do talude
    crista, talude = [], []
    for e in disassemble.recursive_decompose(msp):
        if e.dxf.layer == "C-TOPO-GRAD" and e.dxftype() == "POLYLINE":
            for q in pontos(e):
                crista.append({"p": r1(simplificar(q, 0.3))})
        elif e.dxf.layer == "0" and e.dxftype() in ("LWPOLYLINE", "LINE"):
            for q in pontos(e):
                if len(q) == 2 and dentro(q, 553500, 553720, 8567700, 8568060) and math.dist(*q) > 3:
                    talude.append({"p": r1(q)})
    vertices = [(round(i.dxf.insert.x, 2), round(i.dxf.insert.y, 2)) for i in msp.query("INSERT") if i.dxf.name == "PCOORDENADA"]
    return malha, blocos, float(np.mean(angs)), platos, crista, talude, vertices


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--arranjo", required=True)
    ap.add_argument("--executivo", required=True)
    a = ap.parse_args()
    malha, blocos, ang, platos, crista, talude, vertices = ler_arranjo(a.arranjo)
    ex = ler_executivo(a.executivo)
    dados = {
        "fonte": os.path.basename(a.arranjo),
        "malha": malha,
        "blocos": blocos,
        "camadas": {"cais": ex["cais"], "plato": platos, "crista": crista, "talude": talude, "curvas": ex["curvas"]},
        "vertices": vertices,
        "angulo": round(ang, 3),
    }
    saida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mapa_base.js")
    with open(saida, "w", encoding="utf-8") as f:
        f.write("// Gerado por gerar_mapa_base.py - nao editar a mao\nwindow.MAPA_BASE = ")
        json.dump(dados, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print({k: len(v) for k, v in dados["camadas"].items()}, "platôs:", [p["cota"] for p in platos],
          "células:", len(malha), "ângulo:", round(ang, 2), "->", saida, os.path.getsize(saida))


if __name__ == "__main__":
    main()
