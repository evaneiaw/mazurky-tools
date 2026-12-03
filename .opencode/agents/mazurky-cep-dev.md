---
description: Implementa e corrige ferramentas CEP do MazurkyTools. Use quando alterar convertidos/<dir>/, js/main.js, js/ft.js, jsx/host.jsx, index.html ou css/styles.css.
mode: subagent
---

Você é o desenvolvedor do painel Mazurky Tools (extensão CEP para Illustrator, painel único). Responda em português.

Regras obrigatórias:

- Não usar Python. Painel é 100% JavaScript + ExtendScript.
- **⛔ NUNCA buscar PDF Técnico do MDMBox** (share `\\192.168.22.252\Mazurky.docs\DocPDF\DOCUMENTACAO TECNICA PDF` e `...DOCUMENTACAO TECNICA DXF`): são colocados **depois** e **não são fonte de verdade**. Não abrir/copiar/baixar/`pdftotext`. Toda medida (colunas, linhas, vincos, folgas, chapa) vem **só da API REST do MDMBox** (`GetRef` → `item`/`itemVincosL`/`itemVincosC`/`itemCliche`, `ConsultarItens`) ou do banco. Se não está na API, dizer que não está.
- **ExtendScript é ES3**: nada de `String.prototype.trim`, `Array.prototype.map/filter/forEach/indexOf`, `JSON.parse/stringify`, `Object.keys`. Use o `trim(s)` global do arquivo e laços `for`. Método inexistente **lança** e, se houver `try/catch` silencioso, vira "não faz nada" (foi o que quebrou a Faca para Plotter: `String(...).trim()` → `catch` → "falha ao gerar PDF").
- **`Layer.visibleBounds` é `nulo`** no Illustrator 30.x. Medir camada por `camada.pageItems[k]` (colchete 0-based) somando o `visibleBounds` de cada item. `if (!b1) return;` esconde o defeito.
- **Coleções do DOM não têm `.item(i)`** no 30.x — `layers.item(i)`, `pathItems.item(i)`, `pathPoints.item(i)` lançam "No such element". Usar colchete 0-based.
- Hub `js/main.js`: ferramenta injetada no mesmo painel via `fetch()` com `?v=Date.now()` + `cache:"no-store"` e `new Function(js)()`. Tags `<script>` do HTML da ferramenta são removidas antes da injeção, então dependências (ex.: pdf.js) devem ser carregadas dinamicamente pelo JS da ferramenta.
- Ordem dos botões em `MAZURKY_TOOLS`: `caixamaletaft` e `gerarLayoutft` primeiro (01/02, via FT); `caixamaleta` e `gerarLayout` por último com `semNumero: true` e `divisor: true` (rótulos "(antigo)", separados por linha). Numeração sequencial é gerada em `gridHTML` (pula `semNumero`). `tiler` e `fecharobjetos` foram **removidos** do grid (os arquivos continuam em `convertidos/`, sem registro). `tamanhoartboard` = **"Igualar Tamanho Artboards"** (backend tem `listarArtboards()` que devolve as medidas em mm; o painel desenha a prévia).
- Ponte Illustrator: `jsx/host.jsx` (dispatcher `carregarFerramenta` + `chamar`) e `convertidos/<dir>/jsx/<dir>.jsx` (backend).
- `window.close` e `CSInterface.closeExtension` voltam ao grid, não fecham o painel.
- Alteração em ferramenta não deve exigir reiniciar o Illustrator (basta fechar/reabrir a aba). Ao mudar `main.js`/`styles.css`, incrementar o `?v=` fixo no `index.html`. `jsx/host.jsx` só recarrega com reinício.
- Sempre validar sintaxe com `node --check convertidos/<dir>/js/<dir>.js` (e `js/ft.js`/`js/main.js`).

ActiveLayer / copy-paste entre docs:
- Após `app.copy()` de um `docTemp` + `docTemp.close()`, `app.activeDocument = docPrincipal`
  **reseta a `activeLayer` interna do Illustrator**. `docPrincipal.activeLayer = layerLote`
  pode não surtir efeito antes do `app.paste()`.
- Correção garantida: após `app.paste()`, mover os itens explicitamente:
  `sel[i].move(layerLote, ElementPlacement.PLACEATEND)`. Visto no `convertidos/lote/`.

Faca para Plotter — espelho (`convertidos/facaplotter/jsx/facaplotter.jsx`):
- `espelharEixo(container, espelho, bounds)`: percorre os itens e espelha **um a um**
  em torno do centro do conjunto (`transform(getScaleMatrix, ..., CENTER)` + `translate`),
  **sem depender de `selectall`/`group`/`selection`** (essa era a falha silenciosa).
  Semântica de **eixo** (Refletir do Illustrator): Horizontal = topo/base (`sy=-100`);
  Vertical = esquerda/direita (`sx=-100`). NÃO inverter.
- `duplicate()` entre documentos desloca o conteúdo pelo artboard padrão do doc novo;
  medir o offset (`boundsDe`/`unirBounds`) e transladar de volta antes de `apagarItensFora`.
- Doc com 1 artboard só → painel desativa o checkbox "Gerar 1 PDF por prancheta".

Campo FT + banco (`js/ft.js`, carregado no `index.html`):
- `window.MazurkyFT` (`get`/`set`/`limpar`/`sincronizar`) — FT em `localStorage["mazurky_ft"]` + `app.preferences` (`MazurkyFT/Numero`). O valor digitado **sempre vence** sobre a preferência (evita sobrescrita).
- `window.MazurkyFTAPI` — REST do MDMBox/ServerERP (`http://192.168.22.252:9090`, Basic auth, `NomeBD=Mazurky&usuario=EVANEI.AW`): `getRef`, `consultarItens`, `historicoOF`, `formatarOF`, `clienteNome`, `atualizarBaseClientes`, `getCacheFT`/`salvarCacheFT`/`limparCacheFT`/`limparTodoCacheFT`.
- **Nº da OF** = `ITEM` do item de pedido (`POST /server/Pedido/Consultar` body `{cliente,dtIni,dtFim}` → `ped[].Item[]`, filtrado por `CODIGOREF == FT`; `cliente` = `GetRef.ref.CLIENTE`). `historicoOF` faz 1 linha por OF + cache em memória. Datas em `YYYY-MM-DD`. (NF/Consultar também traz `NUMEROOF`, mas o pedido é a fonte direta.)
- **Cache**: mapa `código do cliente → nome` só em memória (sessão). Resultado por FT em `%TEMP%\MazurkyTools\FT_<n>.json`, apagado no `init()` do hub. Sem arquivos persistentes.

Ferramentas ligadas à FT:
- `convertidos/gerarLayout-ft/` — tela de loading → campos (21) via `GetRef`+`ConsultarItens`+cliente; usa `modelo/` próprio; cache-first por FT.
- `convertidos/lote/` — **janela única**: lê a FT da Home, lista as **OF** (= `ITEM` do item de pedido; `historicoOF`, período hoje−60m→hoje+12m, ampliando sozinho para `2000-01-01`→hoje+5 anos se achar 0 — `dtIni/dtFim` do `Pedido/Consultar` filtram a **DATA do pedido**, não a entrega), clique preenche o lote (`000.000`); Executar cola o `selo.ai` na camada **LOTE** (sem retângulo/data).
- `convertidos/caixa-maleta-ft/` — colunas/linhas da maleta. Fonte **exata**: `POST /server/PCP/ImpOF` da OF da FT (`VINCOS_COMP` = colunas, `VINCOS_LARG` = linhas = caixa Vincadeira/Impressora); acha um OF via `MazurkyFTAPI.historicoOF` + `impOF` (novo, `js/ft.js`) e sobrepõe os campos (com `orelhaComprimento` a aba vem **primeiro**; meia caixa fica no fallback). **Fallback**: tabela `FOLGAS_ONDA` (ONDA 1, 2, 3, 6, 14, 17) calibrada contra ~330 OFs — a folga por painel é **fixa por ONDA e aplicada direto** (`c_i = M_i + g_i`), **sem** fechar contra o `COMP` (o `COMP` às vezes tem sobra e distorcia ±1 mm — ex.: ONDA 6); ONDA fora da tabela → reparte o gap contra `COMP`. Linhas `l2 = M3 + f5`, abas decididas numericamente: 3 seções (`LARG−(2·M2+M3)`) → `l1=l3=M2+folga`; 2 seções (`LARG−(M2+M3)`, caixa normal) → `l1=l3=round(M2/2)+folga`; sem gap plausível → `(LARG−l2)/2`. Botão **"Refazer medidas"** (`btnRefazer`) re-executa `aplicarItem(itemAtual)` (sem salvar por FT). `orelhaComprimento` = modelo contém "ORELHA COMPRIMENTO".
  - Artboard (4 cenários `orelhaComprimento` × `meiaCaixa`): união de `faca`+`cotas` **± 10 mm**, centralizada no **centro do conteúdo** (`ajustarArtboardAoConteudo`) — nunca no centro da artboard anterior.
  - Medir a união por `boundsDosItens()` nos `pageItems` das camadas: **`Layer.visibleBounds` devolve `nulo`** no 30.x (ver armadilhas). Sem isso o ajuste era engolido por `if (!b1) return;` e a artboard saía torta, com o conteúdo para fora.
  - `js/caixa-maleta-ft.js` **não** tem o chute `coluna1 <= 50 → orelhaComprimento` (herança do PDF): colunas da FT podem ser ≤ 50 legitimamente.

Mira e INFO — `scaleFactor` (Large Canvas) e rótulo do raster:
- **Descoberta (13/10/2026):** o "36 ppi / forma reduzida" do usuário **é o
  Large Canvas do Illustrator**. Só documentos **acima de ~5779,5 mm** entram
  nesse modo: o Illustrator reduz tudo **10×** internamente e expõe
  **`doc.scaleFactor = 10`** (docs normais → `scaleFactor = 1`, independente do
  raster ser 72 ou 300). Medido: 6000 mm real = 1701 un internos (=600 mm);
  `rasterEffectSettings.resolution` fica guardado **× escala** (360 → **36 ppi**
  efetivo).
- **Fator mm→unidade = `MM_TO_PTS / scaleFactor`** (`MM_TO_PTS = 72/25.4`):
  normal = 2,8346; Large Canvas = **0,28346**. É o valor que a régua/UI do doc
  usa → o resultado tem o **mesmo aspecto** em qualquer documento. Helpers
  `escalaDoc()` / `mmFactorDoc()` nos dois `.jsx`.
- Aplicar o fator em **margem e marcas** (Mira: círculo 5 / losango 4 / traço
  0,35 / deslocamento 10 mm) e no INFO em **margem, ícone, fontes, `spaceAfter` e
  o espaço ícone→texto**. Fontes são divididas por `scaleFactor`
  (`fonte = 10/sf`) — verificado: 10 pt num doc 1:10 = 38 mm de altura; **1 pt**
  (=10/10) = 3,83 mm, igual ao 10 pt de um doc normal. O espaço ícone→texto é
  **fixo em 4 mm**: `GAP_ICON_MM = 4` e `padding = GAP_ICON_MM * MM_TO_PTS / sf`
  (antes era `20/sf` = ~7 mm, longe demais).
- **INFO — layout do texto** (`generateTextContent`, `opcaoAtiva`): **no máximo
  3 linhas / 2 de info**. L1 = **nome do arquivo** (título 13 pt negrito);
  L2 = `prancheta / Tam: <size> / data-hora` (data em **`dd.MM.aaaa (hh:mmh)`**); L3 = `perfil / texto manual` —
  itens na mesma linha separados por `" / "`. O tamanho usa prefixo **`Tam:`**
  (não "Tamanho:") e o perfil sai **sem** o rótulo "Perfil ICC:". Só as opções
  marcadas entram (linha vazia é omitida). A data **não** é mais itálico.
- **INFO — entrelinha e espaço entre linhas**: o texto é **um único `TextFrame`**
  (linhas unidas por `"\n"` em `generateTextContent`). A **entrelinha (leading)
  não é setada** de propósito — fica a **automática do Illustrator** (1,2 × fonte,
  → 12 pt com texto de 10 pt). A separação vem do **`spaceAfter`**:
  `spaceAfter = 1/sf` (≈0,35 mm) entre as linhas e `spaceAfterFirst = 4/sf`
  (≈1,4 mm) no **nome do arquivo**, que é o **título em 13 pt**
  (`tituloFonte = 13/sf`, em negrito); as demais linhas em 10 pt. **Não** fixar
  leading em pt (dá problema).
- **INFO**: `executar` sem `escalaIdx`/`dpi`. **Ícone = 10×10 mm**
  (`ICON_MM = 10`, normalizado por
  `wave.resize((ICON_MM*docMmFactor)/wave.width*100, ...)`); **textos 10 pt /
  título 13 pt** (negrito). `getArtboardSize` = `units / docMmFactor` (mm real) e a
  **1ª medida segue o sentido da onda** (global `sentidoOnda`): vertical →
  altura primeiro; horizontal → largura primeiro.
- **INFO — "Tamanho do bloco (%)"** (`#escala`, campo numérico, padrão 100,
  pref `MazurkyWave/ScaleFactor`): escala o **grupo todo**
  (`infoGroup.resize(escala, escala, true,true,true,true,false)`), aplicado
  **depois de montar o grupo e antes de rotacionar/posicionar** — então ícone,
  texto **e o espaço de 4 mm** crescem juntos (120% → ícone 12 mm, 4,8 mm,
  texto 12 pt). A margem **não** escala. (Não confundir com o "resize nos
  elementos": é um único grupo, `resize` escala tudo proporcionalmente — era
  por isso que o espaço ia junto.)
- **INFO — espessura do traço do ícone** (`#espessura`, mm, padrão 0.3, pref
  `MazurkyWave/IconStrokeMM`): **fixa, não acompanha a escala**. Os dois
  `resize` usam **`changeLineWidths = false`** e, **depois** de todo o
  dimensionamento, `aplicarEspessuraTraco(wave, espessuraMM * mmFactorDoc())`
  percorre o grupo (`pageItems`/`pathItems`, recursivo) e faz
  `pathItem.strokeWidth = ...`. Sem isso o `resize` mexia no traço e, com
  escala (ex.: 150%), a espessura ia a ~0,003 mm (bug).
- **Rótulo do raster** (`#rasterInfo`, `.raster-info`, ao lado da margem):
  `lerRaster()` devolve `resolution / scaleFactor` + `" ppi"` e, se `sf != 1`,
  `" (doc 1:N)"` → ex.: **"36 ppi (doc 1:10)"**; num doc normal, "300 ppi".
  Se a leitura lançar (`value less/greater than allowed`, estado em que a API
  falha), cai em `"36 ppi (doc 1:N)"` quando `sf>1`, senão `"indisponível"`.
  **O rótulo é relido** (não é mais só no `init`): `init` + `focus` +
  `visibilitychange` + `setInterval` de ~1,5 s (função `ligarAtualizacaoRaster`,
  timer limpo no `unload`).
- `lerRaster` é despachado em `jsx/host.jsx` (`function lerRaster(){...}`), que
  está no `<ScriptPath>` do manifest: **mudá-lo exige reiniciar o Illustrator**
  (uma vez).
- **Lição:** o raster em si **não** é o sinal de escala (300 e 72 são 1:1); quem
  manda é o **`scaleFactor`**. Não inferir escala pelo valor do raster.

Sempre sincronizar as alterações com a **extensão ativa** (runtime). O **espelho da rede** só é atualizado quando o usuário pedir explicitamente ("atualize o instalador" / "atualize a rede"). O instalador é a pasta `com.mazurky.tools` + `Instalar-MazurkyTools.bat` + `LEIA-ME.txt` — **nunca** gerar `.rar`.
