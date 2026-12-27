"""The parts that only a browser can test (tests/parts/): the question, the file button, dragging, a control in an SVG by the keyboard, and
a built page's files at fixed addresses. The page has no MIDI, and the browser is given none.

    npm run build:parts
    uv run --no-project --with playwright python tests/parts.py
"""
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
bad = 0


def check(what, got, want):
    global bad
    bad += got != want
    print("  ok  " if got == want else "  FAIL", what, "" if got == want else f": {got!r}, not {want!r}")


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "dist/parts")))
threading.Thread(target=srv.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{srv.server_port}/index.html"

with sync_playwright() as pw:
    browser = pw.chromium.launch(channel="chrome", headless=True)
    p = browser.new_page(viewport={"width": 900, "height": 700})
    p.add_init_script("navigator.requestMIDIAccess = () => Promise.reject(new Error('no MIDI in tests'));")
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: m.type in ("error", "warning") and errors.append(m.text))
    p.goto(SITE)
    said = lambda: p.inner_text("#said")
    focus = lambda: p.evaluate("document.activeElement?.id")
    settle = lambda: p.wait_for_timeout(150)

    print("a question")
    p.click("#ask")
    check("the safe answer has the focus", focus(), "answer-no")
    p.screenshot(path=str(SHOTS / "parts-question.png"))
    p.click("#answer-extra")
    check("something else can be done first, and it stays", (said(), p.locator("#question").is_visible()), ("saved", True))
    p.keyboard.press("Escape")
    settle()
    check("Escape is no, and the focus goes back", (said(), p.locator("#question").count(), focus()), ("saved, 1 false", 0, "ask"))
    p.keyboard.press("Enter")
    p.keyboard.press("Enter")
    settle()
    check("Enter is no", said(), "saved, 1 false, 1 false")
    p.click("#ask")
    p.click("#answer-yes")
    settle()
    check("yes is yes", said(), "saved, 1 false, 1 false, 1 true")
    p.click("#ask")
    p.evaluate("document.querySelector('#question').close()")
    settle()
    check("closed by the browser is no", (said().endswith("1 true, 1 false"), p.locator("#question").count()), (True, 0))
    p.click("#ask-two")
    p.locator("#question-text", has_text="Question 2").wait_for()
    settle()
    check("a second question stands, though the first was closed for it", (said().endswith("1 false, 1 false"), p.locator("#question").is_visible(), focus()), (True, True, "answer-no"))
    p.click("#answer-yes")
    settle()
    check("and is answered for itself", said().endswith("1 false, 2 true"), True)

    print("a file")
    one = {"name": "a.txt", "mimeType": "text/plain", "buffer": b"x"}
    p.set_input_files("#file", one)
    p.set_input_files("#file", one)
    check("the same file twice", said().endswith("file a.txt, file a.txt"), True)
    check("off is off", p.locator("#file-off").is_disabled(), True)

    print("a control of the page's own")
    box = p.locator("#knob").bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x, y - 10)
    p.mouse.move(-50, -300)
    p.mouse.move(x + 400, y - 30)
    p.mouse.up()
    p.mouse.move(x, y + 50)
    check("dragged also outside the page, until it is let go", (p.inner_text("#value"), said().endswith("held, let go")), ("94", True))
    p.focus("#fixed")
    p.keyboard.press("Tab")
    check("the Tab key reaches a control in an SVG", focus(), "knob")
    p.keyboard.press("ArrowUp")
    p.keyboard.press("PageDown")
    check("arrow keys are steps", p.inner_text("#value"), "85")
    p.evaluate("location.hash = 'gone'")
    p.mouse.move(x, y)
    p.mouse.down()
    p.wait_for_timeout(250)
    p.mouse.move(x, y - 5)
    p.mouse.up()
    settle()
    check("let go of although the control went away meanwhile", (p.locator("#knob").count(), said().endswith("held, let go")), (0, True))

    print("every kind of control on a drawn panel")
    acted = lambda: p.inner_text("#acted").split(", ")[-4:]

    def middle(sel):
        b = p.locator(sel).bounding_box()
        return b["x"] + b["width"] / 2, b["y"] + b["height"] / 2

    for sel, keys, want in ((".wheel", ["ArrowUp", "PageDown"], ["wheel turn 1", "wheel turn -5"]), (".encoder", ["ArrowDown", "Enter"], ["encoder turn -1", "encoder down", "encoder up"]), (".switch", ["ArrowRight", "ArrowRight"], ["switch set 1", "switch set 2"]),
                            (".control.pad", ["Space"], ["pad down", "pad up"]), (".touch", ["ArrowUp"], ["touch slide 64 65", "touch lift"]), (".button.key", ["Enter"], ["letter press"])):
        p.locator(f".panel {sel}").focus()
        for k in keys:
            p.keyboard.press(k)
        check(f"{sel} by the keyboard", acted()[-len(want):], want)
    x, y = middle(".panel .encoder .ring")
    p.mouse.move(x, y)
    p.mouse.down()
    p.mouse.move(x + 25, y)
    p.mouse.up()
    check("an endless knob dragged is turned, and not pressed", acted()[-1], "encoder turn 2")
    p.mouse.click(x, y)
    check("and pressed by a click", acted()[-1], "encoder press")
    x, y = middle(".panel .wheel .ring")
    p.mouse.move(x, y - 50)
    p.mouse.down()
    for dx, dy in ((20, -46), (36, -36), (46, -20), (50, 0)):
        p.mouse.move(x + dx, y + dy)
    p.mouse.up()
    check("a wheel dragged round a quarter", sum(int(t.split()[-1]) for t in p.inner_text("#acted").split(", ") if t.startswith("wheel turn 1") or t == "wheel turn 2") in (3, 4), True)
    x, y = middle(".panel .button.ring .cap")
    p.mouse.dblclick(x, y)
    check("two quick clicks", acted()[-2:], ["ring press", "ring double"])
    p.mouse.down()
    p.wait_for_timeout(950)
    p.mouse.up()
    check("and one held", acted()[-1], "ring long")
    check("a pixel screen draws its picture", p.locator(".panel .pixels path").count() > 0, True)
    lamp = lambda name: p.locator(f".panel [role=img][aria-label^='{name}']")
    check("lights that belong to no control", (lamp("RUN").get_attribute("aria-label"), lamp("SYNC").get_attribute("aria-label"), p.locator(".panel .glow").count()), ("RUN, lit", "SYNC, dark", 1))
    p.locator("#acted").evaluate("e => e.previousElementSibling.scrollIntoView()")
    p.screenshot(path=str(SHOTS / "parts-kinds.png"))

    print("what is held is let go of")
    played = lambda: p.inner_text("#played").split(", ")
    away = lambda: (p.evaluate("(e => (e.dispatchEvent(new FocusEvent('blur')), dispatchEvent(new FocusEvent('blur'))))(document.activeElement)"), settle())
    p.locator("#note-36").focus()
    p.keyboard.down("Space")
    check("a note sounds while its key is down", played(), ["on 36"])
    p.keyboard.up("Space")
    check("and no longer", played()[-1], "off 36")

    def held(what, how, sel="#note-36", got=played, begun="on 36", want="off 36"):
        p.locator(sel).scroll_into_view_if_needed()
        x, y = middle(sel)
        p.mouse.move(x, y)
        p.mouse.down()
        settle()
        first = got()[-1]
        n = len(got())
        how()
        settle()
        check(what, (first, got()[n:]), (begun, [want]))
        p.mouse.up()
        settle()
        check("  once", got()[n:], [want])

    held("let go outside the button", lambda: (p.mouse.move(5, 5), p.mouse.up()))
    held("the window loses the focus", away)
    held("another tab", lambda: p.evaluate("document.querySelector('#tab').click()"))
    p.click("#tab")
    held("the button is shut", lambda: p.evaluate("document.querySelector('#off').click()"))
    p.click("#off")
    acts = lambda: p.evaluate("window.__acted.slice()")
    for sel, begun, want in ((".panel .key.plain", "key down false", "key up"), (".panel .control.pad", "pad down", "pad up"), (".panel .touch .cap", "touch slide 64 64", "touch lift")):
        held(f"another tab: {want.split()[0]}", lambda: p.evaluate("document.querySelector('#tab').click()"), sel, acts, begun, want)
        p.click("#tab")

    print("the build")
    check("a file at its address", p.request.get(SITE.replace("index.html", "files/one.txt")).text(), "a file with an address of its own\n")
    check("the content policy is in", "default-src 'none'" in p.request.get(SITE).text(), True)
    check("nothing said in the console", errors, [])
    browser.close()

print("all fine" if not bad else f"{bad} wrong")
sys.exit(bool(bad))
