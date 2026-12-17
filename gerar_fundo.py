"""Gera painel/fundo.js: o desenho de fundo do mapa (cais e margem da água).

  python gerar_fundo.py caminho/para/DRA-DWG-00001-A2.dxf [../estacas/js/dados/fundo.js]

- cais: o mesmo desenho do fundo do controle de estacas (Layout Geral do básico), só o que fica dentro do
  contorno do cais do mapa_base.js (com 2 m de folga). Sai como caminho SVG relativo a E0/N0, como nas estacas.
- margem: curva de 0 m (beira da água e península) do Arranjo Geral da dragagem A2, em UTM.
"""
import json, math, re, sys
import ezdxf
from ezdxf import path as P
from gerar_mapa_base import simplificar, r1

def ler_js(fn, var):
    txt = open(fn, encoding="utf-8").read()
    return json.loads(re.sub(r";\s*$", "", txt.split(f"window.{var} =", 1)[1].strip()))

def ler_fundo_estacas(fn):
    # fundo.js das estacas é JS com comentários, não JSON: lê só E0, N0 e d
    txt = open(fn, encoding="utf-8").read()
    E0, N0 = (float(re.search(rf"{k}:\s*([\d.]+)", txt).group(1)) for k in ("E0", "N0"))
    d = re.search(r'\bd:\s*"([^"]*)"', txt).group(1)
    linhas = []
    for cmd, args in re.findall(r"([Ml])([^Ml]*)", d):
        n = [float(v) for v in re.findall(r"-?\d*\.?\d+", args)]
        pts = list(zip(n[::2], n[1::2]))
        if cmd == "M": linhas.append([pts.pop(0)])
        for dx, dy in pts: x, y = linhas[-1][-1]; linhas[-1].append((x + dx, y + dy))
    return E0, N0, linhas

def dentro_ou_perto(p, P, tol):
    x, y = p; dentro = False
    for (x1, y1), (x2, y2) in zip(P, P[-1:] + P[:-1]):
        if (y1 > y) != (y2 > y) and x < x1 + (y - y1) * (x2 - x1) / (y2 - y1): dentro = not dentro
        dx, dy = x2 - x1, y2 - y1; t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy or 1e-9)))
        if math.hypot(x1 + t * dx - x, y1 + t * dy - y) < tol: return True
    return dentro

def main(dxf, estacas="../estacas/js/dados/fundo.js"):
    E0, N0, linhas = ler_fundo_estacas(estacas)
    cais = [(x - E0, y - N0) for x, y in ler_js("mapa_base.js", "MAPA_BASE")["camadas"]["cais"][0]["p"]]
    linhas = [l for l in linhas if all(dentro_ou_perto(p, cais, 2.0) for p in l)]
    d = "".join(f"M{l[0][0]:.1f} {l[0][1]:.1f}" + "".join(f"l{b[0]-a[0]:.1f} {b[1]-a[1]:.1f}" for a, b in zip(l, l[1:])) for l in linhas)

    margem = []   # curva de 0 m, em trechos de norte para sul: vira uma linha só
    for ins in ezdxf.readfile(dxf).modelspace().query("INSERT"):
        for e in ins.virtual_entities():
            if e.dxf.layer == "0_00" and e.dxftype() not in ("TEXT", "MTEXT", "INSERT"):
                margem += r1(simplificar([(v.x, v.y) for v in P.make_path(e).flattening(0.1)], 0.5))
    assert linhas and margem, (len(linhas), len(margem))
    with open("painel/fundo.js", "w", encoding="utf-8") as f:
        f.write("// Gerado por gerar_fundo.py - nao editar a mao. Cais: fundo do controle de estacas (Layout Geral do basico);\n")
        f.write("// margem de 0 m: Arranjo Geral da dragagem (DRA-DWG-00001-A2)\n")
        f.write("window.MAPA_FUNDO = " + json.dumps({"E0": E0, "N0": N0, "cais": d, "margem": margem}, separators=(",", ":")) + ";\n")
    print(len(linhas), "linhas do cais,", len(margem), "pontos de margem")

if __name__ == "__main__":
    main(*sys.argv[1:])
