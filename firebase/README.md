# Firebase — projeto `otws-csd`

Banco: **Cloud Firestore**, `(default)`. SDK web 13.4.0 (gstatic), sem build.

## Arquivos

| Arquivo | Para quê | Reutilizável? |
|---|---|---|
| `../../controles/firebase/firebase-init.js` | configuração do app, `db` (Firestore) e Analytics opcional | cópia única, usada por todos os sites |
| `../../controles/firebase/controles.js` | funções genéricas: ler/gravar o controle, substituir coleção inteira em lotes, histórico | idem |
| `../../controles/firebase/conta.js` | login Google e lista de acessos | idem |
| `dragagem.js` | mapeamento do controle de dragagem (linhas da planilha ⇄ documentos) | não — modelo para outros controles |
| `../../controles/firebase/firestore.rules` e `firestore.indexes.json` | regras de acesso e índices do banco | idem |

## Organização do banco

Cada controle da obra é um documento em `controles/` e guarda os dados em subcoleções:

```
controles/
  dragagem                       ← resumo: nome, obra, schema, atualizado_em,
  │                                 config {batimetria, acumulado, fator, rótulos},
  │                                 ciclos {total, aferidos_ate, gerado_em, publicado_em},
  │                                 cronograma {data_status, publicado_em},
  │                                 resumo {volume_previsto, baseline_ini, baseline_fim,
  │                                   baseline_atividades [{bacia, bl_ini, bl_fim, vol}]}  ← público (curva prevista)
  │                                 calendario_avanco {uteis [1..5], folgas ["AAAA-MM-DD"], fonte}
  │                                   ← calendário do recurso de avanço no P6; só para a curva prevista (sem tela)
  │                                 batimetrias [{data, volume, tipo: acumulado|periodo, obs}]
  │                                   → fator de ajuste por período (calculado no painel)
  ├─ ciclos/0001 … 0090          ← um doc por ciclo: bacia, quadrantes, cota, batelao,
  │                                 cotas ("N46: -12 / B11: -10", só em platôs de cotas diferentes),
  │                                 inicio_carga, fim_carga, saida, despejo, retorno ("AAAA-MM-DDTHH:MM"),
  │                                 volume, volume_ajustado, fonte (aferido|misto|producao|manual), rdo, obs_rdo
  ├─ cronograma/A1240 …          ← uma atividade do P6 por doc (datas "AAAA-MM-DD", vol, peso,
  │                                 critério de apropriação: bloco/letras)
  ├─ registros/afericao          ← divergências aferido × produção
  └─ publicacoes/{auto}          ← histórico: tipo, quantidade, arquivos, em
  <outro controle>               ← ex.: estacas, concreto… mesmo padrão
```

Horários são **hora local da obra** em texto (`2026-10-26T05:00`), sem fuso, para não haver
conversão de horário entre navegadores.

## Página e acessos

`index.html` é a página única. O Painel é público. O botão **Entrar** (login com a conta Google,
via Firebase Authentication) libera mais abas conforme o papel em `acessos/{e-mail}`:

| papel | vê | grava |
|---|---|---|
| (sem login / sem papel) | Painel | — |
| `cronograma` | Painel + Cronograma | — |
| `editor` | tudo | ciclos, batimetrias, planilhas, cronograma |
| `admin` | tudo + aba Acessos | idem + lista de acessos |

Nenhum e-mail fica escrito no código nem nas regras: administradores são só os da coleção `acessos`
(ninguém consegue tirar o próprio papel de admin; se a lista ficar sem admin, edite
`acessos/{e-mail}` pelo console). Quem é cadastrado na aba Acessos só precisa clicar em **Entrar** com
a conta Google daquele e-mail — sem senha e sem e-mail de confirmação.

Quem entra grava o próprio registro em `usuarios/{e-mail}` (nome, foto, último acesso; no máximo uma
vez por hora) — é assim que a aba Acessos lista **todos** os e-mails que já entraram, inclusive os sem
acesso. Clicando no próprio nome, a pessoa pode **pedir acesso** (`solicitacoes/{e-mail}`, sempre
"pendente"); o administrador vê os pedidos ao vivo na aba Acessos (com contador na aba) e aceita —
gravando `acessos/{e-mail}` na mesma operação — ou recusa, com resposta opcional que a pessoa vê.

**Modo relatório** (botão Relatório, ou `index.html#relatorio`): folha 16:9 para prints e
apresentações (PNG ou PDF), aberta a todos. Quem vê o cronograma recebe o avanço por atividade;
o público, por bacia e batelão. Código em `painel/relatorio.js`.

O login usa o botão do Google Identity Services (`accounts.google.com/gsi/client`) e entrega o token
ao Firebase (`signInWithCredential`), sem passar por `otws-csd.firebaseapp.com` (bloqueado na rede da
empresa). Cliente OAuth: "Web client (auto created by Google Service)", id em `controles/firebase/conta.js`.

A página só esconde abas; **quem protege os dados são as regras** (`controles/firebase/firestore.rules`): sem o papel
certo o Firestore recusa a leitura do cronograma/aferição e qualquer gravação, mesmo que alguém
altere o HTML. O cronograma e a aferição só são baixados para quem tem acesso. `secret.html` só
redireciona para o `index.html`.

Na aba Ciclos e aferição, **+ Novo ciclo** e o ✎ de cada linha lançam/corrigem um ciclo a partir do
RDO e gravam só aquele documento (`fonte: "manual"`, `editado_em`). Ao publicar as planilhas, os
ciclos `manual` são mantidos (a edição no painel prevalece). Cada publicação registra `por` (e-mail).

O resumo público leva, de cada atividade de dragagem, só bacia, datas da baseline e volume (liberado em
04/12/2026), para o Painel calcular o previsto como o P6: curva em sino distribuída pelos dias de trabalho de
`calendario_avanco` (seg–sex menos as folgas). Novos feriados: acrescente em `folgas` pelo console. Nomes, tendência, pesos, a aba
Cronograma e seus gráficos continuam restritos. Ele é regravado a cada publicação do cronograma.

**Não publique `cronograma_dragagem.js` junto com o site**: arquivo estático é público e o
cronograma é restrito. (`dados_dragagem.js` só leva o que o Painel mostra: sem divergências, notas, correções nem nomes de planilhas.)

Se o Firebase estiver vazio ou fora do ar, a página usa `dados_dragagem.js` e avisa no topo.

### Endereço publicado
GitHub Pages: **https://jhonnierandler.github.io/controle-dragagem/** (todos os caminhos do app são
relativos, então funciona nessa subpasta; `.nojekyll` desliga o Jekyll do Pages).

### Ativar (uma vez, nos consoles)
1. Firebase › Authentication › Método de login › **Google** › Ativar (E-mail/senha fica desativado).
2. Firebase › Authentication › Configurações › Domínios autorizados: inclua `jhonnierandler.github.io`.
3. Google Cloud › Google Auth Platform › Clientes › Web client › Origens JavaScript autorizadas:
   `https://jhonnierandler.github.io` e `http://localhost:8765` (teste local).
4. Google Cloud › Google Auth Platform › Público-alvo: **Em produção**, tipo Externo.
5. Firestore Database › Regras: cole `controles/firebase/firestore.rules` › Publicar.

Obs.: este projeto não aceita personalizar os modelos de e-mail do Firebase
(`EMAIL_TEMPLATE_UPDATE_NOT_ALLOWED`, só o suporte do Firebase libera) — um dos motivos da troca
para o login Google.

## Novo controle (outra aplicação)

1. Use os arquivos comuns de `../controles/` (login, banco, visual), como os outros sites; não copie.
2. Crie `<controle>.js` com o mapeamento, usando `atualizarControle`, `substituirColecao`,
   `gravarDoc`, `lerColecao` e `registrarPublicacao` com o id do controle.
3. Inclua o id em `escritaAberta` (ou na regra com login) em `controles/firebase/firestore.rules` e publique as regras.

## Cache do navegador

Os arquivos do painel são carregados com `?v=<versão>` (importmap e `<script>` no `index.html`).
Ao publicar uma alteração no código, troque a versão em todos os lugares do `index.html` para que os
navegadores baixem os arquivos novos em vez de usar a cópia em cache.
