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

    # ---- the installer's other roads, on the example's page (tests/parts/routes.tsx). Its MIDI is made in the page; the browser is given none, and no USB or HID
    NONE = """Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: () => Promise.reject(new Error('no MIDI in tests')) });
      for (const way of ['usb', 'hid']) Object.defineProperty(navigator, way, { configurable: true, value: undefined });"""

    def road(where, context=None, script="", clock=False):
        c = context or browser.new_context(viewport={"width": 1100, "height": 900})
        if not context:
            c.add_init_script(NONE + script)
        q = c.new_page()
        if clock:
            q.clock.install()
        q.set_default_timeout(8000)
        q.on("pageerror", lambda e: errors.append(str(e)))
        q.on("console", lambda m: m.type in ("error", "warning") and errors.append(m.text))
        q.goto(SITE.replace("index.html", f"routes.html?{where}#firmware"))
        q.wait_for_selector("#tab-firmware")
        return q

    def steps(q, to="find"):
        q.click("#next")
        q.check("#risk")
        q.click("#next")
        q.check("#own")
        q.click("#next")
        q.set_input_files("#maker", {"name": "x.bin", "mimeType": "application/octet-stream", "buffer": b"x"})
        q.click("#next")
        if to == "send":
            if q.locator("#fw-was-off").count():
                q.click("#fw-was-off")
            q.click("#fw-find")
            q.click("#next")

    def until(q, js):  # wait_for_function needs an eval that the page's policy forbids
        for _ in range(200):
            if q.evaluate(js):
                return
            q.wait_for_timeout(40)
        check(f"waited for {js}", False, True)

    at = lambda q: q.locator(".steps > li.on").get_attribute("data-step")
    see = lambda q, sel: q.locator(sel).count() > 0 and q.locator(sel).first.is_visible()
    shut = lambda q, sel: q.locator(sel).first.is_disabled()
    heard = lambda q: q.evaluate("window.__page.heard.slice()")
    firmware = lambda q, since: [m[6:8] for m in heard(q)[since:] if m.startswith("f07d55")]
    tab = lambda q, name: (q.click(f"#tab-{name}"), q.wait_for_timeout(100))

    print("a firmware over the page's own MIDI connection")
    q = road("road=sysex&ms=250")
    c = q.context
    steps(q)
    check("the step where the unit is looked for has the way to the ports, and can't go on without them", (see(q, "#fw-midi"), shut(q, "#fw-find")), (True, True))
    q.click("#fw-midi")
    q.wait_for_selector("#port-output")
    until(q, "!document.querySelector('#fw-find').disabled")
    q.wait_for_timeout(300)
    check("the page is connected and says nothing to a unit that may be in its update mode", (heard(q), "kept quiet" in q.inner_text("#status")), ([], True))
    tab(q, "play")
    check("Play says so, and leads back", (see(q, "#quiet"), see(q, "#trouble")), (True, False))
    q.click("#quiet-show")
    q.click("#fw-find")
    q.wait_for_selector("#fw-found")
    check("it doesn't claim to have heard the unit, and keeps the ports", ("can't hear" in q.inner_text("#fw-found"), shut(q, "#port-output")), (True, True))
    q.click("#next")
    q.click("#send")
    q.wait_for_timeout(200)
    check("no list of what else to try, which begins with the power, while it writes", see(q, "#troubles"), False)
    q.click("#disconnect")
    q.wait_for_timeout(100)
    check("Disconnect is refused, in words", ("Not now: a firmware is being written" in q.inner_text("#message"), "kept quiet" in q.inner_text("#status")), (True, True))
    tab(q, "play")
    check("Play says to leave the power on, and nothing of switching off", (see(q, "#power-on"), "witch it off" in q.inner_text("main")), (True, False))
    tab(q, "start")
    check("neither the unit nor the demo unit can be connected", (shut(q, "#demo"), see(q, "#mine") and not shut(q, "#mine")), (True, False))
    tab(q, "firmware")
    q.wait_for_selector("#send-state .good")
    check("it went out whole, with nothing in between", (firmware(q, 0), len(heard(q))), (["00", "01", "02", "03", "04", "05"], 6))
    q.click("#next")
    q.wait_for_timeout(400)
    check("and still nothing until its owner says that it runs; the page says that it doesn't know", (len(heard(q)), see(q, "#fw-unasked")), (6, True))
    q.screenshot(path=str(SHOTS / "routes-check.png"))
    q.click("#fw-connect")
    q.wait_for_selector("#fw-answer.good")
    q.wait_for_timeout(200)
    check("asked, it answers, and nothing is open any more", (see(q, "#fw-unasked"), q.evaluate("localStorage.getItem('sysex-unit:half-written')")), (False, None))

    print("a firmware sent whole, and the page closed before the unit was asked")
    q.evaluate("localStorage.setItem('sysex-unit:half-written', 'sent')")
    q.close()  # else that tab still has the unit
    q = road("road=sysex", c)
    check("the Firmware tab says so", see(q, "#unasked-here"), True)
    tab(q, "help")
    check("and the others, with a way to ask", see(q, "#unasked"), True)
    q.click("#unasked button")
    until(q, "!localStorage.getItem('sysex-unit:half-written')")
    check("an answer ends it", see(q, "#unasked"), False)

    print("stopped half-way, before anything was written")
    q.close()
    q = road("road=sysex&ms=250", c)
    q.click("#way-on")
    steps(q)
    q.click("#fw-midi")
    until(q, "!document.querySelector('#fw-find').disabled")
    q.click("#fw-find")
    q.click("#next")
    q.click("#send")
    until(q, "window.__page.installer.job.state.confirmed === 3")
    q.evaluate("window.__page.plug(false)")
    q.wait_for_selector("#fw-failed")
    check("nothing was changed, but the unit holds a part of the file and must be switched off", ("Nothing was changed" in q.inner_text("#fw-failed"), "switch it off first" in q.inner_text("#fw-part")), (True, True))
    q.evaluate("window.__page.plug(true)")
    q.click("#fw-again")
    q.wait_for_timeout(200)
    check("the step where it is looked for asks for that", see(q, "#must-go"), True)
    q.click("#fw-find")
    check("  and finds nothing before", (see(q, "#fw-found"), "Switch the unit off first" in q.inner_text("#fw-said")), (False, True))
    n = len(heard(q))
    q.click("#fw-demo")
    tab(q, "play")
    q.wait_for_timeout(300)
    check("practising doesn't have it spoken to, and Play has the button", (len(heard(q)) - n, see(q, "#quiet-off"), see(q, "#quiet-end")), (0, True, False))
    q.close()
    q = road("road=sysex", c)
    check("loaded again: the Firmware tab says it at once, and doesn't say that the firmware is gone", (see(q, "#part-here"), see(q, "#hurt-here")), (True, False))
    q.screenshot(path=str(SHOTS / "routes-part.png"))
    tab(q, "play")
    q.click("#play-mine")
    q.wait_for_selector("#quiet-off")
    q.wait_for_timeout(200)
    check("connected, not a word to it", heard(q), [])
    q.click("#quiet-off")
    until(q, "window.__page.model.linked")
    check("off since, by its owner's word: it is asked, and nothing is left of it", (len(heard(q)) > 0, q.evaluate("localStorage.getItem('sysex-unit:begun')")), (True, None))

    print("a firmware that the page doesn't know")
    q.close()
    q = road("road=last&ms=1&build=99", c)
    steps(q, "send")
    q.click("#send")
    q.wait_for_selector("#send-state .good")
    q.click("#next")
    q.click("#fw-connect")
    q.wait_for_selector("#fw-answer")
    check("the last step says so", ("a firmware this page does not know" in q.inner_text("#fw-answer"), "good" in q.get_attribute("#fw-answer", "class")), (True, False))

    print("an install that broke off, and a page loaded after it")
    q.evaluate("localStorage.setItem('sysex-unit:half-written', 'written')")
    q.close()  # else that tab still has the unit
    q = road("road=sysex", c)
    tab(q, "play")
    q.click("#play-mine")
    q.wait_for_timeout(500)
    check("connected, but not a word to a unit with half a firmware in it", (heard(q), see(q, "#quiet"), see(q, "#hurt")), ([], True, True))
    q.click("#mend")
    check("nobody knows which way it went: the first step asks", (see(q, "#fw-asks"), q.locator("#way-on").is_checked() or q.locator("#way-off").is_checked(), shut(q, "#next")), (True, False, True))
    q.check("#way-off")
    steps(q)
    q.click("#fw-find")
    check("switched off first, or its owner says so", (see(q, "#must-go"), "Switch the unit off first" in q.inner_text("#fw-said")), (True, True))
    q.click("#fw-was-off")
    q.click("#fw-find")
    q.click("#next")
    q.click("#send")
    q.wait_for_selector("#send-state .good")
    check("then it is finished", (firmware(q, 0), see(q, "#hurt-here")), (["00", "01", "02", "03", "04", "05"], False))
    q.context.close()

    print("the last part, with the page loaded again in it")
    q = road("road=last&ms=700")
    steps(q, "send")
    q.click("#send")
    tab(q, "help")
    check("Help has nothing of switching off meanwhile", (see(q, "#power-on"), "witch it off" in q.inner_text(".help"), see(q, "#help-nothing")), (True, False, True))
    helps = road("road=last", q.context)
    helps.wait_for_selector("#other-tab")
    tab(helps, "help")
    check("  nor in another tab", (see(helps, "#power-on"), "witch it off" in helps.inner_text(".help")), (True, False))
    helps.close()
    tab(q, "firmware")
    until(q, "localStorage.getItem('last-part-unit:half-written') === 'last'")
    check("while it runs nothing connects", [shut(q, x) for x in ("#hdr-demo", "#hdr-mine")], [True, True])
    q.on("dialog", lambda d: d.accept())
    q.reload()
    q.wait_for_selector("#keep-on")
    check("the page opens at the step that says to leave the power on, with its buttons", (at(q), shut(q, "#hdr-mine"), see(q, "#troubles")), ("send", True, False))
    q.screenshot(path=str(SHOTS / "routes-held.png"))
    other = road("road=last&ms=200", q.context)
    check("another tab the same", at(other), "send")
    tab(other, "help")
    check("  and its Help keeps to it", (see(other, "#power-on"), "witch it off" in other.inner_text(".help")), (True, False))
    tab(other, "firmware")
    other.click("#held-starts")
    until(q, "!document.querySelector('#keep-on')")
    check("its owner says in one tab that it starts: both are free", ([at(x) for x in (q, other)], shut(q, "#hdr-mine")), (["choose", "choose"], False))
    q.evaluate("localStorage.setItem('last-part-unit:half-written', 'last')")
    q.reload()
    q.click("#held-end")
    q.click("#next")
    check("or that it finished: on to the last step", at(q), "check")
    q.evaluate("localStorage.setItem('last-part-unit:half-written', 'last'); localStorage.setItem('last-part-unit:way', 'off')")
    q.reload()
    q.click("#held-else")
    check("or that it didn't: what to do, and the button leads to a step that isn't shut", "Start the steps again" in q.inner_text("#fw-again"), True)
    failed = q.inner_text("#fw-failed")
    check("  it doesn't say how far it got, nor that the old firmware is gone, which it can't know", ("can't say how far" in failed, "blocks" in failed, "is gone" in failed, see(q, "progress")), (True, False, False, False))
    q.click("#fw-again")
    check("  the first one, the same way", (at(q), q.locator("#way-off").is_checked()), ("choose", True))

    print("another tab writes, and this one practises")
    q.evaluate("localStorage.clear()")
    q.reload()
    other.reload()
    other.click("#fw-demo")
    steps(q, "send")
    q.click("#send")
    other.wait_for_selector("#wait")
    check("it is said there too, and no step that has the unit switched off", (see(other, "#other-tab"), other.locator(".steps").count(), shut(other, "#hdr-mine"), "power on" in other.inner_text("#wait")), (True, 0, True, True))
    q.wait_for_selector("#send-state .good")
    other.wait_for_selector(".steps")
    check("and the steps come back", see(other, "#other-tab"), False)
    q.evaluate("localStorage.setItem('last-part-unit:half-written', 'last')")
    other.wait_for_selector("#warned")
    check("a tab that practises also hears of a unit left in the last part", other.locator(".steps").count(), 0)
    other.click("#fw-warned")
    other.wait_for_selector("#keep-on")
    check("  and shows what to do", at(other), "send")
    q.context.close()

    print("nothing moves for two minutes")
    q = road("road=last&ms=999000", script="delete window.Worker;", clock=True)  # the page's own timers, which the clock below moves
    steps(q, "send")
    q.click("#send")
    q.wait_for_timeout(100)
    check("not said at once", see(q, "#stuck"), False)
    q.clock.fast_forward(125_000)
    check("said, with what to do, and never to switch it off", (see(q, "#stuck"), "Leave the unit's power on" in (q.inner_text("#stuck") if see(q, "#stuck") else "")), (True, True))
    q.context.close()
    check("nothing said in the console", errors, [])
    browser.close()

print("all fine" if not bad else f"{bad} wrong")
sys.exit(bool(bad))
