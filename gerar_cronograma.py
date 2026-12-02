"""Gera cronograma_dragagem.js: atividades de dragagem do cronograma (Primavera P6) com
baseline, datas atuais/reais, pesos e volumes previstos, mais a apropriação por quadrante.

Fontes:
- Extrato do cronograma (xlsx exportado do P6: Activity ID, Activity Name, BL Project Start,
  BL Project Finish, Start, Finish, Budgeted Nonlabor Units). Datas com " A" = reais.
- Memória de avanço (aba "Dragagem"): volume previsto de cada atividade e o acumulado
  apropriado manualmente (para comparação).

Critério de apropriação (decisão de 02/12/2026):
- Cota -14 (Bacia Sul, colunas 4-8) dividida pelas letras, começando onde fica a laje estaqueada:
  Fase 01 = colunas I, H, G · Fase 02 = F, E, D · Fase 03 = C, B, A.
- Cota -08 = platô pequeno (quadrantes 1-3, A-F).
- Cota -15 = malha Norte (9-17). Cota -13 (extremo norte) não tem quadrantes na malha.

Uso:
  python gerar_cronograma.py --cronograma "Extrato Cronograma.xlsx" --memoria "Memoria de Avanço.xlsx"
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

ZONAS = {
    "A1240": {"rotulo": "-14 · Fase 01", "bloco": "sul", "letras": "GHI"},
    "A1241": {"rotulo": "-14 · Fase 02", "bloco": "sul", "letras": "DEF"},
    "A1242": {"rotulo": "-14 · Fase 03", "bloco": "sul", "letras": "ABC"},
    "A1243": {"rotulo": "-08", "bloco": "sul5"},
    "A1250": {"rotulo": "-15 · Norte", "bloco": "norte"},
    "A1260": {"rotulo": "-13 · Norte", "bloco": None},
}
EXTRAS = ["A1270", "A1280"]          # batimetrias (só datas)


def serial(v):
    """data (datetime ou 'dd/mm/aaaa A') -> (serial, real?)"""
    if v is None:
        return None, False
    if isinstance(v, dt.datetime):
        return (v - EPOCH).days, False
    m = re.match(r"\s*(\d{1,2})/(\d{1,2})/(\d{4})\s*(A)?", str(v))
    if not m:
        return None, False
    d = dt.datetime(int(m[3]), int(m[2]), int(m[1]))
    return (d - EPOCH).days, bool(m[4])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--cronograma", required=True)
    ap.add_argument("--memoria")
    a = ap.parse_args()

    ws = openpyxl.load_workbook(a.cronograma, data_only=True).active
    linhas = list(ws.iter_rows(values_only=True))
    titulo = next((str(r[1]) for r in linhas[1:4] if r[1]), "")
    m = re.search(r"(\d{2})-(\d{2})-(\d{4})", titulo)
    data_status = (dt.datetime(int(m[3]), int(m[2]), int(m[1])) - EPOCH).days if m else None

    ativ = {}
    for r in linhas:
        if r[0] in ZONAS or r[0] in EXTRAS:
            bi, _ = serial(r[2]); bf, _ = serial(r[3])
            ini, ini_r = serial(r[4]); fim, fim_r = serial(r[5])
            ativ[r[0]] = {"id": r[0], "nome": r[1], "bl_ini": bi, "bl_fim": bf, "ini": ini, "ini_real": ini_r,
                          "fim": fim, "fim_real": fim_r, "peso": r[6] or 0}

    if a.memoria:
        wm = openpyxl.load_workbook(a.memoria, data_only=True)
        if "Dragagem" in wm.sheetnames:
            for r in wm["Dragagem"].iter_rows(min_row=3, values_only=True):
                if r[1] in ativ:
                    ativ[r[1]].update({"vol": r[3], "mem_acum": r[6], "mem_pct": r[7], "mem_ant": r[4]})

    out = []
    for k, z in ZONAS.items():
        if k in ativ:
            out.append({**ativ[k], **z, "tipo": "dragagem"})
    for k in EXTRAS:
        if k in ativ:
            out.append({**ativ[k], "rotulo": "Batimetria", "tipo": "batimetria"})

    dados = {"fonte": os.path.basename(a.cronograma), "memoria": os.path.basename(a.memoria) if a.memoria else None,
             "data_status": data_status, "atividades": out}
    saida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "cronograma_dragagem.js")
    with open(saida, "w", encoding="utf-8") as f:
        f.write("// Gerado por gerar_cronograma.py - nao editar a mao\nwindow.CRONOGRAMA = ")
        json.dump(dados, f, ensure_ascii=False, indent=1, default=str)
        f.write(";\n")
    for x in out:
        print(f"{x['id']} {x['rotulo']:<16} vol {x.get('vol')}  BL {x['bl_ini']}-{x['bl_fim']}  "
              f"atual {x['ini']}{'A' if x['ini_real'] else ''}-{x['fim']}{'A' if x['fim_real'] else ''}  peso {x['peso']}")
    print("data status", data_status, "->", saida)


if __name__ == "__main__":
    main()
