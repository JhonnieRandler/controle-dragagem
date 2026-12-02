"""Gera dados_dragagem.js a partir da planilha 'Controle de Dragagem.xlsx'.

Uso:  python atualizar_dados.py "C:\\caminho\\Controle de Dragagem.xlsx"
(sem argumento, usa ~/Downloads/Controle de Dragagem.xlsx)

Os valores saem no mesmo formato "cru" do Excel (datas = número serial,
horas = fração do dia), igual ao que o SheetJS lê no navegador, para que o
painel use um único caminho de leitura.
"""
import datetime as dt
import json
import os
import sys

import openpyxl

EPOCH = dt.datetime(1899, 12, 30)


def cru(v):
    if v is None:
        return None
    if isinstance(v, dt.datetime):
        return (v - EPOCH).total_seconds() / 86400
    if isinstance(v, dt.date):
        return (dt.datetime(v.year, v.month, v.day) - EPOCH).days
    if isinstance(v, dt.timedelta):
        return v.total_seconds() / 86400
    if isinstance(v, dt.time):
        return (v.hour * 3600 + v.minute * 60 + v.second) / 86400
    return v


def main():
    caminho = sys.argv[1] if len(sys.argv) > 1 else os.path.join(
        os.path.expanduser("~"), "Downloads", "Controle de Dragagem.xlsx")
    wb = openpyxl.load_workbook(caminho, data_only=True)
    ws = wb["DRAGAGEM"] if "DRAGAGEM" in wb.sheetnames else wb.worksheets[0]
    linhas = [[cru(c) for c in r] for r in ws.iter_rows(values_only=True)]
    while linhas and all(c is None for c in linhas[-1]):
        linhas.pop()
    saida = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dados_dragagem.js")
    meta = {
        "arquivo": os.path.basename(caminho),
        "modificado": dt.datetime.fromtimestamp(os.path.getmtime(caminho)).strftime("%d/%m/%Y %H:%M"),
    }
    with open(saida, "w", encoding="utf-8") as f:
        f.write("// Gerado por atualizar_dados.py - nao editar a mao\n")
        f.write("window.DRAGAGEM_PADRAO = ")
        json.dump({"meta": meta, "linhas": linhas}, f, ensure_ascii=False)
        f.write(";\n")
    print(f"{len(linhas)} linhas -> {saida}")


if __name__ == "__main__":
    main()
