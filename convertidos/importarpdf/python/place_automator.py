"""
place_automator.py - Automacao externa do File > Place do Illustrator.

Modo "sob demanda": recebe o caminho de um arquivo de comando JSON,
processa UMA lista de paginas e encerra. Nao fica em loop.

Comunicacao:
  comando   <- %TEMP%\\MazurkyTools\\place\\commands\\cmd_<id>.json
  resultado -> %TEMP%\\MazurkyTools\\place\\results\\result_<id>.json

Uso:
  python place_automator.py <caminho-do-comando.json>
  python place_automator.py            (processa o comando mais antigo da pasta)

Requisitos: pywin32, pyautogui, pywinauto
"""

import os
import sys
import json
import time
import glob
import logging

TEMP_DIR = os.environ.get("TEMP", r"C:\Temp")
COMMANDS_FOLDER = os.path.join(TEMP_DIR, "MazurkyTools", "place", "commands")
RESULTS_FOLDER = os.path.join(TEMP_DIR, "MazurkyTools", "place", "results")

os.makedirs(COMMANDS_FOLDER, exist_ok=True)
os.makedirs(RESULTS_FOLDER, exist_ok=True)

logging.basicConfig(
    filename=os.path.join(RESULTS_FOLDER, "automation.log"),
    level=logging.INFO,
    format="%(asctime)s - %(levelname)s - %(message)s",
)

try:
    import pyautogui
    import win32con
    import win32gui
    from pywinauto import Application

    pyautogui.FAILSAFE = True
    DEPS_OK = True
    DEPS_ERR = ""
except Exception as e:  # noqa: BLE001
    DEPS_OK = False
    DEPS_ERR = str(e)

# Mantem referencias COM vivas ate o fim (evita access violation no __del__)
_KEEP = []


def write_result(result_id, success, message="", error=None, pages=None, **extra):
    payload = {
        "success": bool(success),
        "message": message,
        "error": error,
        "pages": pages or [],
        "timestamp": time.time(),
    }
    payload.update(extra)
    path = os.path.join(RESULTS_FOLDER, "result_%s.json" % result_id)
    tmp = path + ".tmp"
    try:
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False)
        os.replace(tmp, path)
        logging.info("Resultado gravado: %s", path)
        _cleanup_results()
    except Exception as e:  # noqa: BLE001
        logging.error("Falha ao gravar resultado: %s", e)


def _cleanup_results():
    try:
        files = [f for f in os.listdir(RESULTS_FOLDER) if f.startswith("result_")]
        files.sort(key=lambda x: os.path.getmtime(os.path.join(RESULTS_FOLDER, x)))
        for f in files[:-5]:
            try:
                os.remove(os.path.join(RESULTS_FOLDER, f))
            except Exception:  # noqa: BLE001
                pass
    except Exception:  # noqa: BLE001
        pass


# ============================================================
# Janelas / foco
# ============================================================

def find_illustrator():
    found = []

    def h(hwnd, _ctx):
        if win32gui.IsWindowVisible(hwnd):
            if win32gui.GetClassName(hwnd).lower() == "illustrator":
                found.append(hwnd)
        return True

    win32gui.EnumWindows(h, None)
    return found[0] if found else None


def focus_window(hwnd):
    import ctypes

    user32 = ctypes.windll.user32
    for _ in range(10):
        if win32gui.GetForegroundWindow() == hwnd:
            return True
        try:
            win32gui.SetForegroundWindow(hwnd)
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.25)
        if win32gui.GetForegroundWindow() == hwnd:
            return True
        try:
            fg = user32.GetForegroundWindow()
            ft = user32.GetWindowThreadProcessId(fg, None)
            tt = user32.GetWindowThreadProcessId(hwnd, None)
            if ft != tt:
                user32.AttachThreadInput(ft, tt, True)
                user32.SetForegroundWindow(hwnd)
                user32.AttachThreadInput(ft, tt, False)
        except Exception:  # noqa: BLE001
            pass
        time.sleep(0.25)
    return win32gui.GetForegroundWindow() == hwnd


def dialogs():
    found = []

    def h(hwnd, _ctx):
        if win32gui.IsWindowVisible(hwnd) and win32gui.GetClassName(hwnd) == "#32770":
            found.append((hwnd, win32gui.GetWindowText(hwnd)))
        return True

    win32gui.EnumWindows(h, None)
    return found


def by_title(title):
    return [h for h, t in dialogs() if t == title]


def close_stray():
    for _ in range(3):
        items = [(h, t) for h, t in dialogs() if t in ("Place", "Place PDF", "Open")]
        if not items:
            return
        for h2, _t in items:
            try:
                win32gui.SetForegroundWindow(h2)
                time.sleep(0.2)
                pyautogui.press("esc")
                time.sleep(0.5)
            except Exception:  # noqa: BLE001
                pass


def click_artboard(hwnd, click_xy=None):
    """Clique na area do documento. Usa o ponto calibrado, se houver."""
    if click_xy:
        try:
            x, y = int(click_xy[0]), int(click_xy[1])
            pyautogui.click(x, y)
            print("clique artboard (calibrado) em", x, y)
            time.sleep(1.2)
            return True
        except Exception:  # noqa: BLE001
            pass

    wr = win32gui.GetWindowRect(hwnd)
    left, top, right, bottom = wr

    # descobre onde comecam os paineis encostados na direita
    panels_x = []
    meio = left + (right - left) * 0.5

    def child(h, _ctx):
        try:
            if not win32gui.IsWindowVisible(h):
                return True
            cls = win32gui.GetClassName(h)
            if cls in ("OWL.Dock", "OWL.TabPane", "OWL.TabGroup"):
                r = win32gui.GetWindowRect(h)
                if r[2] - r[0] > 80 and r[3] - r[1] > 80 and r[0] > meio:
                    panels_x.append(r[0])
        except Exception:  # noqa: BLE001
            pass
        return True

    win32gui.EnumChildWindows(hwnd, child, None)
    if panels_x:
        right = min(right, min(panels_x))
    else:
        right = left + int((right - left) * 0.70)

    doc_left = left + 80
    doc_right = max(doc_left + 120, right - 20)
    cx = doc_left + int((doc_right - doc_left) * 0.45)
    cy = top + int((bottom - top) * 0.5)

    pyautogui.click(cx, cy)
    print("clique artboard em", cx, cy, "doc_left/right:", doc_left, doc_right)
    time.sleep(1.2)
    return True


# ============================================================
# Place de uma pagina
# ============================================================

def uia_elements(hwnd):
    """Lista (control_type, name, element) do hwnd via UIA."""
    from pywinauto.uia_defines import IUIA

    uia = IUIA()
    _KEEP.append(uia)
    root = uia.iuia.ElementFromHandle(hwnd)
    _KEEP.append(root)
    all_ = root.FindAll(5, uia.iuia.CreateTrueCondition())
    _KEEP.append(all_)
    out = []
    for i in range(all_.Length):
        e = all_.GetElement(i)
        _KEEP.append(e)
        try:
            out.append((e.CurrentControlType, e.CurrentName, e))
        except Exception:  # noqa: BLE001
            pass
    return out


def toggle_element(el):
    """Alterna um checkbox via UIA TogglePattern e devolve o estado."""
    import comtypes
    from comtypes.gen.UIAutomationClient import (
        UIA_TogglePatternId,
        IUIAutomationTogglePattern,
    )

    pat = el.GetCurrentPattern(UIA_TogglePatternId)
    _KEEP.append(pat)
    tp = comtypes.cast(pat, comtypes.POINTER(IUIAutomationTogglePattern))
    _KEEP.append(tp)
    before = tp.CurrentToggleState
    if before != 1:
        tp.Toggle()
        time.sleep(0.3)
    return tp.CurrentToggleState


def _toggle_state(el):
    """Estado atual de um checkbox (UIA TogglePattern)."""
    import comtypes
    from comtypes.gen.UIAutomationClient import (
        UIA_TogglePatternId,
        IUIAutomationTogglePattern,
    )

    pat = el.GetCurrentPattern(UIA_TogglePatternId)
    _KEEP.append(pat)
    tp = comtypes.cast(pat, comtypes.POINTER(IUIAutomationTogglePattern))
    _KEEP.append(tp)
    return tp.CurrentToggleState


def select_list_item(hwnd, nome, timeout=12.0):
    """Seleciona o arquivo (sem extensao) na lista do dialogo. True se achou."""
    import comtypes
    from comtypes.gen.UIAutomationClient import (
        UIA_SelectionItemPatternId,
        IUIAutomationSelectionItemPattern,
    )

    deadline = time.time() + timeout
    while time.time() < deadline:
        for ct, nm, e in uia_elements(hwnd):
            if ct == 50007 and nm == nome:
                try:
                    pat = e.GetCurrentPattern(UIA_SelectionItemPatternId)
                    _KEEP.append(pat)
                    sp = comtypes.cast(
                        pat, comtypes.POINTER(IUIAutomationSelectionItemPattern)
                    )
                    _KEEP.append(sp)
                    sp.Select()
                    time.sleep(0.8)
                    return True
                except Exception:  # noqa: BLE001
                    pass
        time.sleep(0.5)
    return False


def fill_page(pdf_hwnd, page):
    """Preenche a pagina e confirma via UIA."""
    import comtypes
    from pywinauto.uia_defines import IUIA
    from comtypes.gen.UIAutomationClient import (
        UIA_InvokePatternId,
        IUIAutomationInvokePattern,
    )

    uia = IUIA()
    _KEEP.append(uia)
    root = uia.iuia.ElementFromHandle(pdf_hwnd)
    _KEEP.append(root)
    all_ = root.FindAll(5, uia.iuia.CreateTrueCondition())
    _KEEP.append(all_)

    page_el = None
    ok_el = None
    for i in range(all_.Length):
        e = all_.GetElement(i)
        _KEEP.append(e)
        try:
            nm = e.CurrentName
        except Exception:  # noqa: BLE001
            continue
        if nm == "pageText":
            page_el = e
        elif nm == "OK":
            ok_el = e

    if page_el is not None:
        rr = page_el.CurrentBoundingRectangle
        cx = (rr.left + rr.right) // 2
        cy = (rr.top + rr.bottom) // 2
        pyautogui.click(cx, cy)
        time.sleep(0.3)
        pyautogui.hotkey("ctrl", "a")
        pyautogui.typewrite(str(page), interval=0.08)
        time.sleep(0.4)

    if ok_el is None:
        raise RuntimeError("Botao OK do Place PDF nao encontrado")
    pat = ok_el.GetCurrentPattern(UIA_InvokePatternId)
    _KEEP.append(pat)
    ip = comtypes.cast(pat, comtypes.POINTER(IUIAutomationInvokePattern))
    _KEEP.append(ip)
    ip.Invoke()
    time.sleep(2.0)


def place_page(app, hwnd, file_path, page, import_options, linked, click_xy=None):
    close_stray()

    place_hwnd = None
    for tent in range(8):
        focus_window(hwnd)
        try:
            app.window(class_name="illustrator").type_keys("^+p", set_foreground=False)
        except Exception:  # noqa: BLE001
            pyautogui.keyDown("ctrl")
            pyautogui.keyDown("shift")
            pyautogui.press("p")
            pyautogui.keyUp("shift")
            pyautogui.keyUp("ctrl")
        time.sleep(2.0)
        hs = by_title("Place")
        if hs:
            place_hwnd = hs[0]
            break
        logging.info("Place nao abriu (tentativa %d): %s", tent, dialogs())
    if not place_hwnd:
        raise RuntimeError("Janela File > Place nao apareceu")

    dlg = app.window(handle=place_hwnd)
    dlg.set_focus()
    edit = dlg.child_window(class_name="Edit", control_id=1148)
    edit.set_focus()
    edit.type_keys("^a")
    edit.type_keys("{DELETE}")

    # Navega ate a pasta do arquivo e seleciona o item na lista.
    # Selecionar o arquivo e o que habilita o checkbox Link.
    pasta = os.path.dirname(file_path)
    nome = os.path.splitext(os.path.basename(file_path))[0]
    selected = False
    if pasta and os.path.isdir(pasta):
        edit.type_keys(pasta + "\\", with_spaces=True, pause=0.01)
        time.sleep(0.4)
        edit.type_keys("{ENTER}")
        time.sleep(2.0)
        selected = select_list_item(place_hwnd, nome)
    print("selecionou:", selected)

    if not selected:
        # fallback: digita o caminho completo direto no campo Nome
        edit.set_focus()
        edit.type_keys("^a")
        edit.type_keys("{DELETE}")
        edit.type_keys(file_path, with_spaces=True, pause=0.01)
        time.sleep(0.6)
        print("fallback caminho completo")

    els = uia_elements(place_hwnd)

    # Link: so habilita com o arquivo selecionado na lista
    link_el = [e for ct, nm, e in els if nm == "Link"]
    print("link encontrado:", len(link_el), "enabled:", link_el[0].CurrentIsEnabled if link_el else "n/a")
    if link_el:
        try:
            if link_el[0].CurrentIsEnabled and linked:
                print("link marcado:", toggle_element(link_el[0]))
        except Exception as e:  # noqa: BLE001
            print("erro link:", e)

    # Show Import Options
    if import_options:
        show_el = [e for ct, nm, e in els if nm == "Show Import Options"]
        if show_el:
            try:
                if show_el[0].CurrentIsEnabled and not _toggle_state(show_el[0]):
                    toggle_element(show_el[0])
                print("show import:", _toggle_state(show_el[0]))
            except Exception as e:  # noqa: BLE001
                print("erro show:", e)

    pdf_hwnd = None
    for _ in range(6):
        hs = by_title("Place")
        if not hs:
            raise RuntimeError("Janela Place fechou antes de abrir o PDF")
        try:
            app.window(handle=hs[0]).child_window(
                class_name="Button", control_id=1
            ).click_input()
        except Exception:  # noqa: BLE001
            pass
        time.sleep(1.5)
        pdfs = by_title("Place PDF")
        if pdfs:
            pdf_hwnd = pdfs[0]
            break

    if pdf_hwnd:
        print("place pdf:", pdf_hwnd, "pagina:", page)
        fill_page(pdf_hwnd, page)
    else:
        print("place pdf NAO abriu")
        # Sem dialog de import options: fica preso ao cursor
        pass

    focus_window(hwnd)
    click_artboard(hwnd, click_xy)


# ============================================================
# Entrada
# ============================================================

def calibrate(result_id):
    """Aguarda o proximo clique do usuario e grava a coordenada (ponto zero)."""
    import win32api

    hwnd = find_illustrator()
    rect = win32gui.GetWindowRect(hwnd) if hwnd else None

    # Espera soltar o clique que o usuario deu no botao do painel
    time.sleep(0.8)
    for _ in range(200):
        if not (win32api.GetKeyState(win32con.VK_LBUTTON) & 0x8000):
            break
        time.sleep(0.05)

    deadline = time.time() + 45
    while time.time() < deadline:
        if win32api.GetKeyState(win32con.VK_LBUTTON) & 0x8000:
            x, y = win32api.GetCursorPos()
            dentro = True
            if rect:
                dentro = rect[0] <= x <= rect[2] and rect[1] <= y <= rect[3]
            if dentro:
                logging.info("Ponto calibrado: %s, %s", x, y)
                write_result(result_id, True, message="ponto calibrado", clickX=x, clickY=y)
                return
        time.sleep(0.01)
    write_result(result_id, False, error="Nenhum clique recebido (tempo esgotado)")


def process(command_file):
    result_id = os.path.splitext(os.path.basename(command_file))[0].replace("cmd_", "")

    try:
        with open(command_file, "r", encoding="utf-8") as f:
            cmd = json.load(f)
    except Exception as e:  # noqa: BLE001
        write_result(result_id, False, error="Falha ao ler comando: %s" % e)
        return

    file_path = (cmd.get("filePath") or "").strip()
    pages = cmd.get("pages") or []
    import_options = bool(cmd.get("importOptions", True))
    linked = bool(cmd.get("linked", True))
    action = (cmd.get("action") or "").strip()
    click_xy = None
    if cmd.get("clickX") is not None and cmd.get("clickY") is not None:
        click_xy = (cmd.get("clickX"), cmd.get("clickY"))

    if not DEPS_OK:
        write_result(result_id, False, error="Dependencias ausentes: %s" % DEPS_ERR)
        return

    if action == "calibrate":
        calibrate(result_id)
        return

    if not file_path or not os.path.exists(file_path):
        write_result(result_id, False, error="Arquivo nao encontrado: %s" % file_path)
        return
    if not pages:
        write_result(result_id, False, error="Nenhuma pagina informada")
        return

    hwnd = find_illustrator()
    if not hwnd:
        write_result(result_id, False, error="Illustrator nao encontrado")
        return

    try:
        app = Application(backend="win32").connect(handle=hwnd)
    except Exception:  # noqa: BLE001
        import win32process

        _, pid = win32process.GetWindowThreadProcessId(hwnd)
        app = Application(backend="win32").connect(process=pid)

    done = []
    for page in pages:
        try:
            place_page(app, hwnd, file_path, page, import_options, linked, click_xy)
            done.append(page)
            logging.info("Pagina %s importada", page)
        except Exception as e:  # noqa: BLE001
            logging.error("Falha na pagina %s: %s", page, e)
            try:
                pyautogui.press("esc")
            except Exception:  # noqa: BLE001
                pass
            write_result(
                result_id,
                False,
                error="Falha na pagina %s: %s" % (page, e),
                pages=done,
            )
            return

    write_result(
        result_id,
        True,
        message="%d pagina(s) importada(s)" % len(done),
        pages=done,
    )


def main():
    if len(sys.argv) > 1:
        command_file = sys.argv[1]
    else:
        files = sorted(glob.glob(os.path.join(COMMANDS_FOLDER, "cmd_*.json")))
        if not files:
            logging.info("Nenhum comando para processar - encerrando")
            return 0
        command_file = files[0]

    if not os.path.exists(command_file):
        logging.error("Comando inexistente: %s", command_file)
        return 1

    try:
        process(command_file)
    finally:
        try:
            os.remove(command_file)
        except Exception:  # noqa: BLE001
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
