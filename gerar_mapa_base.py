"""Gera mapa_base.js (geometria real, coordenadas UTM SIRGAS 2000 24S) para o painel de dragagem.

Fontes:
- DXF convertido (ODA File Converter) de WS-F3-CON-ENG-GEN-DRA-DWG-00001-A.dwg
  (Projeto Executivo / 03. DRAGAGEM): cais, platôs, crista dos taludes, vértices PCOORDENADA.
- Malha de quadrantes: georreferenciada a partir da planta da Náutica
  (imagem na planilha WS-F3 - CSD - CICLO DA DRAGAEM - NÁUTICA - R01.xlsx),
  usando a quadrícula UTM de 100 m e os vértices dos platôs como controle.
  Células de 10 m, girada -18,2° (alinhada ao cais).

Uso: python gerar_mapa_base.py "<caminho do DXF convertido>"
"""
import json
import math
import os
import sys

import ezdxf
from ezdxf import disassemble

# ---------------- Malha de quadrantes ----------------
ANG = math.radians(-19.0)                       # direção dos números (afastando do cais) = bordas dos platôs no DXF
N_HAT = (math.cos(ANG), math.sin(ANG))
L_HAT = (N_HAT[1], -N_HAT[0])                   # direção das letras (ao longo do cais, para o sul)
O = (553542.9, 8567799.4)                       # origem do referencial (u=4, v=4)
CEL = 10.0
LETRAS = "ABCDEFGHIJKLMNOPQRSTUVWX"

# Cada bloco ocupa um retângulo (u_a..u_b) x (v_a..v_b) do referencial girado, encaixado nos
# vértices PCOORDENADA do platô correspondente (mesma divisão da planta da Náutica):
#  - Sul: números 4-8 x letras A-I cobrindo o platô -14;
#  - Sul (-8): números 1-3 x letras A-F; colunas 2-3 sobre o platô -8, coluna 1 no talude entre platôs;
#  - Norte: números 9-17 x letras A-X cobrindo o platô -15 (divisão aproximada: rótulos ilegíveis).
BLOCOS = [
    {"id": "sul",   "nome": "Sul (platô -14)", "nums": range(4, 9),  "letras": "ABCDEFGHI", "u": (3.41, 8.41),  "v": (0.08, 10.58),   "aprox": False},
    {"id": "sul5",  "nome": "Sul (platô -8)",  "nums": range(1, 4),  "letras": "ABCDEF",    "u": (8.41, 11.41), "v": (3.08, 10.58),   "aprox": False},
    {"id": "norte", "nome": "Norte (platô -15)", "nums": range(9, 18), "letras": LETRAS,    "u": (3.42, 11.92), "v": (-23.92, -2.92), "aprox": True},
]


def mundo(u, v):
    return (round(O[0] + (u - 4) * CEL * N_HAT[0] + (v - 4) * CEL * L_HAT[0], 2),
            round(O[1] + (u - 4) * CEL * N_HAT[1] + (v - 4) * CEL * L_HAT[1], 2))


def malha():
    out = {}
    for b in BLOCOS:
        nums = list(b["nums"])
        du = (b["u"][1] - b["u"][0]) / len(nums)
        dv = (b["v"][1] - b["v"][0]) / len(b["letras"])
        for j, n in enumerate(nums):
            for i, l in enumerate(b["letras"]):
                u0, v0 = b["u"][0] + j * du, b["v"][0] + i * dv
                p = [mundo(u0, v0), mundo(u0 + du, v0), mundo(u0 + du, v0 + dv), mundo(u0, v0 + dv)]
                out[f"{n}{l}"] = {"c": mundo(u0 + du / 2, v0 + dv / 2), "p": p, "bloco": b["id"]}
    return out


# ---------------- Geometria do DXF ----------------
X0, X1, Y0, Y1 = 553400, 553800, 8567640, 8568160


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
    if t == "HATCH":
        r = []
        for p in e.paths:
            v = getattr(p, "vertices", None)
            if v:
                r.append([(x[0], x[1]) for x in v])
        return r
    return []


def dentro(q):
    xs = [a for a, _ in q]
    ys = [b for _, b in q]
    return not (max(xs) < X0 or min(xs) > X1 or max(ys) < Y0 or min(ys) > Y1)


def main():
    dxf = sys.argv[1]
    doc = ezdxf.readfile(dxf)
    camadas = {"cais": [], "plato": [], "crista": [], "curvas": []}
    vertices = []
    for e in disassemble.recursive_decompose(doc.modelspace()):
        lay = e.dxf.layer
        if e.dxftype() in ("TEXT",) and lay == "0":
            pass
        alvo = None
        if lay == "CAIS" and e.dxftype() == "HATCH":
            alvo = "cais"
        elif lay.startswith("DRAGAGEM -") and e.dxftype() == "HATCH":
            alvo = "plato"
        elif lay == "2" and e.dxftype() in ("LWPOLYLINE", "POLYLINE"):
            alvo = "crista"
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
            if len(q) < 2 or not dentro(q):
                continue
            s = [(round(a, 1), round(b, 1)) for a, b in simplificar(q, 0.4 if alvo != "curvas" else 1.2)]
            item = {"p": s}
            if alvo == "plato":
                item["cota"] = lay.replace("DRAGAGEM ", "")
            if alvo == "curvas":
                item["cota"] = lay.split("_")[0]
            camadas[alvo].append(item)
    # vértices PCOORDENADA (platô -5 não tem hatch: monta pelo grupo de 4 pontos)
    for e in doc.modelspace().query("INSERT"):
        if e.dxf.name == "PCOORDENADA":
            vertices.append((round(e.dxf.insert.x, 2), round(e.dxf.insert.y, 2)))
    # platôs sem hatch no DWG: montados pelos 4 vértices PCOORDENADA (cotas conforme aba "Cotas de dragagem")
    for cota, (xa, xb, ya, yb) in {"-8": (553570, 553620, 8567710, 8567791),
                                   "-13": (553665, 553720, 8568045, 8568095)}.items():
        g = [p for p in vertices if xa < p[0] < xb and ya < p[1] < yb]
        if len(g) == 4:
            cx = sum(p[0] for p in g) / 4
            cy = sum(p[1] for p in g) / 4
            g.sort(key=lambda p: math.atan2(p[1] - cy, p[0] - cx))
            camadas["plato"].append({"p": g + [g[0]], "cota": cota})
    dados = {
        "fonte": os.path.basename(dxf),
        "malha": malha(),
        "blocos": [{k: v for k, v in b.items() if k in ("id", "nome", "aprox")} for b in BLOCOS],
        "camadas": camadas,
        "vertices": vertices,
        "angulo": math.degrees(ANG),
    }
    saida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "mapa_base.js")
    with open(saida, "w", encoding="utf-8") as f:
        f.write("// Gerado por gerar_mapa_base.py - nao editar a mao\nwindow.MAPA_BASE = ")
        json.dump(dados, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")
    print({k: len(v) for k, v in camadas.items()}, "celulas:", len(dados["malha"]), "->", saida, os.path.getsize(saida))


if __name__ == "__main__":
    main()
