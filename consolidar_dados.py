"""Consolida as planilhas de ciclos de dragagem e gera dados_dragagem.js para o painel.

Regra: o valor AFERIDO (planilha do apontador, conferida com os RDOs) prevalece sempre
que existir; a planilha da PRODUÇÃO só preenche o que o aferido não tem (ciclos posteriores
à aferição, retornos não registrados nos RDOs etc.). Cada campo/ciclo guarda a origem.
O fator de ajuste da batimetria vem da planilha 'Controle de Dragagem.xlsx'.

Uso:
  python consolidar_dados.py --aferido A.xlsx --producao P.xlsx [--controle C.xlsx]
"""
import argparse
import datetime as dt
import json
import os
import re
import warnings

import openpyxl

warnings.filterwarnings("ignore")
EPOCH = dt.datetime(1899, 12, 30)
CAMPOS = ["bacia", "quad", "cota", "bat", "ini", "fim", "sai", "des", "ret", "vol"]
NOMES = {"bacia": "Bacia", "quad": "Quadrantes", "cota": "Cota", "bat": "Batelão", "ini": "Início carga",
         "fim": "Fim carga", "sai": "Saída", "des": "Despejo", "ret": "Retorno", "vol": "Volume"}


def hora(v):
    if v is None:
        return None
    if isinstance(v, (dt.datetime, dt.time)):
        return v.hour * 60 + v.minute
    if isinstance(v, dt.timedelta):
        return int(v.total_seconds() // 60) % 1440
    if isinstance(v, (int, float)):
        return int(round((v % 1) * 1440)) % 1440
    m = re.search(r"(\d{1,2}):(\d{2})", str(v))
    return int(m[1]) * 60 + int(m[2]) if m else None


def data(v):
    if v is None:
        return None
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    m = re.search(r"(\d{1,2})/+(\d{1,2})/+(\d{4})", str(v))
    return dt.date(int(m[3]), int(m[2]), int(m[1])) if m else None


def dth(d, h):
    if d is None or h is None:
        return None
    return dt.datetime.combine(d, dt.time(h // 60, h % 60))


def norm_quad(q):
    """'7E - 8E - 8F', '1F-1B-2B', 'H9/E15', 'G10' -> '7E/8E/8F' ... (lista, sem faixas)."""
    if q is None:
        return None
    s = str(q).strip()
    partes = [p.strip().upper().replace(" ", "") for p in re.split(r"[\/;,\-–]", s) if p.strip()]
    out = []
    for p in partes:
        m = re.fullmatch(r"([A-Z])(\d{1,2})", p)
        # malhas de letra + número do plano RA2-B: "N17" fica N17, não vira 17N
        out.append(f"{m[2]}{m[1]}" if m and not 1 <= int(m[2]) <= {"N": 88, "B": 30, "T": 19, "A": 3}.get(m[1], 0) else p)
    return "/".join(out)


def quad_ok(q):
    return bool(q) and all(re.fullmatch(r"\d{1,2}[A-Z]|[ABNT]\d{1,2}", p) for p in q.split("/"))


def ler_ciclos(fn):
    wbc = openpyxl.load_workbook(fn)
    wbv = openpyxl.load_workbook(fn, data_only=True)
    ws, wv = wbc["DRAGAGEM"], wbv["DRAGAGEM"]
    cic = {}
    for r in range(6, wv.max_row + 1):
        g = lambda c: wv.cell(r, c).value
        b = g(2)
        if not isinstance(g(6), (int, float)) or not isinstance(b, str) or re.search(r"(?i)ciclos", b):
            continue
        n = int(g(6))
        sai = dth(data(g(12)), hora(g(13)))
        des = None
        if sai and hora(g(14)) is not None:
            des = dth(sai.date(), hora(g(14)))
            if des < sai:
                des += dt.timedelta(days=1)
        coment = {ws.cell(r, c).coordinate: ws.cell(r, c).comment.text.strip()
                  for c in range(2, 20) if ws.cell(r, c).comment}
        cic[n] = {
            "linha": r, "bacia": re.sub(r"\s*/\s*", "/", b.strip().upper()), "quad": norm_quad(g(3)), "quad_txt": None if g(3) is None else str(g(3)),
            "cota": g(4), "bat": (g(5) or "").strip().upper() or None,
            "ini": dth(data(g(7)), hora(g(8))), "fim": dth(data(g(9)), hora(g(10))),
            "sai": sai, "des": des, "ret": dth(data(g(15)), hora(g(16))),
            "vol": g(19) if isinstance(g(19), (int, float)) else None, "coment": coment,
        }
    return cic


def ler_obs_rdo(fn):
    wb = openpyxl.load_workbook(fn, data_only=True)
    if "RDO CONSOLIDADO" not in wb.sheetnames:
        return {}
    ws = wb["RDO CONSOLIDADO"]
    obs = {}
    for r in ws.iter_rows(min_row=3, values_only=True):
        if isinstance(r[0], (int, float)):
            obs[int(r[0])] = {"rdo": r[1], "obs": r[13] if len(r) > 13 else None}
    return obs


def ler_cfg(fn):
    cfg = {"batimetria": None, "acumulado": None, "rotulos": ["Resultado Batimetria:", "Acumulado:"]}
    if not fn or not os.path.exists(fn):
        return cfg
    ws = openpyxl.load_workbook(fn, data_only=True).worksheets[0]
    for row in ws.iter_rows(min_row=1, max_row=8, values_only=True):
        for i, v in enumerate(row[:-1]):
            if isinstance(v, str) and "batimetria" in v.lower():
                cfg["batimetria"], cfg["rotulos"][0] = row[i + 1], v
            if isinstance(v, str) and v.lower().startswith("acumulado"):
                cfg["acumulado"], cfg["rotulos"][1] = row[i + 1], v
    return cfg


def serial(d):
    return None if d is None else (dt.datetime.combine(d, dt.time()) - EPOCH).days


def frac(x):
    return None if x is None else (x.hour * 60 + x.minute) / 1440


def igual(a, b):
    if isinstance(a, dt.datetime) and isinstance(b, dt.datetime):
        return abs((a - b).total_seconds()) < 60
    return a == b


def fmt(v):
    if isinstance(v, dt.datetime):
        return v.strftime("%d/%m %H:%M")
    return v


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--aferido", required=True)
    ap.add_argument("--producao", required=True)
    ap.add_argument("--controle")
    a = ap.parse_args()
    A, P = ler_ciclos(a.aferido), ler_ciclos(a.producao)
    obs = ler_obs_rdo(a.aferido)
    cfg = ler_cfg(a.controle)
    fator = cfg["batimetria"] / cfg["acumulado"] if cfg["batimetria"] and cfg["acumulado"] else None

    linhas = [[None] * 28 for _ in range(5)]
    linhas[1][1] = "CICLO DA DRAGAGEM - CONSOLIDADO (aferido + produção)"
    if fator:
        linhas[1][26], linhas[1][27] = cfg["rotulos"][0], cfg["batimetria"]
        linhas[2][26], linhas[2][27] = cfg["rotulos"][1], cfg["acumulado"]
        linhas[3][26], linhas[3][27] = "Fator de ajuste:", fator
    linhas[4][1:20] = ["BACIA", "QUADRANTE", "ELEV.", "NOME", "NÚMERO", "DATA", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO",
                       "DATA", "HORÁRIO", "HORÁRIO", "DATA", "HORÁRIO", "TEMPO", "TEMPO", "(M3)", "(M3)"]
    meta_ciclos, difs = {}, []
    for n in sorted(set(A) | set(P)):
        ca, cp = A.get(n), P.get(n)
        m, origem = {}, {}
        for k in CAMPOS:
            va, vp = (ca or {}).get(k), (cp or {}).get(k)
            if k == "quad" and va and not quad_ok(va) and quad_ok(vp):
                m[k], origem[k] = vp, "producao"          # aferido ilegível (ex.: '67') -> produção
            elif va is not None:
                m[k], origem[k] = va, "aferido"
            elif vp is not None:
                m[k], origem[k] = vp, "producao"
            else:
                m[k], origem[k] = None, None
            if ca and cp and va is not None and vp is not None and not igual(va, vp):
                d = {"ciclo": n, "campo": NOMES[k], "producao": fmt(vp), "aferido": fmt(va)}
                if isinstance(va, dt.datetime):
                    d["min"] = round((vp - va).total_seconds() / 60)
                difs.append(d)
        usados = {o for o in origem.values() if o}
        fonte = "aferido" if usados == {"aferido"} else "producao" if usados == {"producao"} else "misto"
        preenchidos = [NOMES[k] for k, o in origem.items() if o == "producao" and ca]
        notas = []
        if ca and (ca["quad"] and not quad_ok(ca["quad"])):
            notas.append(f"Quadrante no aferido: '{ca['quad_txt']}' — usado o da produção ({m['quad']})")
        if preenchidos:
            notas.append("Preenchido com a produção (não aferido): " + ", ".join(preenchidos))
        if not ca:
            notas.append("Ciclo posterior à aferição — dados só da produção")
        o = obs.get(n, {})
        meta_ciclos[n] = {"fonte": fonte, "rdo": o.get("rdo"), "obs": o.get("obs"), "notas": notas,
                          "correcoes": list((ca or {}).get("coment", {}).values())}
        vol = m["vol"]
        linhas.append([None, m["bacia"], m["quad"], m["cota"], m["bat"], n,
                       serial(m["ini"] and m["ini"].date()), frac(m["ini"]),
                       serial(m["fim"] and m["fim"].date()), frac(m["fim"]), None,
                       serial(m["sai"] and m["sai"].date()), frac(m["sai"]), frac(m["des"]),
                       serial(m["ret"] and m["ret"].date()), frac(m["ret"]), None, None,
                       vol, vol * fator if (vol and fator) else None])
    meta = {
        "arquivo": "Consolidado: aferido (apontador) + produção",
        "fontes": {"aferido": os.path.basename(a.aferido), "producao": os.path.basename(a.producao),
                   "controle": os.path.basename(a.controle) if a.controle else None},
        "modificado": dt.datetime.now().strftime("%d/%m/%Y %H:%M"),
        "gerado_ms": int(dt.datetime.now().timestamp() * 1000),
        "ciclos": meta_ciclos, "divergencias": difs,
        "aferidos_ate": max(A) if A else None,
    }
    saida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dados_dragagem.js")
    with open(saida, "w", encoding="utf-8") as f:
        f.write("// Gerado por consolidar_dados.py - nao editar a mao\nwindow.DRAGAGEM_PADRAO = ")
        # o arquivo é público: só o que o Painel mostra (divergências, notas, correções e nomes das planilhas, não)
        publico = {k: meta[k] for k in ("arquivo", "modificado", "aferidos_ate")}
        json.dump({"meta": publico, "linhas": linhas}, f, ensure_ascii=False, default=str)
        f.write(";\n")
    fontes = {}
    for v in meta_ciclos.values():
        fontes[v["fonte"]] = fontes.get(v["fonte"], 0) + 1
    print(f"{len(meta_ciclos)} ciclos {fontes} | {len(difs)} divergências | fator {fator} -> {saida}")
    for d in difs:
        if d["campo"] != "Quadrantes":
            print("  ", d)


if __name__ == "__main__":
    main()
