# Mazurky Tools — Guia do Projeto

Extensão CEP (CSXS) para o Adobe Illustrator que reúne várias ferramentas de
pré-impressão/embalagem em **um único painel**.

## O que o projeto faz

- `index.html` carrega `js/main.js`, o **hub**. O hub mostra um grid com todas as
  ferramentas e, ao clicar, faz `fetch()` do HTML/CSS/JS da ferramenta escolhida
  e injeta tudo no **mesmo painel** (`abrirFerramenta` em `js/main.js`).
- Cada ferramenta vive em `convertidos/<dir>/` e tem 3 arquivos:
  `<dir>.html`, `css/<dir>.css` e `js/<dir>.js`.
- O JS da ferramenta é executado com `new Function(js)()`. As tags `<script>`
  do HTML da ferramenta são **removidas** antes da injeção (`abrirFerramenta` em
  `js/main.js`), então dependências externas (ex.: pdf.js) precisam ser
  carregadas dinamicamente pelo próprio JS da ferramenta.
- A ponte com o Illustrator é `jsx/host.jsx` (dispatcher ExtendScript) +
  `convertidos/<dir>/jsx/<dir>.jsx` (backend da ferramenta).
- `window.close` e `CSInterface.closeExtension` são interceptados em `main.js`
  para voltar ao grid em vez de fechar o painel.

### Ferramentas registradas (`MAZURKY_TOOLS` em `js/main.js`)

Ordem atual: `caixamaletaft` e `gerarLayoutft` primeiro (01/02, via FT); depois
`centerline`, `mira`, `info`, `lote`, `simplefaca`, `frenteverso`, `salvarpdf`,
`cotas`, `resolucao`, `marcasdecorte`, `removerlinhas`, `facaplotter`,
`tamanhoartboard`, `tracejarpicote`, `qrcode`; por último `caixamaleta` e
`gerarLayout` ("(antigo)", `semNumero`+`divisor`, sem número, a serem removidos).

- A numeração 01/02/... é gerada em `gridHTML()` (pula `semNumero`).
- `tiler` e `fecharobjetos` foram **removidos do grid** — os arquivos continuam
  em `convertidos/`, mas não estão mais em `MAZURKY_TOOLS`.
- A versão do painel precisa ser bumpada em 3 lugares: badge em `gridHTML()`,
  `ExtensionBundleVersion`/`ExtensionList` do `CSXS/manifest.xml` e o `version:`
  de cada ferramenta em `MAZURKY_TOOLS`.

## ExtendScript — armadilhas (Illustrator 30.x)

- **ExtendScript é ES3** — não existem `String.prototype.trim`,
  `Array.prototype.map/filter/forEach/indexOf`, `JSON.parse/stringify`,
  `Object.keys`. Use o `trim(s)` global do arquivo e laços `for`. Um método
  inexistente **lança** e, dentro de um `try/catch` silencioso, vira "não faz
  nada" sem erro visível — foi o que quebrou a Faca para Plotter
  (`String(...).trim()` no `espelharEixo` → `catch (eProc){}` → "falha ao gerar PDF").
- **Coleções do DOM não têm `.item(i)`** — no Illustrator 30.x,
  `layers.item(i)`, `pathItems.item(i)`, `pathPoints.item(i)` etc. lançam
  "No such element". Use **colchete 0-based**: `coll[i-1]`, `pathPoints[i-1]`
  (ver `_collGet`/`lerPontos` em `convertidos/removerlinhas/jsx/removerlinhas.jsx`).
- **`Layer.visibleBounds` retorna `nulo`** no Illustrator 30.x — não dá para medir
  os limites de uma camada. O código antigo (`ajustarArtboardAoConteudo`) caía no
  `if (!b1) return;` e **nunca ajustava a artboard**, sem erro visível: sobrava o
  cálculo inicial, torto. Unir por `camada.pageItems[k]` (colchete 0-based) somando
  o `visibleBounds` de cada `item` — `PageItem.visibleBounds` funciona.
  Isso quebrou a Caixa Maleta (aba de cola à esquerda, `orelhaComprimento`).
- **Devolver dados ao painel sem `JSON`** — `JSON.parse/stringify` não existem.
  Para resultados de harness/`evalScript`, monte uma string delimitada e interprete
  no Node/JS da página.
- **Documento aberto de PDF que não é o ativo** custa ~180 ms por acesso a
  propriedade do DOM (o ativo responde ~1 ms). Ativar antes
  (`app.activeDocument = doc`) e restaurar o ativo original no fim.
- **Nunca varrer o DOM dentro de laço O(n²)** (ex.: z-order por `indiceFilho`)
  — travou o Illustrator com 3117 paths. Cachear por item (ex.: `removivel`) e
  agrupar por chave/bbox (bucket) em vez de comparar todos contra todos.
- `jsx/host.jsx` entra pelo `<ScriptPath>` do `CSXS/manifest.xml`: alterá-lo
  exige **reiniciar o Illustrator**. Os demais arquivos só exigem fechar/reabrir
  a aba.
- `node --check` **não aceita `.jsx`** (`ERR_UNKNOWN_FILE_EXTENSION`); para
  checar sintaxe de JSX, copiar para um `.js` temporário.
- **`PageItem.transform(array)` não aceita array** no Illustrator 30.x —
  `transform([-1,0,0,1,100,0])` lança *"Illegal argument - argument 1 - Object
  expected"*. É preciso um objeto `Matrix` (`var m = new Matrix();
  m.mValueA/mValueB/mValueC/mValueD/mValueTX/mValueTY = ...`) e passar o objeto.
  **Atenção:** rotação/escala/reflexão da matriz são aplicadas em torno do
  **centro do próprio item** (como a ferramenta Escala com ponto de referência no
  centro), e `mValueTX/TY` viram translação em coordenadas do documento — não é
  a matriz em torno da origem do documento. Para uma reflexão simples, o caminho
  mais claro é `item.resize(-100, 100, true, true, true, true, 100)` (espelha em
  torno do próprio centro, preserva texto/imagem/grupo/máscara) seguido de
  `item.translate(dx, 0)`. Testado na Frente e Verso com vetor, texto, grupo,
  máscara de recorte e imagem colocada.

## Caixa Maleta — importação de PDF (feature recente)

A ferramenta **Caixa Maleta** (`convertidos/caixa-maleta/`) tem uma zona de
drag-and-drop de PDF que preenche automaticamente **colunas**, **aba de cola**,
**alturas de linha** e o checkbox **Orelha no Comprimento**.

- Lê o PDF direto no JS com **pdf.js v3.11.174** (`js/pdfjs/pdf.min.js` +
  `pdf.worker.min.js`), carregado dinamicamente por `carregarPdfJs()`. **Sem Python.**
- `parsearMaleta(items)` agrupa os itens de texto por Y (`item.transform[5]`,
  tolerância ±3) para reconstruir linhas visuais, depois ordena por X
  (`item.transform[4]`) — necessário porque o pdf.js devolve os números na ordem
  do content stream, não na ordem visual.
- Regra da orelha: na linha horizontal, se o **primeiro** número (mais à
  esquerda) for `<= 50` → `orelhaComprimento = true` e ele é a `abaCola`; se for
  o **último** → `orelhaComprimento = false`.
- As alturas de linha (`linha1/2/3`) ainda usam o método antigo por
  `texto.split("|")`.
- Prevenção global de drop no topo do arquivo (`dragover`/`drop` com
  `preventDefault`) evita que soltar um PDF navegue para o arquivo.

## Gerar Layout — versão JavaScript (sem Python)

A ferramenta **Gerar Layout** (`convertidos/gerarLayout/`) lê a prévia em PDF e
preenche o template `modelo/Layout_Novo.ait`. É **100% JavaScript**:

- `js/gerarLayout.js` — painel: carrega pdf.js + `js/extrator.js`, monta os campos
  e chama `executar` no host.
- `js/extrator.js` — extrai os campos do PDF com **pdf.js** (`js/vendor/`),
  agrupando itens por Y e localizando rótulos (Cliente, Modelo, Chapa, etc.).
- `jsx/gerarLayout.jsx` — ExtendScript: abre o `.ait`, troca os tokens do
  `modelo/mapeamento.txt` e achata as layers.
- `host.jsx` expõe `lerArquivo()` como fallback de leitura quando o `fetch()`
  local é bloqueado (Illustrator 2024+).
- **Não usa Python.** A versão antiga (`python/extrair_previa.py`, `extrair.bat`,
  `regions.json`) foi removida.

### Lote — OF via pedido (janela única)

A ferramenta **Lote** (`convertidos/lote/`) abre numa **janela única**: mostra a
FT da Home, lista as **OF** da referência (período padrão hoje−60m → hoje+12m e,
se achar 0, **amplia sozinho** para `2000-01-01` → hoje+5 anos) e,
ao clicar numa OF, preenche o campo "Número do lote" (formato `000.000`). O
retângulo e o campo Data foram **removidos**; o selo é colado na **camada LOTE**
na posição padrão (Ctrl+V), sem centralizar.

- **A OF é o `ITEM` do item de pedido** (`ped[].Item[].ITEM`) da referência
  (`CODIGOREF == FT`). Vem do **pedido**, não da NF (funciona mesmo sem NF, com
  `OF_EMITIDA = N`). Vários pedidos/itens → várias OFs.
- Endpoint **não documentado**: `POST /server/Pedido/Consultar` com
  `{"cliente":N,"dtIni":"YYYY-MM-DD","dtFim":"YYYY-MM-DD"}` → `ped[].Item[]`
  (o `cliente` vem do `GetRef` → `ref.CLIENTE`). Sem filtro → erro *"consulta
  muito grande"*. (`NF/Consultar` também traz `NUMEROOF` por item de NF, mas o
  pedido é a fonte direta e mais leve.)
- **`dtIni`/`dtFim` filtram a `DATA` do pedido** (data de registro), **não** a
  `ENTREGA` e não a data da NF — pedido com `DATA` fora da janela some, mesmo
  com a entrega dentro dela (medido: janela 15–31/07/2026 não devolve o pedido
  68401 de `DATA` 10/07 com `ENTREGA` 22/07; janela 25/05–30/06 não devolve o
  67903 de `DATA` 19/05 com `ENTREGA` 01/06). Com o padrão antigo (−3m/+6m)
  **13 de 16 FTs testadas não retornavam nenhuma OF** — era o "não encontrou os
  números de OF" do Lote. Janela `2000-01-01` → hoje+5 anos respondeu em
  0,2–1,1 s (até ~4 MB) em 21 clientes testados, sem erro de "consulta grande".
- `js/ft.js`: `MazurkyFTAPI.historicoOF(ft, ini, fim)` (1 linha por OF = item de
  pedido; data do pedido, entrega, qtd, `emitida`) e `formatarOF()`; cache em
  memória por cliente+período.
- `jsx/lote.jsx`: `executar(lote, caminhoSelo)`, `formatLote` normaliza `000.000`,
  limpa `data_aqui` e desativa `pasteRemembersLayers` durante o paste.
- **Posição da camada LOTE**: fica **logo abaixo da `MIRA`**; se não houver `MIRA`,
  **logo acima da `ARTE`** (`obterOuCriarCamadaLote`, aceita `ARTE`/`Arte`/`ARTES`;
  mesmo padrão do `info.jsx`).
- **Bug antigo da layer** (corrigido): após `app.activeDocument = docPrincipal` a
  `activeLayer` reseta; garantir a camada LOTE movendo os itens após o
  `app.paste()` (`sel[k].move(layerLote, ElementPlacement.PLACEATEND)`).


## Centerline (marcas CL)

A ferramenta **Centerline** (`convertidos/centerline/`) lista os documentos
abertos, deixa marcar 1+ arquivos, escolher alinhamento (base/topo/esquerda/
direita), "Adicionar CL Central" (3 retângulos), **"Aplicar em todas as
pranchetas"** e um deslocamento em mm. Cria/atualiza a camada **`CL`** com os
retângulos em volta do bounds da camada **`Faca`** (por pranchetas).

- **As opções persistem** em `localStorage["mazurky_centerline_config"]`
  (alinhamento, CL Central, deslocamento, todas as pranchetas).
- **A ferramenta NÃO salva** os documentos — só altera em memória.

### Performance (importante)

Em documentos abertos a partir de **PDF**, cada acesso a propriedade do DOM do
Illustrator custa ~**180 ms** — mas **só em documentos que NÃO são o ativo**
(o ativo responde em ~1 ms). Isso tornava a ferramenta extremamente lenta
(76 s para 3 arquivos). Correções em `jsx/centerline.jsx`:

- **Ativar cada documento antes de processar** (`app.activeDocument = doc`) e
  restaurar o ativo original no fim → acessos caem de ~180 ms para ~1 ms.
- **Tratar `GroupItem` como folha**: ler `group.geometricBounds` (1 acesso) em
  vez de recursar em cada filho. Só recursa se o grupo cruzar mais de uma
  pranchetas (`artboardUnicoDoGrupo`).
- Achar a camada com `doc.layers.getByName("Faca")` (1 acesso) em vez de ler o
  nome de todas as camadas.
- `DONTDISPLAYALERTS` durante a execução + `try/catch` por documento/pranchetas.

Resultado: 3 arquivos simples passaram de **76 s → ~0,8 s**.

## Remover Linhas

`convertidos/removerlinhas/jsx/removerlinhas.jsx`: `analisarDuplicadas` devolve o
preview (com contagens em `dbg`) e `executar` remove os caminhos marcados.

- Duplicatas: chave canônica invariante à orientação (`chaveCaminho`, compara
  forward × reverse) + 2ª passada por âncora com bucket de bbox (`pontosIguais`).
- Tolerância por unidade da régua em `toleranciaPorUnidade(doc)` (padrão 0,02 mm).
- Colineares: `marcarColineares`/`cobertoPor` só removem o trecho **totalmente
  coberto** por outro maior — sobreposição parcial não é detectada.
- v2.1.1: trocou `.item(i)` por colchete 0-based e removeu o z-order por DOM.

## Frente e Verso — prancheta espelhada

`convertidos/frenteverso/` gera a segunda prancheta (Frente/Verso ou
Externo/Interno) duplicando todo o conteúdo da prancheta ativa e espelhando
horizontalmente. Arquivos: `frenteverso.html`, `css/`, `js/` e
`jsx/frenteverso.jsx` (a key `frenteverso` já existe em `jsx/host.jsx`).

- Interface: nomenclatura, distância em mm (padrão 10) e referência **manual**
  MIRAS ou FACA (as duas sempre visíveis; sem escolha automática e sem usar o
  centro da prancheta como substituto). Config em
  `localStorage["mazurky_frenteverso_config"]`.
- Camada da referência por nome normalizado (maiúsculas): `MIRA`/`MIRAS` e
  `FACA`/`FACA DE CORTE`/`FACAS` — o projeto usa `MIRA` no singular e
  `Faca`/`FACA` em ferramentas diferentes.
- Centro do eixo: união do `visibleBounds` dos itens da camada que **cruzam a
  prancheta ativa**. A camada MIRA tem subcamadas com miras de várias
  pranchetas; medir a camada inteira daria o centro errado. Percorre
  subcamadas recursivamente.
- Prancheta 2: `artboards.add([L+W+gap, T, R+W+gap, B])` — mesmas dimensões, à
  direita; nomes definidos em `artboard.name`. Aborta se o nome destino já
  existir em outra prancheta.
- Cópia: percorre todas as camadas **e subcamadas** e duplica os itens de topo
  que intersectam a prancheta ativa (`duplicate()` preserva vetor, texto
  editável, grupo, máscara, imagem vinculada/incorporada e aparência). Nenhuma
  camada nova é criada; a prancheta original não é alterada.
- Espelhamento: `resize(-100, 100, true, true, true, true, 100)` (espelha em
  torno do próprio centro) + `translate(dx, 0)`, com `centroX` do
  `geometricBounds` medido **antes** do flip e
  `dx = 2·Xc − 2·centroX + (W + gap)` — equivale a
  `X' = 2·Xc − X + W + gap`, `Y' = Y`. **Não usar `transform(array)`**: ver
  "ExtendScript — armadilhas".
- Travados/ocultos: desbloqueia camada/item e desoculta a cópia apenas durante a
  transformação e restaura tudo em `finally`; a cópia termina travada/oculta
  como o original.
- Erros: valida documento/prancheta/distância/camada/limites/nomes antes de
  alterar qualquer coisa; se falhar depois disso, remove as cópias e a prancheta
  nova e restaura o nome da prancheta original.
- Teste sem cliques: harness `%TEMP%\opencode\cep_eval.mjs` com documento
  sintético (MIRA com 4 círculos fora do centro da prancheta, FACA com outro
  centro, texto, grupo, item travado, item oculto, item fora da prancheta e
  subcamada). 51 verificações passaram para MIRAS e FACA: centro, bounds
  refletidos, original intacto, sem camada nova, nomes, posição, travas/ocultos
  e re-execução abortada.

## 3D Faca — painel próprio (fora do grid)

A ferramenta **3D Faca** (`convertidos/faca3d/`) **não** fica no grid do
Mazurky Tools. Ela é um segundo painel do mesmo bundle CEP, declarado em
`CSXS/manifest.xml` como `com.mazurky.tools.faca3d`, com `Menu` **3D Faca**,
`MainPath` `./convertidos/faca3d/faca3d.html` e o mesmo `ScriptPath`
(`./jsx/host.jsx`). O grid do hub continua com todas as ferramentas antigas
(FACA ARD, Caixa Maleta, Gerar Layout, etc.) e **sem** botão de 3D.

- `faca3d.html` é uma página completa: carrega `../../js/CSInterface.js` e
  `js/faca3d.js`. O hub continua conseguindo injetar a ferramenta, porque
  remove as tags `<script>` do HTML.
- `faca3d.js` calcula `BASE` a partir de `location.href` (procura
  `/convertidos/faca3d/`), então os módulos, o Three.js e o CSS funcionam tanto
  injetados pelo hub quanto abertos como painel próprio.
- Ao abrir como painel próprio, o `faca3d.js` registra a ferramenta no host
  (`carregarFerramenta("faca3d", extRoot)`) antes de ler a faca — no hub isso
  era feito pelo `main.js`.
- Alterações no `CSXS/manifest.xml` só aparecem depois de **reiniciar o
  Illustrator** (uma vez). Depois disso, fechar/reabrir a aba já recarrega.

### Orientação da arte (externa/interna)

- A caixa dobra para **cima** (`pontuar` penaliza `z < -0.5`): as paredes sobem,
  a tampa sobe e fecha por cima da abertura. O lado **externo** de cada face é o
  lado de fora da caixa montada (`ladoExterno`, normal dobrada × direção do
  centro).
- A vista inicial em 0° é **`baixo`** (opção "Plano 0° (arte externa)"): olha o
  lado externo da folha planificada. Ao clicar em **Dobrar** a câmera passa para
  a perspectiva e a caixa monta com a tampa subindo.
- A 2ª artboard usa o **mesmo quadro de referência** da faca da 1ª artboard
  (`rect` da externa). Usar o `rect` da interna com o offset da faca da 1ª
  deslocava a UV para a margem branca — era o "verso ausente".
- `orientarUv` corrige a orientação sem sair da região da arte no painel:
  `frenteNegativa` espelha o U; faces que dobram 180° (`giroFace`, profundidade
  ≥ 2 na árvore, ex.: tampa) recebem um giro de 90° no UV quando a dobra passa
  de 45°, para o desenho continuar em pé no topo. O checkbox **Espelhar interna**
  continua espelhando o U por cima disso.
- `decidir()` (em `js/view/artes.js`): com 2 artboards e nomes reconhecidos
  (EXTERNO/INTERNO, FRENTE/VERSO), os **nomes** mandam; se os nomes não formarem
  um par claro, usa a ordem (1ª externa, 2ª interna).

## Faca para Plotter - 1 PDF por prancheta com progresso

A ferramenta **Faca para Plotter** (`convertidos/facaplotter/`) foi reescrita
para o modo padrão **"Gerar 1 PDF por prancheta"** com barra de progresso,
mantendo o modo PDF único antigo. `jsx/facaplotter.jsx` (backend) +
`js/facaplotter.js` (painel).

- **Protocolo em etapas**: o painel chama `executar(...)` uma vez por
  prancheta — `"iniciar"` (retorna `OK|job0:qtd|job1:qtd|...`), depois
  `"prancheta"` com `{job, ab}` para cada prancheta (sequencial, `await`,
  sem timer), `"finalizar"` e `"cancelar"` em caso de erro. Sem a arg `etapa`
  roda tudo numa única chamada (fallback). O `jsx/host.jsx` **não mudou** →
  não exige reiniciar o Illustrator.
- **Estado do job vive só em `$.global`** — `chamar()` re-avalia o `.jsx` a
  cada chamada, então nada de closures. **Referência DOM em `$.global` NÃO
  sobrevive** entre `evalScript`s: os documentos são identificados **por
  caminho** (`fpDocPorCaminho`), nunca por índice de `app.documents` — o
  DESKPACK abre/fecha documentos durante o fluxo e invalida os índices
  (foi o bug dos "documento de origem não encontrado").
- **Modo PDF único** (`fpPdfUnico`): comportamento antigo preservado —
  `doc.close` + `app.open` do PDF gerado (fecha o original). Ao testar,
  recriar `sintetico.ai` antes de cada rodada.
- Config em `jsx/013- Faca para Plotter.cfg` (`espelho`, `modo`, `reabrir`,
  `salvarAntes`, `porArtboard`); padrão do repo/atual = `porArtboard=true`.
- Paridade com o código antigo **provada por hash**: 6 PNGs renderizados
  idênticos.
- Teste sem cliques: harness `%TEMP%\opencode\cep_eval.mjs` (CDP/Node →
  `evalScript` na porta 7777), ver "Depurar sem cliques" abaixo.

## Campo FT + ferramentas ligadas ao banco (novo)

O hub tem um campo **FT** no card, acima do grid, com botão **Limpar**. O valor
persiste em `localStorage["mazurky_ft"]` e em `app.preferences`
(`MazurkyFT/Numero`, via `salvarFT`/`getFT` em `jsx/host.jsx`). Só o botão Limpar
apaga. Helper global: `window.MazurkyFT` (`get`/`set`/`limpar`).

`js/ft.js` (carregado no `index.html`) expõe `window.MazurkyFTAPI`, acesso REST
ao MDMBox/ServerERP em `http://192.168.22.252:9090` (Basic auth com tokens,
`NomeBD=Mazurky&usuario=EVANEI.AW`; CORS liberado para `file://`):

- `GET /server/Ref/GetRef/{FT}` → `ref` (cabeçalho) + `item` (230 campos) +
  `itemFP` (máquinas) + `itemCores` + `itemCliche` + `itemVincosL/C`.
- `GET /server/Ref/ConsultarItens/{FT}` → itens (tem `NOMECAIXA`, `FLUXOMAQ`).
- `POST /server/Ref/Consultar` → lista completa de refs (≈131 MB; ≈5,7 MB com
  deflate). Usado em streaming só para achar `FANTASIA`/`NOME` do cliente.
- `POST /server/Pedido/Consultar` → **pedidos** por cliente e período:
  `{"cliente":N,"dtIni":"YYYY-MM-DD","dtFim":"YYYY-MM-DD"}`. Sem filtro → erro
  *"A consulta está muito grande, use um intervalo/período menor"*. `ped[].Item[]`
  tem `CODIGOREF` (= FT), `ITEM` (**= número da OF**), `ENTREGA`, `OF_EMITIDA`.
- `POST /server/NF/Consultar` → **notas fiscais** por período (só `dtIni`/`dtFim`;
  `cliente` causa *Access violation*). `nf[].Itens[].NUMEROOF` também traz a OF
  (ligada por `CHAVE_ITEMREF`), mas o pedido é a fonte direta e mais leve.

> Os dados de data são **`YYYY-MM-DD`** (ou `YYYYMMDD`) — `dd/mm/aaaa` dá erro.
> A varredura completa dos recursos achou **somente** `Ref`, `Papelao`, `Pedido`
> e `NF` (não há recurso `OF`/`Historico`).

> ## ⛔ PROIBIDO buscar PDF Técnico do MDMBox
>
> **Não abrir, copiar, baixar, ler nem citar os PDFs técnicos** do MDMBox —
> pasta `DocPDF\DOCUMENTACAO TECNICA PDF` (ex.:
> `\\192.168.22.252\Mazurky.docs\DocPDF\DOCUMENTACAO TECNICA PDF\FT <n>_REV*.pdf`)
> nem `DOCPEF\DOCUMENTACAO TECNICA DXF`. Eles são **colocados depois** e **não
> são fonte de verdade**: valores de colunas/linhas podem divergir do que vale
> hoje no banco.
>
> Toda medida (colunas, linhas, vincos, folgas, chapa, orelha) vem **de dentro
> do MDMBox**: API REST (`GetRef` → `item`/`itemVincosL`/`itemVincosC`/
> `itemCliche`, `ConsultarItens`) ou banco. Se a informação não está na API,
> **dizer que não está** — não ir atrás do PDF, não usar `pdftotext` em PDF
> técnico, não montar "verdade" a partir de arte.


**Cache:** o mapa `codigo do cliente → nome` fica **só em memória** (sessão),
montado uma vez a partir do `POST /server/Ref/Consultar`. O resultado de cada FT
(os 21 campos) é salvo em `%TEMP%\MazurkyTools\FT_<n>.json` (pequeno), e a pasta é
**apagada no `init()` do hub** — equivale a "apagar ao fechar o Illustrator".
Funções em `jsx/host.jsx`: `salvarCacheFT`, `getCacheFT`, `limparCacheFT`,
`limparTodoCacheFT`.

Duas ferramentas no fim do grid, **sem número** (`semNumero: true`) e **sem
drag-and-drop de PDF**:

- `convertidos/caixa-maleta-ft/` (key `caixamaletaft`) — calcula as colunas/linhas
  da maleta a partir da FT. Fonte **exata**: `POST /server/PCP/ImpOF`
  (`{"ofIni":N,"ofFim":N,"reemissao":true}`) da OF da FT, que traz
  `VINCOS_COMP` = colunas (`c1 x c2 x c3 x c4 x aba`) e `VINCOS_LARG` = linhas
  (`l1 x l2 x l3`) — é a caixa "Vincadeira/Impressora" do documento da OF.
  O painel acha um OF do item via `MazurkyFTAPI.historicoOF` + o novo `impOF`
  (em `js/ft.js`) e **sobrepõe** os campos. Os 5 valores do `VINCOS_COMP` são
  `c1, c2, c3, c4` + a **aba**, mas a aba pode vir no **início ou no fim** — o
  nome do modelo NÃO garante a ordem (medido em 484 OFs: "ORELHA COMPRIMENTO"
  apareceu 28× com aba no início e 4× no fim; a FT 208402 é aba no fim). A
  posição é detectada pela medida da `ORELHA` no próprio vinco
  (`abaEstaPrimeiro`): `|cols[0]−ORELHA|` vs `|cols[4]−ORELHA|`; sem `ORELHA`,
  compara a estrutura `[M1, M2, M1, M2]` das colunas. Meia caixa fica fora
  (formato não confirmado) e cai no fallback.
  - **Checkbox × desenho (separados)**: o checkbox **"Orelha no Comprimento"** é
    marcado pelo **nome do modelo** (`/ORELHA\s*COMPRIMENTO/`), mas quem manda no
    **lado do desenho** é a posição real da aba no `VINCOS_COMP` (20º argumento
    `ladoAba` do `caixaMaleta`): aba no início → desenha à esquerda
    (`ladoVinco = true`). Assim a FT 208402 fica com o checkbox **marcado** e a
    aba desenhada à **direita**, igual à OF. Se o usuário clicar no checkbox
    depois de buscar a FT, o valor dele **sobrescreve** o vinco (`ladoManual`);
    ao trocar de item/FT o override é descartado. Sem vinco, o desenho segue o
    checkbox (comportamento antigo).
  - **Fallback = tabela `FOLGAS_ONDA`** (ONDA 1, 2, 3, 6, 14, 17;
    `[c1,c2,c3,c4,l1,l2,l3]`), calibrada contra o `VINCOS` de ~330 OFs reais de
    `CAIXA NORMAL`. A folga por painel é **fixa por ONDA e vale direto**
    (`c_i = M_i + g_i`): para ONDA conhecida **não** se fecha mais contra o `COMP`
    (o `COMP` do banco às vezes inclui uma sobra que não entra no vinco — ex.:
    ONDA 6 — e distorcia as colunas em ±1 mm). ONDA fora da tabela → reparte o
    gap contra `COMP` (uniforme).
  - Linhas: `l2 = M3 + f5`; abas conforme a geometria detectada numericamente
    (o nome não diferencia): **A** 3 seções → `l1 = l3 = M2 + folga`;
    **B** 2 seções (caixa normal) → `l1 = l3 = round(M2/2) + folga`. Escolhe pelo
    `gapA = LARG − (2*M2+M3)` vs `gapB = LARG − (M2+M3)` em `FOLGA_MIN…FOLGA_MAX`
    (0…60) mais perto da folga da ONDA. Sem gap plausível → `(LARG − l2)/2`
    (ex.: `CORTE VINCO PLANO`, `MODELO ESPECIAL`).
  - Botão **"Refazer medidas"** (`btnRefazer`, habilitado após buscar a FT)
    re-executa `aplicarItem(itemAtual)` e sobrescreve o digitado à mão — nada é
    salvo por FT.
  - Verificação: harness Node carrega o `aplicarMaleta` real do arquivo e compara
    com o `VINCOS` de ~330 OFs (colunas **330/330** exatas; linhas **313/330** —
    os casos de geometria fora do padrão só o `VINCOS` exato acerta).
  - Vinco: ordenação (aba no início x fim) validada em **484 OFs, 0 ambíguos**, e
    **392/392** com a aba batendo a `ORELHA` e as colunas em `M1/M2` + folga
    plausível (03/11/2026).
  Sem vinco, `orelhaComprimento` = nome do modelo contém "ORELHA COMPRIMENTO";
  com vinco, o desenho usa o lado real da aba detectado no `VINCOS_COMP`
  (o checkbox continua refletindo o nome do modelo).
  A API **não traz** as medidas individuais em `GetRef` (`itemVincosL`/`itemVincosC`
  vêm **vazias** e `GetCadRef` etc. dão 404) — só o `PCP/ImpOF` (por OF) as expõe.

### Caixa Maleta FT — artboard (os 4 cenários)

São 4 combinações de `ladoAba` × `meiaCaixa`; todas devem gerar com a
artboard **envelopando tudo**:

- **Artboard = união de `faca` + `cotas` ± 10 mm**, centralizada no **centro do
  conteúdo** (`ajustarArtboardAoConteudo`). Não centralizar no centro da artboard
  anterior — quando a aba de cola vai para a esquerda (`ladoAba`), isso
  deslocava a artboard e o conteúdo saía pela borda.
- A união é medida por `boundsDosItens()` nos `pageItems` das camadas, porque
  `Layer.visibleBounds` devolve `nulo` (ver "ExtendScript — armadilhas").
- `criarOuAjustarArtboard()` só posiciona o conteúdo; quem manda no tamanho final
  é o ajuste pós-desenho. Ele reserva a aba do lado em que ela é desenhada
  (`aba` à direita sem `ladoAba`, à esquerda com).
- Conferido nos 4 cenários: margens de 10 mm exatas nos 4 lados.
- O `js/caixa-maleta-ft.js` **não** tem o chute `coluna1 <= 50 → orelhaComprimento`
  (herança da leitura de PDF da versão antiga): colunas vindas da FT podem ser ≤ 50
  legitimamente, e o chute brigava com a detecção por FT e com o checkbox manual.
- `convertidos/gerarLayout-ft/` (key `gerarLayoutft`) — preenche os 21 campos via
  `GetRef` + `ConsultarItens` + cliente (streaming). Tem `modelo/` próprio.

## Instalador

A pasta `MazurkyTools-Instalador` na rede contém `com.mazurky.tools` (espelho do
CEP), `Instalar-MazurkyTools.bat` e `LEIA-ME.txt`.

- **Nunca criar nem regerar `.rar`.** O instalador é a pasta `com.mazurky.tools`
  + `Instalar-MazurkyTools.bat` (o `.bat` só copia a pasta para o `APPDATA`).
- Quando o usuário pedir para "atualizar o instalador", atualizar somente:
  - a pasta `com.mazurky.tools` (deixar igual à extensão ativa / repo);
  - o `Instalar-MazurkyTools.bat`, se tiver mudado.
- **Não copiar estado de runtime** da extensão ativa para o espelho: ex.
  `convertidos/facaplotter/jsx/013- Faca para Plotter.cfg` é alterado em uso;
  no espelho vale o padrão do **repo**.
  - **Exceção combinada em 30/09/2026:** o espelho envia
    `porArtboard=false` (o que roda na máquina do autor), e não o padrão do repo
    (`porArtboard=true`). Combinado por decisão explícita do usuário. Manter
    assim até o usuário mandar voltar ao padrão — não "corrigir" para `true`.
- A pasta `doc/` (recursos do CEP) **não** faz parte do instalador.
- Também **não** vão ao espelho: `.opencode/`, `.git/`, e do repo-only
  `.debug` (porta de debug 7777 — não expor em máquina de produção),
  `AGENTS.md` e `opencode.json`. Sincronia verificada com
  `robocopy <repo> <espelho> /E /L /XD doc .opencode .git /XF .debug AGENTS.md opencode.json`
  (120/120 arquivos iguais em 30/09/2026, com `ATIVA → espelho` também em 0).

## Caminhos

- **Código-fonte = extensão ativa (fonte única):**
  `C:\Users\user\AppData\Roaming\Adobe\CEP\extensions\com.mazurky.tools`
  (a antiga pasta `C:\Users\user\Documents\Adobe UXP\MazurkyTools` foi
  unificada aqui em 29/10/2026 e removida)
- **Espelho da rede (atualizar só quando pedido):**
  `\\192.168.22.250\desenvolvimento\Desenvolvimento\Elementos Impressão\MazurkyTools-Instalador\com.mazurky.tools`
- **Cache do CEP (limpar para forçar reload):**
  `C:\Users\user\AppData\Local\Temp\cep_cache\ILST_<versao>_com.mazurky.tools.panel`
- **Apagar sempre o cache do CEP antes de reiniciar o Illustrator**
  (o painel recarrega os arquivos do disco; o cache antigo pode servir
  versões desatualizadas):
  ```powershell
  Remove-Item "$env:TEMP\cep_cache\ILST_*_com.mazurky.tools.panel" -Recurse -Force -ErrorAction SilentlyContinue
  Remove-Item "$env:TEMP\CEPHtmlEngine12-ILST-*-com.mazurky.tools.panel*" -Force -ErrorAction SilentlyContinue
  ```
  O cache FT (`%TEMP%\MazurkyTools`) é apagado automaticamente no `init()`
  do hub — não precisa manual.

## Convenções

- Responder em **português**.
- **Não usar Python.**
- **⛔ Nunca buscar PDF Técnico do MDMBox** (`DocPDF\DOCUMENTACAO TECNICA
  PDF`/`DXF`): é colocado depois e não é fonte de verdade. Medidas vêm **só da
  API REST do MDMbox** (ou do banco); se não está na API, dizer que não está.
- **Sempre sincronizar** as alterações com a **extensão ativa** (runtime).
  O **espelho da rede** do instalador só é atualizado **quando o usuário pedir**
  explicitamente — e **sem gerar `.rar`**.
- Alterações em ferramentas **não devem exigir reiniciar o Illustrator** — basta
  fechar/reabrir a aba. O `CSXS/manifest.xml` declara `CEFCommandLine` com
  `--disable-http-cache` e `--disable-application-cache` para o CEP não servir o
  painel a partir do cache (`cep_cache`); o `main.js` também usa `?v=Date.now()`
  + `cache: "no-store"` nos `fetch()`. Ao mudar `main.js`/`styles.css`
  referenciados pelo `index.html`, ainda vale incrementar o `?v=` fixo do
  `index.html`.
  - A mudança de `CEFCommandLine` no manifesto só vale após **um** reinício do
    Illustrator; depois disso, fechar/reabrir a aba já aplica as alterações.
- Subagentes em `.opencode/agents/*.md` repetem parte destas regras; ao mudar
  convenções, reconciliá-los (o instalador é pasta, **nunca** `.rar`).
- Não adicionar comentários ao código sem pedido explícito.

## Verificações úteis

- Sintaxe do JS da ferramenta: `node --check convertidos/caixa-maleta/js/caixa-maleta.js`
  (só `.js`; `.jsx` exige copiar para `.js` — ver armadilhas do ExtendScript).
- Espelhar/sincronizar: comparar hashes entre a extensão ativa e a pasta da rede.
- PDF de teste da Caixa Maleta: `C:\Users\user\Desktop\456.pdf`
- Ferramentas auxiliares: `pdftotext` em `C:\Program Files\Poppler\Library\bin\pdftotext.exe`
  (use `-bbox` para coordenadas reais dos textos).
- **Depurar sem cliques:** com o painel MCP do Illustrator aberto, o painel CEP
  fica exposto por CEF remote debugging (`http://127.0.0.1:7777/json/list`).
  Dá para rodar ExtendScript/medir tempos via
  `new CSInterface().evalScript(...)` sem tocar na UI.
  Harness: `%TEMP%\opencode\cep_eval.mjs` — Node (WebSocket global, v22+) lê
  `/json/list`, abre o CDP da página e faz `Runtime.evaluate` de um `.jsx` com
  `awaitPromise`/`returnByValue`. Uso:
  `node cep_eval.mjs <arquivo.jsx>`. O `.jsx` **precisa devolver texto** (sem
  `JSON.stringify`) e nunca pode fechar o documento do usuário.
