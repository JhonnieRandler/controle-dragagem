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

## Página e acessos

`index.html` é a página única. O Painel é público. O botão **Entrar** (Firebase Authentication,
e-mail e senha, e-mail confirmado) libera mais abas conforme o papel em `acessos/{e-mail}`:

| papel | vê | grava |
|---|---|---|
| (sem login / sem papel) | Painel | — |
| `cronograma` | Painel + Cronograma | — |
| `editor` | tudo | ciclos, batimetrias, planilhas, cronograma |
| `admin` | tudo + aba Acessos | idem + lista de acessos |

O dono (e-mail fixo em `firestore.rules`) é admin mesmo sem documento. Quem é cadastrado na aba
Acessos entra em **Entrar › Primeiro acesso**, cria a senha e confirma o e-mail pelo link.

A página só esconde abas; **quem protege os dados são as regras** (`firestore.rules`): sem o papel
certo o Firestore recusa a leitura do cronograma/aferição e qualquer gravação, mesmo que alguém
altere o HTML. O cronograma e a aferição só são baixados para quem tem acesso. `secret.html` só
redireciona para o `index.html`.

Na aba Ciclos e aferição, **+ Novo ciclo** e o ✎ de cada linha lançam/corrigem um ciclo a partir do
RDO e gravam só aquele documento (`fonte: "manual"`, `editado_em`). Ao publicar as planilhas, os
ciclos `manual` são mantidos (a edição no painel prevalece). Cada publicação registra `por` (e-mail).

**Não publique `cronograma_dragagem.js` junto com o site**: arquivo estático é público e o
cronograma é restrito. (`dados_dragagem.js` só tem o que o Painel já mostra.)

Se o Firebase estiver vazio ou fora do ar, a página usa `dados_dragagem.js` e avisa no topo.

### Endereço publicado
GitHub Pages: **https://jhonnierandler.github.io/controle-dragagem/** (todos os caminhos do app são
relativos, então funciona nessa subpasta; `.nojekyll` desliga o Jekyll do Pages).

### Ativar (uma vez, no console do Firebase)
1. Authentication › Começar › Método de login › **E-mail/senha** › Ativar.
2. Authentication › Configurações › Domínios autorizados: inclua `jhonnierandler.github.io`.
3. Firestore Database › Regras: cole `firestore.rules` › Publicar.
4. Authentication › Modelos › (lápis) › Personalizar URL de ação:
   `https://jhonnierandler.github.io/controle-dragagem/` — os links de confirmação e de senha nova
   abrem no próprio painel (a rede da empresa bloqueia `otws-csd.firebaseapp.com`).

## Novo controle (outra aplicação)

1. Copie `firebase-init.js` e `controles.js`.
2. Crie `<controle>.js` com o mapeamento, usando `atualizarControle`, `substituirColecao`,
   `gravarDoc`, `lerColecao` e `registrarPublicacao` com o id do controle.
3. Inclua o id em `escritaAberta` (ou na regra com login) em `firestore.rules` e publique as regras.

## Cache do navegador

Os arquivos do painel são carregados com `?v=<versão>` (importmap e `<script>` no `index.html`).
Ao publicar uma alteração no código, troque a versão em todos os lugares do `index.html` para que os
navegadores baixem os arquivos novos em vez de usar a cópia em cache.
