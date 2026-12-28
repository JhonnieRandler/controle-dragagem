"""Gera mapa_base.js (geometria real, coordenadas UTM SIRGAS 2000 24S) para o painel de dragagem.

Fontes:
- ARRANJO da topografia (ACAD-WS-F3-CON-CON-GCO-DRA-DWG-00001-R01-ARRANJO), convertido para DXF:
    * malha de quadrantes: rótulos (ATTDEF '1A', '9O'...) e círculos no centro de cada célula;
    * platôs: tabelas "COORDENADAS DOS PONTOS (PLATÔ -12,00m / -5,00m)";
    * limite externo do talude (camada C-TOPO-GRAD) e hachuras do talude.
- Projeto Executivo de dragagem (WS-F3-CON-ENG-GEN-DRA-DWG-00001-A), convertido para DXF:
    * cais e curvas batimétricas.

- Plano de dragagem (opcional, ACAD-PLANO DE DRAGAGEM REV 03), convertido para DXF — aplicado por cima do arranjo:
    * blocos com 3+ rótulos movidos são refeitos. REV 03: malha do platô -5 refeita (1A-3F): colunas 2-3 dentro
      do platô (10 m cada), coluna 1 = faixa de 10 m a oeste; linhas A-F = 6 partes iguais do comprimento do platô
      (o desenho não traça linhas entre as letras: os traços ali são a hachura de talude 'simb_aterro');
    * tabelas de platô que o arranjo não tem (REV 03: "PLATÔ -12,00m NORTE", na área da antiga cota -13);
    * malha N1-N35 sobre esse platô (bloco "norte": bacia Norte e, por decisão do usuário em 07/12/2026, atividade
      da cota -15 Norte até o cronograma ser atualizado — a cota -13 não será mais dragada);
    * talude: crista e traços do plano, com a faixa nova em volta da área N.

- Quadrículos R03 (opcional, ACAD-WS-F3-CON-CON-GCO-DRA-DWG-00001-R03 QUADRICULOS), convertido para DXF — por último:
    * malha Norte e N refeitas pela grade de 10 m do desenho; N36-N65 novas, recortadas pelo limite novo de dragagem
      (ver aplicar_quadriculos).

- Arranjo Geral de dragagem A2 (opcional, WS-F3-CON-ENG-GEN-DRA-DWG-00001-A2, novo plano) — por último, substitui
  platôs e talude: hachuras do bloco "123" (cor 85 = -12, 11 = -10 Norte, 215 = -10 Sul), crista = polilinha fechada
  C-TOPO-FEAT e traços do talude = linhas C-TOPO-FEAT. O DXF tem 44 MB: a 1ª leitura grava cad/A2-areas.json, que
  pode ser passado no lugar dele.

- Novo plano RA2-B (opcional, ACAD-WS-F3-CON-ENG-GEN-DRA-DWG-00001-RA2-B NOVO PLANO) — por último, refaz a malha toda
  com as células desenhadas (ver aplicar_novo_plano): B1-B30 (-10 Norte), N66-N88, T1-T19 (talude) e A1/A3 (-10 Sul).

Uso (DWG -> DXF com o ODA File Converter):
  python gerar_mapa_base.py --arranjo cad/ARRANJO-R01-topografia.dxf       --executivo cad/WS-F3-CON-ENG-GEN-DRA-DWG-00001-A.dxf --plano cad/PLANO-DRAGAGEM-REV03.dxf \
      --quadriculos cad/QUADRICULOS-R03.dxf --a2 cad/A2-areas.json \
      --novo-plano cad/PLANO-RA2-B.dxf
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


def tabelas_plato(msp):
    textos = [(e.plain_text().strip(), e.dxf.insert.x, e.dxf.insert.y)
              for e in disassemble.recursive_decompose(msp) if e.dxftype() == "MTEXT"]
    out = []
    for t, x, y in textos:
        m = re.search(r"COORDENADAS DOS PONTOS\s*\(PLAT[ÔO]\s*(-?\d+)[,.]?\d*\s*m\s*([A-ZÇÃÕ ]*)\)", t, re.I)
        if not m:
            continue
        linhas = {}
        for s_, xx, yy in textos:
            if y - 150 < yy < y - 1 and abs(xx - x) < 90:
                linhas.setdefault(round(yy, 1), {})[round(xx, 1)] = s_
        pts = []
        for yy in sorted(linhas, reverse=True):
            cols = [linhas[yy][k] for k in sorted(linhas[yy])]
            if len(cols) == 3 and re.fullmatch(r"\d{2}", cols[0]):
                try:
                    pts.append((int(cols[0]), float(cols[1]), float(cols[2])))
                except ValueError:
                    pass
            elif pts:
                break
        if len(pts) >= 3:
            q = [(round(e_, 2), round(n_, 2)) for _, e_, n_ in sorted(pts)]
            out.append({"p": q + [q[0]], "cota": m[1], "nome": m[2].strip().title() or None})
    return out


def rotulos(msp):
    rot = {}
    for a in msp.query("ATTDEF"):
        t = a.dxf.tag.strip().upper()
        if not re.fullmatch(r"\d{1,2}[A-Z]", t):
            continue
        ap = a.dxf.align_point if a.dxf.hasattr("align_point") else a.dxf.insert
        rot.setdefault(t, set()).add((round(ap.x, 2), round(ap.y, 2), a.dxf.get("color", 256)))
    return rot


def dentro_pol(p, pol):
    """Ponto dentro do polígono (par-ímpar)."""
    x, y, ok = p[0], p[1], False
    for (x1, y1), (x2, y2) in zip(pol, pol[1:] + pol[:1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1):
            ok = not ok
    return ok


def malha_n(msp, pl):
    """REV 03: malha N1-N35 sobre o platô -12 Norte (área da antiga cota -13). Células de 10 m entre as linhas
    vermelhas (cor 1) do desenho: 7 colunas ao longo de 02->03 e 5 linhas de 02 para 01; N1 no canto 02,
    numeração por linha (N1-N7, N8-N14...). A coluna N7/N14.../N35 passa do platô e entra no talude."""
    rot = {}
    for a in msp.query("ATTDEF"):
        t = a.dxf.tag.strip().upper()
        if re.fullmatch(r"N\d{1,2}", t):
            ap = a.dxf.align_point if a.dxf.hasattr("align_point") else a.dxf.insert
            rot[t] = np.array([ap.x, ap.y + a.dxf.height / 2])
    if not rot:
        return {}
    P = [np.array(q) for q in pl["p"][:4]]                  # 01, 02, 03, 04
    O, u, v = P[1], (P[2] - P[1]) / np.linalg.norm(P[2] - P[1]), (P[0] - P[1]) / np.linalg.norm(P[0] - P[1])
    loc = lambda q: ((q - O) @ u, (q - O) @ v)
    ver = []                                               # linhas vermelhas paralelas a v (separam colunas)
    for e in disassemble.recursive_decompose(msp):
        if e.dxftype() in ("LINE", "LWPOLYLINE") and e.dxf.color == 1:
            for q in pontos(e):
                for a, b in zip(q, q[1:]):
                    a, b = np.array(a), np.array(b); d = b - a; L = np.linalg.norm(d)
                    if L > 30 and abs(d / L @ v) > 0.98 and -5 < loc((a + b) / 2)[0] < 80 and -5 < loc((a + b) / 2)[1] < 60:
                        ver.append(sorted([a, b], key=lambda x: loc(x)[1]))
    ver.sort(key=lambda s_: loc(s_[0])[0])
    (A0, A1), (B0, B1) = ver[0], ver[-1]                    # bordas da malha: lado 02-01 e lado oposto
    nc = max((int(t[1:]) - 1) % 7 for t in rot) + 1; nl = (len(rot) + nc - 1) // nc
    pt = lambda s_, t_: (A0 + (B0 - A0) * s_) * (1 - t_) + (A1 + (B1 - A1) * s_) * t_   # bilinear no quadro
    malha = {}
    for t, r in rot.items():
        k = int(t[1:]) - 1; j, i = k % nc, k // nc
        cantos = [pt(j / nc, i / nl), pt((j + 1) / nc, i / nl), pt((j + 1) / nc, (i + 1) / nl), pt(j / nc, (i + 1) / nl)]
        c = sum(cantos) / 4
        assert dentro_pol(tuple(r), [tuple(x) for x in cantos]), f"rótulo {t} fora da sua célula"
        malha[t] = {"c": [round(c[0], 2), round(c[1], 2)], "p": [[round(x, 2), round(y, 2)] for x, y in cantos], "bloco": "norte"}
    print(f"  plano: malha N refeita com {len(malha)} células ({nc} x {nl}), passo "
          f"{np.linalg.norm(B0 - A0) / nc:.2f} x {np.linalg.norm(A1 - A0) / nl:.2f} m")
    return malha


def talude_plano(msp, celulas=()):
    """Talude do plano: crista = limite externo da hachura azul (cor 170) — a hachura principal e a nova, em volta da
    área N; trechos da crista antiga que ficaram dentro da área nova (ou a menos de 4 m dela) saem. Hachuras do talude =
    traços cor 42, menos os que sobraram do talude antigo dentro das células novas (celulas: polígonos)."""
    from ezdxf import path as zpath
    hs = []
    for e in disassemble.recursive_decompose(msp):
        if e.dxftype() == "HATCH" and e.dxf.color == 170:
            ps = [[(q.x, q.y) for q in p.flattening(0.2)] for p in zpath.from_hatch(e)]
            hs.append(max(ps, key=len))
    if len(hs) < 2:
        return None
    hs.sort(key=len, reverse=True)
    princ, novas = hs[0], hs[1:]
    # contorno da hachura nova preenchido: o caminho é um anel aberto, então "dentro" = dentro do fecho convexo
    def fecho(q):
        q = sorted(set(q)); cr = lambda o, a, b: (a[0]-o[0])*(b[1]-o[1]) - (a[1]-o[1])*(b[0]-o[0]); lo, hi = [], []
        for p in q:
            while len(lo) > 1 and cr(lo[-2], lo[-1], p) <= 0: lo.pop()
            lo.append(p)
        for p in reversed(q):
            while len(hi) > 1 and cr(hi[-2], hi[-1], p) <= 0: hi.pop()
            hi.append(p)
        return lo[:-1] + hi[:-1]
    # anda na crista principal; onde ela entra na área nova, segue a borda externa da hachura nova e volta
    cr = list(princ)
    for anel in novas:
        f = fecho(anel); n = len(cr)
        den = [dentro_pol(p, f) for p in cr]
        if not any(den) or all(den):
            continue
        k = next(i for i in range(n) if not den[i])            # gira a lista para começar fora
        cr, den = cr[k:] + cr[:k], den[k:] + den[:k]
        i0 = den.index(True); i1 = n - 1 - den[::-1].index(True)   # trecho de dentro (um só, contíguo)
        A = np.array(anel); m = len(anel)
        a = int(np.hypot(*(A - cr[i0 - 1]).T).argmin()); b = int(np.hypot(*(A - cr[(i1 + 1) % n]).T).argmin())
        ida = [anel[(a + t) % m] for t in range((b - a) % m + 1)]
        volta = [anel[(a - t) % m] for t in range((a - b) % m + 1)]
        fora = lambda r: sum(math.dist(p, q) for p, q in zip(r, r[1:]))   # borda externa = caminho mais longo
        cr = cr[:i0] + (ida if fora(ida) >= fora(volta) else volta) + cr[i1 + 1:]
    while len(cr) > 3 and math.dist(cr[0], cr[-1]) < 0.01: cr.pop()
    sc = simplificar(cr, 0.3); crista = [{"p": r1(sc + sc[:1])}]       # (aberto no DP: pontas iguais zeram a reta)
    talude = []
    for e in disassemble.recursive_decompose(msp):
        if e.dxf.layer == "0" and e.dxf.color == 42 and e.dxftype() in ("LWPOLYLINE", "LINE"):
            for q in pontos(e):
                m = ((q[0][0] + q[1][0]) / 2, (q[0][1] + q[1][1]) / 2)
                if len(q) == 2 and dentro(q, 553500, 553720, 8567700, 8568110) and math.dist(*q) > 3                         and not any(dentro_pol(m, c) for c in celulas):
                    talude.append({"p": r1(q)})
    print(f"  plano: talude com {len(crista)} trechos de crista e {len(talude)} traços")
    return crista, talude


def aplicar_plano(fn, fn_arranjo, malha, platos):
    """Atualiza a malha e os platôs com o plano de dragagem (ver docstring do módulo)."""
    msp = ezdxf.readfile(fn).modelspace()
    rot = rotulos(msp)
    rot0 = {t: next(iter(ps))[:2] for t, ps in rotulos(ezdxf.readfile(fn_arranjo).modelspace()).items()}
    # deslocamento rótulo -> centro, medido nas células que têm um rótulo só, na mesma posição do arranjo
    desl = []
    for t, ps in rot.items():
        if t in malha and len({(x, y) for x, y, _ in ps}) == 1:
            x, y, _ = next(iter(ps)); desl.append(np.array(malha[t]["c"]) - np.array([x, y]))
    desl = np.median(np.array(desl), axis=0)
    ref = {t: np.array(p) for t, p in rot0.items()}                          # posição do rótulo no arranjo
    # rótulo que saiu do lugar = célula nova. Na REV 03 sobraram cópias de uma renumeração intermediária
    # (cor 7, deslocadas uma letra); valem as da cor mais frequente entre os rótulos movidos.
    longe = {t: [(x, y, c) for x, y, c in ps if t not in ref or np.hypot(x - ref[t][0], y - ref[t][1]) > 0.5] for t, ps in rot.items()}
    cores = [c for l in longe.values() for _, _, c in l]
    cor = max(set(cores), key=cores.count) if cores else None
    novos = {t: np.mean(np.array([(x, y) for x, y, c in l if c == cor]), axis=0) + desl
             for t, l in longe.items() if any(c == cor for _, _, c in l)}
    for b in BLOCOS:
        tags = [t for t in novos if int(t[:-1]) in b["nums"] and t[-1] in b["letras"]]
        if len(tags) < 3:          # rótulo só empurrado no desenho (REV 03: 16H, 2 m, para não encostar no 15H)
            if tags: print(f"  plano: bloco {b['id']}: {', '.join(tags)} só mudou o rótulo de lugar — malha mantida")
            continue
        A = np.array([[1, int(t[:-1]), b["letras"].index(t[-1])] for t in tags], float)
        B = np.array([novos[t] for t in tags])
        sol = np.linalg.lstsq(A, B, rcond=None)[0]; p0, va, vb = sol
        res = np.hypot(*(A @ sol - B).T)
        # REV 03, platô -5: os rótulos não ficam no centro das células; as linhas do desenho dividem o próprio
        # platô (tabela de coordenadas) em 6 linhas (A-F) x 2 colunas (2 e 3), e a coluna 1 é a faixa de mesma
        # largura logo a oeste do platô. A malha sai dos vértices do platô; os rótulos só conferem.
        pl = next((q for q in platos if q["cota"] == "-5"), None) if b["id"] == "sul5" else None
        if pl:
            P = np.array(pl["p"][:4]); va = (P[1] - P[0]) / 2; vb = (P[3] - P[0]) / 6
            p0 = P[0] + va / 2 + vb / 2 - 2 * va                      # centro de 2A = P0 + va/2 + vb/2
            res = np.hypot(*(np.array([p0 + int(t[:-1]) * va + b["letras"].index(t[-1]) * vb for t in tags]) - B).T)
        print(f"  plano: bloco {b['id']} refeito com {len(tags)} células, passo {np.hypot(*va):.2f} x {np.hypot(*vb):.2f} m, "
              f"rótulo a {res.mean():.2f} m do centro em média (máx {res.max():.2f})")
        for t in [t for t in malha if malha[t]["bloco"] == b["id"]]:
            del malha[t]
        for t in tags:
            n, i = int(t[:-1]), b["letras"].index(t[-1])
            c = p0 + n * va + i * vb
            cantos = [c + sa * va / 2 + sb * vb / 2 for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            malha[t] = {"c": [round(c[0], 2), round(c[1], 2)], "p": [[round(x, 2), round(y, 2)] for x, y in cantos], "bloco": b["id"]}
    # platôs que o arranjo não tem
    for p in tabelas_plato(msp):
        if not any(q["p"] == p["p"] for q in platos):
            platos.append(p); print(f"  plano: platô {p['cota']} {p['nome'] or ''} acrescentado ({len(p['p']) - 1} vértices)")
    pn = next((q for q in platos if (q.get("nome") or "").lower() == "norte"), None)
    mn = malha_n(msp, pn) if pn else {}
    malha.update(mn)
    return malha, platos, talude_plano(msp, [[tuple(x) for x in c["p"]] for c in mn.values()])


# ---------------- Desenho de quadrículos (R03) ----------------
def _faces(segs, snap=0.02):
    """Faces fechadas de um conjunto de segmentos (corta nos cruzamentos e percorre o grafo planar)."""
    def inter(a, b, c, d):
        r, s_ = (b[0] - a[0], b[1] - a[1]), (d[0] - c[0], d[1] - c[1]); den = r[0] * s_[1] - r[1] * s_[0]
        if abs(den) < 1e-9:
            return None
        t = ((c[0] - a[0]) * s_[1] - (c[1] - a[1]) * s_[0]) / den; u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
        return (t, u) if -1e-6 <= t <= 1 + 1e-6 and -1e-6 <= u <= 1 + 1e-6 else None
    cortes = [[0, 1] for _ in segs]
    for i in range(len(segs)):
        for j in range(i + 1, len(segs)):
            r = inter(*segs[i], *segs[j])
            if r: cortes[i].append(r[0]); cortes[j].append(r[1])
    key = lambda q: (round(q[0] / snap), round(q[1] / snap))
    pos, adj = {}, {}
    for (a, b), ts in zip(segs, cortes):
        P = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for t in sorted(set(ts))]
        for q1, q2 in zip(P, P[1:]):
            k1, k2 = key(q1), key(q2)
            if k1 != k2:
                pos.setdefault(k1, q1); pos.setdefault(k2, q2)
                adj.setdefault(k1, set()).add(k2); adj.setdefault(k2, set()).add(k1)
    ang = lambda u, v: math.atan2(pos[v][1] - pos[u][1], pos[v][0] - pos[u][0])
    srt = {u: sorted(vs, key=lambda v: ang(u, v)) for u, vs in adj.items()}
    usados, F = set(), []
    for u in srt:
        for v in srt[u]:
            face, a, b = [], u, v
            while (a, b) not in usados and len(face) < 5000:
                usados.add((a, b)); face.append(pos[a])
                L = srt[b]; a, b = b, L[(L.index(a) - 1) % len(L)]
            if len(face) > 2:
                A = sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(face, face[1:] + face[:1])) / 2
                if A > 0.5: F.append((A, face))
    return F


def _recorta(pol, a, b):
    """Sutherland-Hodgman: parte de pol à esquerda da reta a->b."""
    lado = lambda q: (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])
    out = []
    for p, q in zip(pol, pol[1:] + pol[:1]):
        sp, sq = lado(p), lado(q)
        if sp >= 0: out.append(p)
        if (sp >= 0) != (sq >= 0):
            t = sp / (sp - sq); out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
    return out


def aplicar_quadriculos(fn, malha):
    """R03 QUADRÍCULOS (ACAD-WS-F3-CON-CON-GCO-DRA-DWG-00001-R03): a malha Norte (9A-16G...) e a N (N1-N65) são uma só
    grade de 10,00 m, desenhada em linhas vermelhas (cor 1). A grade sai das células inteiras do desenho (ajuste exato);
    toda célula Norte/N vira o quadrado da grade que contém o seu rótulo. Novas na R03: N36-N65, na faixa nova a leste
    e no canto sudeste; as que encostam no limite novo de dragagem (polilinha cor 2) são recortadas por ele. Saem 11M, 12M,
    13L, 14J, 15I, 16H e 17A-17G, que viraram N58, N57, N56, N55, N54, N53 e N45-N51."""
    msp = ezdxf.readfile(fn).modelspace()
    xa, xb, ya, yb = 553560, 553740, 8567860, 8568110
    segs = []
    for e in disassemble.recursive_decompose(msp):
        if e.dxftype() in ("LINE", "LWPOLYLINE") and e.dxf.layer == "0" and e.dxf.color == 1:
            for q in pontos(e):
                segs += [(a, b) for a, b in zip(q, q[1:]) if math.dist(a, b) > 0.05
                         and any(xa < x < xb and ya < y < yb for x, y in (a, b))]
    F = _faces(segs)
    LET = BLOCOS[2]["letras"]
    rot = {}
    for a in msp.query("ATTDEF"):
        t = a.dxf.tag.strip().upper()
        m_ = re.fullmatch(r"(\d{1,2})([A-Z])", t)
        if re.fullmatch(r"N\d{1,2}", t) or (m_ and 9 <= int(m_[1]) <= 17 and m_[2] in LET):
            ap = a.dxf.align_point if a.dxf.hasattr("align_point") else a.dxf.insert
            rot.setdefault(t, (ap.x, ap.y + a.dxf.height / 2))
    # índice na grade: Norte = (número, letra); N1-N35 = 7 colunas x 5 linhas, deslocadas (+9, -5) da Norte
    def idx(t):
        if t[0] == "N":
            k = int(t[1:]) - 1
            return (9 + k % 7, -5 + k // 7) if k < 35 else None
        return (int(t[:-1]), LET.index(t[-1]))
    A, B = [], []
    for t, p in rot.items():
        ij = idx(t)
        c = [f for f in F if ij and dentro_pol(p, f[1])]
        if c:
            ar, pts = min(c)
            if len(pts) == 4 and 99 < ar < 101.5:
                A.append([1, *ij]); B.append(np.mean(pts, axis=0))
    A, B = np.array(A, float), np.array(B)
    sol = np.linalg.lstsq(A, B, rcond=None)[0]; p0, va, vb = sol
    res = np.hypot(*(A @ sol - B).T)
    assert res.max() < 0.05, f"grade do R03 irregular ({res.max():.2f} m)"
    # limite novo: polilinha fechada cor 2; borda externa = trecho dela no fecho convexo (sentido anti-horário)
    lim = next(q for e in msp.query("LWPOLYLINE") if e.dxf.color == 2 and e.dxf.layer == "0" for q in pontos(e) if len(q) > 6)
    lim = [tuple(q) for q in lim]
    if lim[0] == lim[-1]: lim = lim[:-1]
    # fecho convexo (anti-horário); borda = fecho sem a aresta que não é lado da polilinha (a que fecha a área por dentro)
    pts = sorted(set(lim)); cruz = lambda o, a_, b_: (a_[0] - o[0]) * (b_[1] - o[1]) - (a_[1] - o[1]) * (b_[0] - o[0])
    inf, sup = [], []
    for q in pts:
        while len(inf) >= 2 and cruz(inf[-2], inf[-1], q) <= 0: inf.pop()
        inf.append(q)
    for q in reversed(pts):
        while len(sup) >= 2 and cruz(sup[-2], sup[-1], q) <= 0: sup.pop()
        sup.append(q)
    fecho = inf[:-1] + sup[:-1]
    lados = {frozenset(e_) for e_ in zip(lim, lim[1:] + lim[:1])}
    k = next(i for i in range(len(fecho)) if frozenset((fecho[i], fecho[(i + 1) % len(fecho)])) not in lados)
    borda = [fecho[(k + 1 + j) % len(fecho)] for j in range(len(fecho))]
    novas = {t for t in rot if t[0] == "N" and int(t[1:]) > 35}
    print("  quadrículos R03: limite novo, borda externa:", [(round(x, 1), round(y, 1)) for x, y in borda])
    antes = {t for t, c in malha.items() if c["bloco"] == "norte"}
    for t in antes:
        del malha[t]
    for t, p in rot.items():
        S = np.array([va, vb]).T
        f = np.linalg.solve(S, np.array(p) - p0)
        ij = idx(t) or tuple(int(round(x)) for x in f)
        assert np.hypot(*(f - ij)) < 0.45, f"rótulo {t} fora da sua célula"
        c = p0 + ij[0] * va + ij[1] * vb
        pol = [tuple(c + sa * va / 2 + sb * vb / 2) for sa, sb in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        if t in novas:
            for a, b in zip(borda, borda[1:]):
                pol = _recorta(pol, a, b)
        assert len(pol) >= 3, f"célula {t} ficou fora do limite de dragagem"
        cc = np.mean(pol, axis=0)
        malha[t] = {"c": [round(cc[0], 2), round(cc[1], 2)], "p": [[round(x, 2), round(y, 2)] for x, y in pol], "bloco": "norte"}
    # nomes que saíram -> nome novo da mesma célula da grade (para os ciclos lançados antes da R03 continuarem no mapa)
    pos = {}
    for t, p in rot.items():
        f = np.linalg.solve(np.array([va, vb]).T, np.array(p) - p0); pos[idx(t) or tuple(int(round(x)) for x in f)] = t
    apelidos = {t: pos[idx(t)] for t in sorted(antes - set(rot)) if idx(t) in pos}
    print(f"  quadrículos R03: nomes antigos -> novos: {apelidos}")
    print(f"  quadrículos R03: grade {np.hypot(*va):.3f} x {np.hypot(*vb):.3f} m ajustada em {len(A)} células; "
          f"{len(rot)} células Norte/N ({len(novas)} novas); saíram: {', '.join(sorted(antes - set(rot))) or '-'}")
    return malha, lim, borda, [c["p"] for t, c in malha.items() if t in novas], apelidos


def ajustar_talude(crista, talude, lim, borda, novas):
    """Crista que atravessava a faixa nova (R03): os vértices dentro do fecho convexo da área nova saem e o
    buraco é fechado pela borda externa do limite, afastada para fora pela largura do talude ali (mediana da distância
    até a borda dos vértices de crista a menos de 15 m dela). Traços de talude dentro da área nova saem."""
    def dist_borda(q):
        best = 1e9
        for a, b in zip(borda, borda[1:]):
            a, b, q_ = np.array(a), np.array(b), np.array(q); d = b - a
            t = np.clip((q_ - a) @ d / (d @ d), 0, 1); best = min(best, np.linalg.norm(q_ - a - t * d))
        return best
    cen = np.mean(np.array(lim), axis=0)
    def externos(off):
        ext = []
        for k, q in enumerate(borda):
            q = np.array(q)                     # normal para fora: média das normais dos lados vizinhos
            nn = np.array([0.0, 0.0])
            for v in (borda[k - 1] if k > 0 else None, borda[k + 1] if k + 1 < len(borda) else None):
                if v is None: continue
                d = np.array(v) - q; m_ = np.array([d[1], -d[0]]) / np.linalg.norm(d)
                if m_ @ (q - cen) < 0: m_ = -m_
                nn += m_
            ext.append(tuple(q + nn / np.linalg.norm(nn) * off))
        return ext
    nova = []
    for c in crista:
        pts = [tuple(q) for q in c["p"]]
        if pts[0] == pts[-1]: pts = pts[:-1]
        fora = [not dentro_pol(q, borda) for q in pts]          # borda fechada = fecho convexo da área nova
        if all(fora):
            nova.append(c); continue
        perto = [dist_borda(q) for q, f in zip(pts, fora) if f and dist_borda(q) < 15]
        off = float(np.median(perto)) if perto else 3.0
        ext = externos(off)
        fora = [f and dist_borda(q) > off / 2 for q, f in zip(pts, fora)]   # rente à borda nova também sai
        r0 = next(k for k in range(len(pts)) if fora[k] and not fora[k - 1])      # começa logo depois de um buraco
        pts, fora = pts[r0:] + pts[:r0], fora[r0:] + fora[:r0]
        novo, k, n_bur = [], 0, 0
        while k < len(pts):
            if fora[k]:
                novo.append(pts[k]); k += 1; continue
            j = k
            while j < len(pts) and not fora[j]: j += 1
            a_, b_ = pts[k - 1], pts[j % len(pts)]
            ka = min(range(len(ext)), key=lambda x: math.dist(ext[x], a_)); kb = min(range(len(ext)), key=lambda x: math.dist(ext[x], b_))
            meio = ext[ka:kb + 1] if ka <= kb else ext[kb:ka + 1][::-1]
            novo += [q for q in meio if math.dist(q, a_) > 2 and math.dist(q, b_) > 2]
            n_bur += 1; k = j
        nova.append({"p": r1(novo + novo[:1])})
        print(f"  quadrículos R03: crista contornando a área nova ({n_bur} trecho(s), {sum(1 for f in fora if not f)} vértices "
              f"trocados pela borda afastada {off:.1f} m)")
    # traços do talude antigo que caíram dentro da área nova (algum ponto dentro do fecho dela) saem
    tal = [t for t in talude if not any(dentro_pol(tuple(q), borda) for q in t["p"] + [list(np.mean(np.array(t["p"]), axis=0))])]
    if len(tal) < len(talude): print(f"  quadrículos R03: {len(talude) - len(tal)} traços de talude dentro da área nova saíram")
    return nova, tal


def aplicar_novo_plano(fn, malha, folga=2):
    """RA2-B: cada rótulo fica com a face fechada das linhas da malha (cores 1, 2 e 42) que o contém. As linhas são esticadas
    'folga' m porque no desenho algumas param antes de encostar na vizinha. Rótulo fora da sua célula (as pequenas, na
    borda) pega a face livre mais próxima. Dois rótulos iguais (o desenho tem dois B5) viram uma célula só.
    Blocos: T1-T18 (talude entre a -12 e a -10 Norte) vão com a -10 Norte, como a coluna 1 e o T19 vão com a -10 Sul."""
    msp = ezdxf.readfile(fn).modelspace()
    segs = set()
    for e in disassemble.recursive_decompose(msp):
        if e.dxftype() in ("LINE", "LWPOLYLINE") and e.dxf.layer == "0" and e.dxf.color in (1, 2, 42):
            for q in pontos(e):
                for a, b in zip(q, q[1:]):
                    L = math.dist(a, b)
                    if L > 0.05 and dentro([a, b]):
                        d = ((b[0] - a[0]) / L * folga, (b[1] - a[1]) / L * folga)
                        a, b = (round(a[0] - d[0], 2), round(a[1] - d[1], 2)), (round(b[0] + d[0], 2), round(b[1] + d[1], 2))
                        segs.add((min(a, b), max(a, b)))
    def limpa(f):                                   # tira as pontas soltas (ida e volta na mesma linha) e os vértices alinhados
        k = lambda q: (round(q[0], 1), round(q[1], 1)); mudou = True
        while mudou and len(f) > 2:
            mudou = False
            for i in range(len(f)):
                a, b, c = f[i - 1], f[i], f[(i + 1) % len(f)]
                if k(a) == k(b) or k(a) == k(c) or abs((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) < 0.05 * math.dist(a, c):
                    f = f[:i] + f[i + 1:]; mudou = True; break
        return f
    F = [(A, limpa(f)) for A, f in _faces(list(segs)) if 4 < A < 200]
    F = [(A, f) for A, f in F if len(f) > 2]
    rot = {}
    for a in msp.query("ATTDEF"):
        t = a.dxf.tag.strip().upper()
        ap = a.dxf.align_point if a.dxf.hasattr("align_point") else a.dxf.insert
        if re.fullmatch(r"[ABNT]\d{1,2}|\d{1,2}[A-Z]", t) and dentro([(ap.x, ap.y)]):
            rot.setdefault(t, set()).add((round(ap.x), round(ap.y + a.dxf.height / 2)))
    rotulos_ = [(t, p) for t, ps in rot.items() for p in ps]
    dist = lambda p, f: 0 if dentro_pol(p, f) else min(math.dist(p, (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u))
                                                      for a, b in zip(f, f[1:] + f[:1]) for u in (0, .25, .5, .75))
    pares = sorted((dist(p, f), math.dist(p, np.mean(f, axis=0)), i, j) for i, (t, p) in enumerate(rotulos_) for j, (A, f) in enumerate(F)
                   if math.dist(p, f[0]) < 30)
    de, usada = {}, set()
    for d, _, i, j in pares:
        if i not in de and j not in usada and d < 8: de[i] = (j, d); usada.add(j)
    falta = [rotulos_[i][0] for i in range(len(rotulos_)) if i not in de]
    assert not falta, f"novo plano: sem célula para {falta}"
    print("  novo plano: rótulos fora da própria célula:", [(rotulos_[i][0], round(d, 1)) for i, (j, d) in de.items() if d > 0])
    nova = {}
    for t in rot:
        fs = [F[de[i][0]][1] for i, (u, _) in enumerate(rotulos_) if u == t]
        pol = fs[0]
        if len(fs) > 1:                              # células vizinhas de mesmo nome: contorno da união (fecho convexo)
            pts = sorted({tuple(q) for f in fs for q in f}); cz = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); pol = []
            for L in (pts, pts[::-1]):
                h = []
                for q in L:
                    while len(h) > 1 and cz(h[-2], h[-1], q) <= 0: h.pop()
                    h.append(q)
                pol += h[:-1]
            print(f"  novo plano: {len(fs)} células com o nome {t} (viram uma só)")
        A = [a[0] * b[1] - b[0] * a[1] for a, b in zip(pol, pol[1:] + pol[:1])]      # centroide de área
        ox, oy = pol[0]; tri = [((b[0] - ox) * (c[1] - oy) - (b[1] - oy) * (c[0] - ox), (ox + b[0] + c[0]) / 3, (oy + b[1] + c[1]) / 3) for b, c in zip(pol[1:], pol[2:])]
        S = sum(w for w, _, _ in tri); c = (sum(w * x for w, x, _ in tri) / S, sum(w * y for w, _, y in tri) / S)
        bloco = ("norte10" if t[0] == "B" or (t[0] == "T" and t != "T19") else "sul5" if t[0] in "AT" else "norte" if t[0] == "N"
                 else malha[t]["bloco"])
        nova[t] = {"c": [round(c[0], 2), round(c[1], 2)], "p": [[round(x, 2), round(y, 2)] for x, y in pol], "bloco": bloco}
    nova["N88"].update(bloco="sul", letra="B")       # é da bacia Sul (usuário, 28/12/2026): coluna B, ao lado do 7B e do 8C
    sairam = sorted(set(malha) - set(nova)); assert not sairam, f"novo plano: saíram {sairam}"
    print(f"  novo plano: {len(nova)} células, {len(set(nova) - set(malha))} novas")
    return nova


COTA_A2 = {85: ("-12", None), 11: ("-10", "Norte"), 215: ("-10", "Sul")}


def ler_a2(fn):
    """Platôs, crista e traços de talude do Arranjo Geral A2 (ver cabeçalho)."""
    if fn.lower().endswith(".json"):
        with open(fn, encoding="utf-8") as f: a = json.load(f)
    else:
        doc = ezdxf.readfile(fn)
        ins = next(i for i in doc.modelspace().query("INSERT") if i.dxf.name == "123")
        a = {"platos": [], "crista": None, "talude": []}
        for e in ins.virtual_entities():
            t = e.dxftype()
            if t == "HATCH" and e.dxf.color in COTA_A2:
                cota, nome = COTA_A2[e.dxf.color]
                for pth in e.paths:
                    vs = pth.vertices if hasattr(pth, "vertices") else [ed.start for ed in pth.edges]   # contorno de retas
                    q = [[round(v[0], 2), round(v[1], 2)] for v in vs]
                    a["platos"].append({"p": q + [q[0]], "cota": cota, **({"nome": nome} if nome else {})})
            elif t in ("POLYLINE", "LWPOLYLINE") and e.dxf.layer == "C-TOPO-FEAT" and e.is_closed:
                pts = list(e.points()) if t == "POLYLINE" else list(e.vertices_in_wcs())
                a["crista"] = r1(simplificar([(p[0], p[1]) for p in pts], 0.3))
            elif t == "LINE" and e.dxf.layer == "C-TOPO-FEAT":
                a["talude"].append([[round(e.dxf.start[0], 2), round(e.dxf.start[1], 2)], [round(e.dxf.end[0], 2), round(e.dxf.end[1], 2)]])
        cache = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cad", "A2-areas.json")
        with open(cache, "w", encoding="utf-8") as f: json.dump(a, f, ensure_ascii=False, separators=(",", ":"))
        print("  A2: áreas gravadas em", cache)
    assert a["crista"] and len(a["platos"]) == 3, "A2: esperava crista fechada e 3 platôs (-12, -10 Norte, -10 Sul)"
    crista = a["crista"] + a["crista"][:1] if a["crista"][0] != a["crista"][-1] else a["crista"]
    print(f"  A2: platôs {[p['cota'] + ' ' + p.get('nome', '') for p in a['platos']]}, crista {len(crista)} vértices, {len(a['talude'])} traços")
    return a["platos"], [{"p": crista}], [{"p": t} for t in a["talude"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--arranjo", required=True)
    ap.add_argument("--executivo", required=True)
    ap.add_argument("--plano")
    ap.add_argument("--quadriculos")
    ap.add_argument("--a2")
    ap.add_argument("--novo-plano")
    a = ap.parse_args()
    malha, blocos, ang, platos, crista, talude, vertices = ler_arranjo(a.arranjo)
    apelidos = {}
    if a.plano:
        malha, platos, tal = aplicar_plano(a.plano, a.arranjo, malha, platos)
        if tal: crista, talude = tal
    if a.quadriculos:
        malha, lim, borda, novas, apelidos = aplicar_quadriculos(a.quadriculos, malha)
        crista, talude = ajustar_talude(crista, talude, lim, borda, novas)
    antigas = []
    if a.a2:
        # áreas do plano anterior (-12 junto ao cais e -5; o -12 Norte da antiga -13 é área nova): contorno para separar o novo do antigo
        antigas = [{"p": p["p"], "cota": p["cota"]} for p in platos if not p.get("nome")]
        platos, crista, talude = ler_a2(a.a2)
    if a.novo_plano:
        malha = aplicar_novo_plano(a.novo_plano, malha)
        blocos = blocos + [{"id": "norte10", "nome": "Norte (platô -10)", "aprox": False}]
    ex = ler_executivo(a.executivo)
    dados = {
        "fonte": " + ".join(os.path.basename(f) for f in (a.arranjo, a.plano, a.quadriculos, a.a2, a.novo_plano) if f),
        "malha": malha,
        "apelidos": apelidos,
        "blocos": blocos,
        "camadas": {"cais": ex["cais"], "plato": platos, "crista": crista, "talude": talude, "curvas": ex["curvas"], "antigas": antigas},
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
