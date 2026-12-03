const statusText = document.getElementById("statusText");
const btnPlaceNativo = document.getElementById("btnPlaceNativo");
const btnCalibrar = document.getElementById("btnCalibrar");
const btnFechar = document.getElementById("btnFechar");
const dropZone = document.getElementById("dropZone");
const pdfFileInput = document.getElementById("pdfFileInput");
const dropText = document.getElementById("dropText");
const previewGrid = document.getElementById("previewGrid");
const infoPages = document.getElementById("infoPages");
const pagesManual = document.getElementById("pagesManual");
const cropMethod = document.getElementById("cropMethod");
const cbLinked = document.getElementById("cbLinked");
const cbCenter = document.getElementById("cbCenter");

let csInterface = null;
let pdfJsLoaded = false;
let currentPdf = null;
let currentPageCount = 0;
let pageSelection = []; // array of page numbers (1-based) selected
let currentFilePath = null; // real filesystem path (from CEP dialog or file.path)

function setStatus(message, type) {
  statusText.className = "status-text" + (type ? " " + type : "");
  statusText.textContent = message;
}

function sendToHost(funcName, args) {
  return new Promise((resolve, reject) => {
    if (!csInterface) {
      reject(new Error("CSInterface não inicializado."));
      return;
    }
    const argStr = (args || []).map((a) => JSON.stringify(a)).join(", ");
    const script = funcName + "(" + argStr + ")";
    csInterface.evalScript(script, (result) => {
      if (result === "EvalScript error.") {
        reject(new Error("Erro no ExtendScript."));
      } else {
        resolve(result);
      }
    });
  });
}

// ---- pdf.js loading (reuses caixa-maleta's copy) ----
const PDF_BASE = "convertidos/caixa-maleta/js/pdfjs/";

function carregarPdfJs(callback) {
  if (pdfJsLoaded && window.pdfjsLib) {
    callback();
    return;
  }
  const script1 = document.createElement("script");
  script1.src = PDF_BASE + "pdf.min.js";
  script1.onload = function () {
    pdfjsLib.GlobalWorkerOptions.workerSrc = PDF_BASE + "pdf.worker.min.js";
    pdfJsLoaded = true;
    callback();
  };
  script1.onerror = function () {
    setStatus("Erro ao carregar pdf.js", "err");
  };
  document.head.appendChild(script1);
}

// ---- Page range parsing ----
function parsePageRanges(str, total) {
  const result = [];
  const seen = {};
  const parts = String(str || "").split(/[,;]/);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i].trim();
    if (!part) continue;
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = parseInt(rangeMatch[1], 10);
      const b = parseInt(rangeMatch[2], 10);
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let p = lo; p <= hi; p++) {
        if (p >= 1 && p <= total && !seen[p]) {
          seen[p] = true;
          result.push(p);
        }
      }
    } else {
      const n = parseInt(part, 10);
      if (!isNaN(n) && n >= 1 && n <= total && !seen[n]) {
        seen[n] = true;
        result.push(n);
      }
    }
  }
  result.sort(function (a, b) { return a - b; });
  return result;
}

function selectedFromGrid() {
  const checks = previewGrid.querySelectorAll(".page-check");
  const result = [];
  for (let i = 0; i < checks.length; i++) {
    if (checks[i].checked) {
      const n = parseInt(checks[i].dataset.page, 10);
      if (!isNaN(n)) result.push(n);
    }
  }
  result.sort(function (a, b) { return a - b; });
  return result;
}

function syncManualFromGrid() {
  const sel = selectedFromGrid();
  if (sel.length === 0) {
    pagesManual.value = "";
    return;
  }
  // compress into ranges
  const ranges = [];
  let start = sel[0], prev = sel[0];
  for (let i = 1; i <= sel.length; i++) {
    if (i < sel.length && sel[i] === prev + 1) {
      prev = sel[i];
    } else {
      if (start === prev) ranges.push(String(start));
      else ranges.push(start + "-" + prev);
      if (i < sel.length) { start = sel[i]; prev = sel[i]; }
    }
  }
  pagesManual.value = ranges.join(", ");
}

function applySelectionToGrid(sel) {
  const checks = previewGrid.querySelectorAll(".page-check");
  const set = {};
  for (let i = 0; i < sel.length; i++) set[sel[i]] = true;
  for (let i = 0; i < checks.length; i++) {
    const n = parseInt(checks[i].dataset.page, 10);
    checks[i].checked = !!set[n];
  }
}

function getSelectedPages() {
  // manual input takes priority if non-empty
  const manual = pagesManual.value.trim();
  if (manual.length > 0) {
    return parsePageRanges(manual, currentPageCount);
  }
  return selectedFromGrid();
}

// ---- Convert real path to file:// URL ----
function pathToFileUrl(p) {
  var s = String(p).replace(/\\/g, "/");
  if (/^\/\//.test(s)) {
    // UNC: //server/share/... -> file:////server/share/...
    return "file:" + s;
  }
  return "file:///" + s.replace(/^\/+/, "");
}

// ---- File loading (by real path) ----
function onFilePath(path) {
  if (!path) return;
  var name = path.replace(/\\/g, "/").split("/").pop();
  var nameLow = name.toLowerCase();
  if (!nameLow.endsWith(".pdf") && !nameLow.endsWith(".ai")) {
    setStatus("Selecione um arquivo PDF ou AI.", "err");
    return;
  }
  currentFilePath = path;
  dropText.textContent = name;
  dropZone.classList.add("has-file");

  if (nameLow.endsWith(".ai")) {
    currentPdf = null;
    currentPageCount = 9999;
    infoPages.textContent = "Arquivo AI — digite as páginas (ex.: 1, 3, 5).";
    previewGrid.innerHTML = "";
    var item = document.createElement("div");
    item.className = "preview-item";
    var label = document.createElement("div");
    label.className = "page-num";
    label.textContent = "Pág. 1";
    var check = document.createElement("input");
    check.type = "checkbox";
    check.className = "page-check";
    check.dataset.page = "1";
    check.checked = true;
    check.addEventListener("change", syncManualFromGrid);
    item.appendChild(check);
    item.appendChild(label);
    previewGrid.appendChild(item);
    pagesManual.value = "1";
    setStatus("Arquivo AI carregado.", "ok");
    return;
  }

  setStatus("Carregando PDF...");
  carregarPdfJs(function () {
    const xhr = new XMLHttpRequest();
    xhr.open("GET", pathToFileUrl(path), true);
    xhr.responseType = "arraybuffer";
    xhr.onload = function () {
      if (xhr.status !== 0 && xhr.status !== 200) {
        currentPageCount = 9999;
        setStatus("Sem prévia (HTTP " + xhr.status + "). Digite as páginas manualmente.", "err");
        return;
      }
      try {
        var typedArray = new Uint8Array(xhr.response);
        pdfjsLib.getDocument(typedArray).promise.then(function (pdf) {
          currentPdf = pdf;
          currentPageCount = pdf.numPages;
          infoPages.textContent = pdf.numPages + " página(s) encontrada(s).";
          renderThumbnails(pdf);
          const all = [];
          for (let i = 1; i <= pdf.numPages; i++) all.push(i);
          pageSelection = all;
          const checks = previewGrid.querySelectorAll(".page-check");
          for (let i = 0; i < checks.length; i++) checks[i].checked = true;
          syncManualFromGrid();
          setStatus("PDF carregado: " + pdf.numPages + " página(s).", "ok");
        }).catch(function (err) {
          currentPageCount = 9999;
          setStatus("Sem prévia (" + err.message + "). Digite as páginas manualmente.", "err");
        });
      } catch (err) {
        setStatus("Erro ao processar PDF: " + err.message, "err");
      }
    };
    xhr.onerror = function () {
      currentPageCount = 9999;
      setStatus("Sem prévia (arquivo em rede). Digite as páginas manualmente, ex.: 1, 3, 5", "err");
    };
    xhr.send();
  });
}

function renderThumbnails(pdf) {
  previewGrid.innerHTML = "";
  const promises = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    (function (pageNum) {
      const item = document.createElement("div");
      item.className = "preview-item";
      const canvas = document.createElement("canvas");
      canvas.width = 100;
      canvas.height = 140;
      const check = document.createElement("input");
      check.type = "checkbox";
      check.className = "page-check";
      check.dataset.page = String(pageNum);
      check.checked = true;
      check.addEventListener("change", syncManualFromGrid);
      const numLabel = document.createElement("div");
      numLabel.className = "page-num";
      numLabel.textContent = "Pág. " + pageNum;
      item.appendChild(check);
      item.appendChild(canvas);
      item.appendChild(numLabel);
      previewGrid.appendChild(item);

      promises.push(
        pdf.getPage(pageNum).then(function (page) {
          const viewport = page.getViewport({ scale: 0.3 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          const ctx = canvas.getContext("2d");
          return page.render({ canvasContext: ctx, viewport: viewport }).promise;
        })
      );
    })(i);
  }
  Promise.all(promises).catch(function () {});
}

// ---- Selection buttons ----
document.getElementById("btnSelTodas").addEventListener("click", function () {
  const checks = previewGrid.querySelectorAll(".page-check");
  for (let i = 0; i < checks.length; i++) checks[i].checked = true;
  syncManualFromGrid();
});

document.getElementById("btnSelNenhuma").addEventListener("click", function () {
  const checks = previewGrid.querySelectorAll(".page-check");
  for (let i = 0; i < checks.length; i++) checks[i].checked = false;
  syncManualFromGrid();
});

// manual input change → update grid
pagesManual.addEventListener("change", function () {
  if (currentPageCount === 0) return;
  const sel = parsePageRanges(pagesManual.value, currentPageCount);
  applySelectionToGrid(sel);
});

// ---- File handling ----
function escolherPorDialog() {
  if (!window.cep || !window.cep.fs) {
    pdfFileInput.click();
    return;
  }
  var res = window.cep.fs.showOpenDialog(false, false, "Selecione um PDF ou AI", "", ["pdf", "ai"]);
  if (res.err === 0 && res.data && res.data.length > 0) {
    onFilePath(res.data[0]);
  } else if (res.err !== 0) {
    setStatus("Erro ao abrir diálogo: " + res.err, "err");
  }
}

dropZone.addEventListener("click", escolherPorDialog);

pdfFileInput.addEventListener("change", function () {
  if (pdfFileInput.files && pdfFileInput.files.length > 0) {
    onPdfFile(pdfFileInput.files[0]);
  }
});

// fallback: file input (when CEP dialog unavailable) — preview only, no path
function onPdfFile(file) {
  var name = file.name || "";
  var nameLow = name.toLowerCase();
  if (!nameLow.endsWith(".pdf") && !nameLow.endsWith(".ai")) {
    setStatus("Selecione um arquivo PDF ou AI.", "err");
    return;
  }
  if (file.path) {
    onFilePath(file.path);
    return;
  }
  setStatus("Arquivo selecionado, mas sem caminho real. Use o botão de seleção (diálogo nativo).", "err");
}

dropZone.addEventListener("dragover", function (e) {
  e.preventDefault();
  e.stopPropagation();
  dropZone.classList.add("dragover");
});

dropZone.addEventListener("dragleave", function (e) {
  e.preventDefault();
  e.stopPropagation();
  dropZone.classList.remove("dragover");
});

dropZone.addEventListener("drop", function (e) {
  e.preventDefault();
  e.stopPropagation();
  dropZone.classList.remove("dragover");
  const files = e.dataTransfer.files;
  if (files && files.length > 0) {
    onPdfFile(files[0]);
  }
});

// ============================================================
// Place via automação Python externa (sobb demanda)
// ============================================================
// O comando nativo app.executeMenuCommand("Place") é bloqueado no Illustrator
// 30.x. O painel então:
//   1. escreve um comando JSON em %TEMP%\MazurkyTools\place\commands
//   2. escreve um launcher .vbs que roda o Python OCULTO
//   3. executa o .vbs (ExtendScript só lança o processo; não faz o Place)
//   4. faz polling do resultado gravado pelo Python em ...\results
// O Python processa as páginas, encerra e libera os recursos.

function obterTemp(callback) {
  csInterface.evalScript("Folder.temp.fsName", function (tmp) {
    var t = String(tmp === undefined || tmp === null ? "" : tmp).replace(/\\/g, "/");
    callback(t);
  });
}

function obterRaizExtensao() {
  try {
    return String(new CSInterface().getSystemPath(SystemPath.EXTENSION) || "").replace(/\\/g, "/");
  } catch (e) {
    return "";
  }
}

function montarVbs(pythonScript, comandoPath) {
  function tentativa(exe) {
    return '  If Not ok Then Err.Clear : sh.Run "' + exe + ' ""' + pythonScript + '"" ""' + comandoPath + '""", 0, False : If Err.Number = 0 Then ok = True\r\n';
  }
  var vbs = "";
  vbs += 'On Error Resume Next\r\n';
  vbs += 'Dim sh, ok\r\n';
  vbs += 'ok = False\r\n';
  vbs += 'Set sh = CreateObject("WScript.Shell")\r\n';
  vbs += tentativa("pythonw.exe");
  vbs += tentativa("pyw.exe");
  vbs += tentativa("python.exe");
  vbs += tentativa("%LOCALAPPDATA%\\Programs\\Python\\Python313\\pythonw.exe");
  vbs += tentativa("%LOCALAPPDATA%\\Programs\\Python\\Python312\\pythonw.exe");
  vbs += tentativa("%LOCALAPPDATA%\\Programs\\Python\\Python311\\pythonw.exe");
  vbs += tentativa("%LOCALAPPDATA%\\Programs\\Python\\Python310\\pythonw.exe");
  vbs += 'If Not ok Then\r\n';
  vbs += '  CreateObject("Scripting.FileSystemObject").CreateTextFile("' + comandoPath.replace(/[^/]+$/, "") + 'result_LAUNCH_FAILED.json", True).Write "{""success"":false,""error"":""Python nao encontrado no PATH""}"\r\n';
  vbs += 'End If\r\n';
  return vbs;
}

var CHAVE_CLIQUE = "mazurky_importarpdf_click";

function lerClique() {
  try {
    var s = localStorage.getItem(CHAVE_CLIQUE);
    if (s) {
      var p = JSON.parse(s);
      if (p && p.x && p.y) return p;
    }
  } catch (e) {}
  return null;
}

function executarPython(comando, limiteMs, aoResultado) {
  var fs = window.cep && window.cep.fs;
  if (!fs) {
    setStatus("API de arquivos do CEP indisponível.", "err");
    return;
  }
  var raiz = obterRaizExtensao();
  if (!raiz) {
    setStatus("Não foi possível localizar a extensão.", "err");
    return;
  }
  var pythonScript = raiz + "/convertidos/importarpdf/python/place_automator.py";

  obterTemp(function (temp) {
    if (!temp) {
      setStatus("Não foi possível obter a pasta temporária.", "err");
      return;
    }
    var base = temp + "/MazurkyTools/place";
    fs.makedir(base);
    fs.makedir(base + "/commands");
    fs.makedir(base + "/results");

    var id = "p" + Date.now();
    comando.id = id;
    var cmdPath = base + "/commands/cmd_" + id + ".json";
    var resPath = base + "/results/result_" + id + ".json";
    var vbsPath = base + "/launch_" + id + ".vbs";

    var w1 = fs.writeFile(cmdPath, JSON.stringify(comando), "UTF-8");
    if (w1.err !== 0) {
      setStatus("Erro ao gravar comando: " + w1.err, "err");
      return;
    }
    var w2 = fs.writeFile(vbsPath, montarVbs(pythonScript, cmdPath), "UTF-8");
    if (w2.err !== 0) {
      setStatus("Erro ao gravar launcher: " + w2.err, "err");
      return;
    }

    csInterface.evalScript('new File("' + vbsPath + '").execute(); "ok"', function () {
      var inicio = Date.now();

      function checar() {
        var rr = fs.readFile(resPath, "UTF-8");
        if (rr.err === 0 && rr.data) {
          var dados;
          try {
            dados = JSON.parse(rr.data);
          } catch (e) {
            dados = { success: false, error: "Resultado inválido do Python" };
          }
          try { fs.deleteFile(resPath); } catch (e2) {}
          try { fs.deleteFile(vbsPath); } catch (e3) {}
          try { fs.deleteFile(cmdPath); } catch (e4) {}
          aoResultado(dados);
          return;
        }
        if (Date.now() - inicio > limiteMs) {
          try { fs.deleteFile(vbsPath); } catch (e5) {}
          aoResultado({ success: false, error: "Tempo esgotado aguardando o Python." });
          return;
        }
        setTimeout(checar, 400);
      }
      setTimeout(checar, 300);
    });
  });
}

function placeViaPython() {
  if (!csInterface) {
    setStatus("CSInterface não inicializado.", "err");
    return;
  }
  if (!currentFilePath) {
    setStatus("Carregue um arquivo PDF ou AI primeiro.", "err");
    return;
  }
  var sel = getSelectedPages();
  if (sel.length === 0) {
    setStatus("Selecione ao menos uma página.", "err");
    return;
  }

  var ponto = lerClique();
  btnPlaceNativo.disabled = true;
  setStatus("Preparando automação (" + sel.length + " página(s))...");

  var comando = {
    filePath: currentFilePath,
    pages: sel,
    cropMethod: cropMethod.value,
    linked: cbLinked.checked,
    center: cbCenter.checked,
    importOptions: true
  };
  if (ponto) {
    comando.clickX = ponto.x;
    comando.clickY = ponto.y;
  }

  executarPython(comando, 180000, function (dados) {
    if (dados.success) {
      setStatus(dados.message || "Place concluído.", "ok");
    } else {
      setStatus("Erro: " + (dados.error || "falha na automação"), "err");
    }
    btnPlaceNativo.disabled = false;
  });
}

function calibrarClique() {
  if (!csInterface) {
    setStatus("CSInterface não inicializado.", "err");
    return;
  }
  btnCalibrar.disabled = true;
  setStatus("Clique dentro do artboard para calibrar o ponto...");
  executarPython({ action: "calibrate" }, 60000, function (dados) {
    btnCalibrar.disabled = false;
    if (dados && dados.success && dados.clickX) {
      try {
        localStorage.setItem(CHAVE_CLIQUE, JSON.stringify({ x: dados.clickX, y: dados.clickY }));
      } catch (e) {}
      setStatus("Ponto calibrado: " + dados.clickX + ", " + dados.clickY, "ok");
    } else {
      setStatus(
        "Calibração cancelada: " + (dados && dados.error ? dados.error : "sem clique"),
        "err"
      );
    }
  });
}

btnPlaceNativo.addEventListener("click", placeViaPython);
btnCalibrar.addEventListener("click", calibrarClique);
btnFechar.addEventListener("click", function () { window.close(); });

function init() {
  csInterface = new CSInterface();
  setStatus("Pronto.");
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}