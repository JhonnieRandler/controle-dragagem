# Firebase — projeto `otws-csd`

Banco: **Cloud Firestore**, `(default)`. SDK web 13.4.0 (gstatic), sem build.

## Arquivos

| Arquivo | Para quê | Reutilizável? |
|---|---|---|
| `firebase-init.js` | configuração do app, `db` (Firestore) e Analytics opcional | sim — igual em qualquer aplicação |
| `controles.js` | funções genéricas: ler/gravar o controle, substituir coleção inteira em lotes, histórico | sim |
| `dragagem.js` | mapeamento do controle de dragagem (linhas da planilha ⇄ documentos) | não — modelo para outros controles |
| `firestore.rules` | regras de acesso (colar no console) | sim |

## Organização do banco

Cada controle da obra é um documento em `controles/` e guarda os dados em subcoleções:

```
controles/
  dragagem                       ← resumo: nome, obra, schema, atualizado_em,
  │                                 config {batimetria, acumulado, fator, rótulos},
  │                                 ciclos {total, aferidos_ate, fontes, gerado_em, publicado_em},
  │                                 cronograma {fonte, memoria, data_status, publicado_em},
  │                                 resumo {volume_previsto, baseline_ini, baseline_fim}
  │                                 batimetrias [{data, volume, tipo: acumulado|periodo, obs}]
  │                                   → fator de ajuste por período (calculado no painel)
  ├─ ciclos/0001 … 0090          ← um doc por ciclo: bacia, quadrantes, cota, batelao,
  │                                 inicio_carga, fim_carga, saida, despejo, retorno ("AAAA-MM-DDTHH:MM"),
  │                                 volume, volume_ajustado, fonte (aferido|misto|producao|manual), rdo, obs_rdo, notas[], correcoes[]
  ├─ cronograma/A1240 …          ← uma atividade do P6 por doc (datas "AAAA-MM-DD", vol, peso,
  │                                 memória, critério de apropriação: bloco/letras)
  ├─ registros/afericao          ← divergências aferido × produção
  └─ publicacoes/{auto}          ← histórico: tipo, quantidade, arquivos, em
  <outro controle>               ← ex.: estacas, concreto… mesmo padrão
```

Horários são **hora local da obra** em texto (`2026-10-26T05:00`), sem fuso, para não haver
conversão de horário entre navegadores.

## Páginas

- `index.html` — **leitura**: só o Painel. Lê `controles/dragagem` (resumo) e `ciclos`; não baixa
  cronograma nem aferição, não tem botões de carga.
- `secret.html` — **edição**: Painel, Cronograma, Ciclos e aferição e **Atualizar dados**
  (consolida as planilhas no navegador, mostra a prévia e publica).
  Na aba Ciclos e aferição, **+ Novo ciclo** e o ✎ de cada linha lançam/corrigem um ciclo a partir do
  RDO e gravam só aquele documento (`fonte: "manual"`, `editado_em`). Ao publicar as planilhas, os
  ciclos `manual` são mantidos (a edição no painel prevalece).

Se o Firebase estiver vazio ou fora do ar, as duas páginas usam os arquivos locais
`dados_dragagem.js` / `cronograma_dragagem.js` e avisam no topo.

> Esconder abas no `index.html` não protege dados: com a leitura aberta nas regras, qualquer um com
> a configuração consegue ler tudo em `controles/`. Para proteger cronograma/aferição de verdade,
> será preciso login (Firebase Authentication) e regras por coleção.

## Novo controle (outra aplicação)

1. Copie `firebase-init.js` e `controles.js`.
2. Crie `<controle>.js` com o mapeamento, usando `atualizarControle`, `substituirColecao`,
   `gravarDoc`, `lerColecao` e `registrarPublicacao` com o id do controle.
3. Inclua o id em `escritaAberta` (ou na regra com login) em `firestore.rules` e publique as regras.

## Cache do navegador

Os arquivos do painel são carregados com `?v=<versão>` (importmap e `<script>` no `index.html` e no
`secret.html`). Ao publicar uma alteração no código, troque a versão **nos dois HTML** para que os
navegadores baixem os arquivos novos em vez de usar a cópia em cache.
