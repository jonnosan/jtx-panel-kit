"""The list of what every panel's page must have, walked in Chrome. checklist.mjs starts it and says how; it is not run by itself.

A row is `ok` when everything asked for it held at every size, `FAIL` when something didn't or when the walk never came to it, and `excused` when the
panel's checklist.json gives a reason. It knows the ids that the kit's views use (app/Shell, Start, Steps, Sending, Strip, Trouble, LogView); a page
with a view of its own keeps them.
"""
import functools
import http.server
import json
import pathlib
import re
import sys
import threading
import time
import urllib.parse

from playwright.sync_api import Error, sync_playwright

GIVEN = json.load(sys.stdin)
DIR, CONFIG, VERSION = pathlib.Path(GIVEN["dir"]), GIVEN["config"], GIVEN["version"]
SHOTS = pathlib.Path(GIVEN["shots"]) if GIVEN["shots"] else None
SIZES = {"wide": (1280, 800), "phone": (390, 780), "low": (1180, 600)}
STEPS = {"practise": "#fw-demo", "pull": "#fw-accident", "back": "#way-off", "steps": {}, "shut": [], "open": {}, **CONFIG.get("firmware", {})}
# the steps that have something to be done in them: Next is shut there until it is. More of the page's own: "shut"; exceptions, each with why: "open"
MUST = {"risk", "own", "file", "find", "send", *STEPS["shut"]} - set(STEPS["open"])
KITS = {"start", "play", "firmware", "log", "help"}  # every other tab is the page's own
MARK = "no. 77"  # so that the port's name can be told from the device's
PORT = f"{CONFIG.get('port', 'Pretend unit')} {MARK}"

ROWS = {
    "C1": "three ways in: my unit, the demo unit, a unit with its original firmware",
    "C2": "a browser without Web MIDI: said, and the demo unit first",
    "C3": "the demo unit starts and answers",
    "C4": "the panel on Play, and on every other tab the panel or a strip that can't be pressed",
    "C5": "which unit and which firmware: in sight on every tab",
    "C6": "the MIDI log: every message in words, the regular reading counted",
    "C7": "Copy: the page's version, the firmware and the browser at the top",
    "C8": "Report a bug: on every tab, in the log and in Help, with what we ask for filled in and no port names",
    "C9": "the source of the firmware and of the page: on every tab, and there",
    "C10": "Help has all its sections, credits and privacy among them",
    "C11": "Help says what was tried on a real unit",
    "C12": "all of it by the keyboard alone, with the focus to be seen",
    "C13": "a skip link past the panel",
    "C14": "nothing wrong in the console",
    "C15": "nothing sticks out sideways: every tab, every firmware step, every size",
    "C16": "nothing from elsewhere, and a strict content policy",
    "C17": "the firmware steps on the pretend unit, there and back, each shut until the one before is done",
    "C18": "a cable pulled half-way through an install: said, with what to do, and done again",
    "C19": "while it installs: said on the other tabs, and nothing leads away from it",
    "C20": "a unit that doesn't answer: only a question goes out, the causes, the way to the firmware",
    "C21": "the ports are remembered; an unplugged unit is said, and found again",
    "C22": "a second tab: says so, sends nothing, takes over",
    "C23": "what is held ends: let go by the hand, the window or the tab changed, Disconnect, the page left",
    "C24": "a low window: the panel fits in it",
    "C25": "nothing of the template's invented device is left",
    "C26": "the device's page on the Jamtronix wiki: on every tab and in Help",
}
excused = CONFIG.get("excused", {})
only = GIVEN["only"]
found = {r: [] for r in ROWS}  # row: [(ok, what)]


def check(row, ok, what):
    found[row].append((bool(ok), what))
    if not ok and row not in excused:
        print(f"  FAIL {row}  {what}", flush=True)
    return ok


# ---- the browser's MIDI, USB and HID, replaced. MODE: "unit" (the page's own demo unit is behind the port) or "silent"
FAKE = """(() => {
  const M = window.__midi = { sent: [] }, ears = new Set(), changed = new Set(), MODE = %s, NAME = %s;
  let unit = null, there = true;
  const wake = () => { if (unit || MODE !== 'unit') return; unit = window.__demoUnit(); unit.listen((m) => { const data = Uint8Array.from(m); ears.forEach((f) => f({ data })); }); unit.start?.(); };
  const hex = (m) => [...m].map((b) => b.toString(16).padStart(2, '0')).join('');
  const port = (id, name, type, more) => ({ id, name, type, state: 'connected', connection: 'closed', open: async () => {}, close: async () => {}, addEventListener() {}, removeEventListener() {}, ...more });
  const inp = port('i1', NAME, 'input', { addEventListener: (_, f) => ears.add(f), removeEventListener: (_, f) => ears.delete(f) });
  const out = port('o1', NAME, 'output', { send: (m) => { M.sent.push(hex(m)); wake(); unit?.send(Uint8Array.from(m)); } });
  const others = [port('i2', 'Something else', 'input'), port('o2', 'Something else', 'output', { send: (m) => M.sent.push('other:' + hex(m)) })];
  const map = (own, other) => ({ forEach: (f) => (there ? [own, other] : [other]).forEach((p) => f(p)), get: (id) => (there ? [own, other] : [other]).find((p) => p.id === id), values: () => (there ? [own, other] : [other]).values(), get size() { return there ? 2 : 1; } });
  const access = { sysexEnabled: true, inputs: map(inp, others[0]), outputs: map(out, others[1]), addEventListener: (_, f) => changed.add(f), removeEventListener: (_, f) => changed.delete(f) };
  M.plug = (on) => { there = on; inp.state = out.state = on ? 'connected' : 'disconnected'; changed.forEach((f) => f({})); };
  Object.defineProperty(navigator, 'requestMIDIAccess', { configurable: true, value: async () => access });
  for (const way of ['usb', 'hid']) if (navigator[way]) Object.defineProperty(navigator, way, { configurable: true, value: { getDevices: async () => [], requestDevice: async () => { throw new DOMException('none', 'NotFoundError'); }, addEventListener() {}, removeEventListener() {} } });
  delete window.showSaveFilePicker;
})()"""
NO_MIDI = "delete Navigator.prototype.requestMIDIAccess; for (const way of ['usb', 'hid']) Object.defineProperty(navigator, way, { configurable: true, value: undefined });"


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


class Walk:
    """One browser context of one size, and what is done in it."""

    def __init__(self, browser, url, size, mode="silent", script=None):
        w, h = SIZES[size]
        self.url, self.size, self.mode = url, size, mode
        self.context = browser.new_context(viewport={"width": w, "height": h}, accept_downloads=True)
        self.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=url.rstrip("/"))
        self.context.add_init_script(GIVEN["unit"])
        self.context.add_init_script(script or FAKE % (json.dumps(mode), json.dumps(PORT)))
        self.context.set_default_timeout(8000)

    def open(self, at=""):
        p = self.context.new_page()
        p.on("pageerror", lambda e: check("C14", False, f"{self.size}: {e}"))
        p.on("console", lambda m: m.type == "error" and check("C14", False, f"{self.size}: {m.text}"))
        p.on("request", lambda r: r.url.startswith((self.url, "blob:", "data:")) or check("C16", False, f"asks for {r.url}"))
        p.goto(self.url + at)
        p.wait_for_selector("#tab-start")
        return p

    def close(self):
        """Not in the middle of a drawing: Chrome then takes a picture that is just being loaded for a request of the page's own, and says in the console
        that the policy forbids it (5 of 60 times, straight after Disconnect)."""
        for p in self.context.pages[:1]:
            p.wait_for_timeout(300)
        self.context.close()

    def shot(self, p, name):
        if SHOTS:
            SHOTS.mkdir(parents=True, exist_ok=True)
            p.screenshot(path=SHOTS / f"{self.size}-{name}.png", full_page=True)


def until(p, js, s=10.0):
    end = time.time() + s
    while time.time() < end:
        try:
            if p.evaluate(js):
                return True
        except Error:  # on its way to another address
            pass
        p.wait_for_timeout(40)
    return False


ON = "!!document.querySelector('header .dot.on')"
# only what can be seen: the text of a hidden element would count as said
text = lambda p, sel: "\n".join(e.inner_text() for e in p.locator(sel).all() if e.is_visible())  # noqa: E731
tabs_of = lambda p: p.evaluate("[...document.querySelectorAll('nav [role=tab]')].map((e) => e.id.slice(4))")  # noqa: E731
sideways = lambda p: p.evaluate("document.documentElement.scrollWidth - innerWidth")  # noqa: E731


def tab(p, name):
    p.click(f"#tab-{name}")
    p.wait_for_timeout(120)


def no_dialog(p):
    if p.locator("dialog[open]").count():
        p.keyboard.press("Escape")


def report_of(p, sel):
    """The text of the issue behind a link, or None."""
    a = p.locator(f"{sel} a[href*='/issues/new']").first
    if not a.count() or not a.is_visible():
        return None
    return urllib.parse.parse_qs(urllib.parse.urlparse(a.get_attribute("href")).query).get("body", [""])[0]


# ---- the walks

LEFT = {r"EXAMPLE\.BIN": "EXAMPLE.BIN", r"\bexample\.com\b": "example.com", r"Example Instruments": "Example Instruments", r"vendorId[\"']?\s*:\s*(0|0x0+)\b": "a USB or HID vendor of 0", r"wiki:\s*[\"']example-box": "the wiki folder example-box"}


def left_over():
    """The words that new-panel can't replace by itself, in what is public: the page, its texts, the firmware's folder."""
    files = [DIR / f for f in ("index.html", "README.md", "INSTALL.md", "THIRD-PARTY.md")] + sorted(f for d in ("src", "firmware") for f in (DIR / d).rglob("*") if f.suffix in {".ts", ".tsx", ".js", ".mjs", ".json", ".css", ".md", ".html"})
    for like, what in LEFT.items():
        at = [f"{f.relative_to(DIR)}:{n}" for f in files if f.is_file() for n, line in enumerate(f.read_text(errors="replace").splitlines(), 1) if re.search(like, line)]
        check("C25", not at, f"{what} is still in {', '.join(at[:6])}{f' and {len(at) - 6} more places' if len(at) > 6 else ''}")


def start_screen(w):
    p, z = w.open(), w.size
    for card, button in (("mine", "#mine"), ("demo", "#demo"), ("stock", "#card-stock button")):
        check("C1", p.locator(f"#card-{card}").is_visible() and p.locator(button).first.is_enabled(), f"{z}: #card-{card} with a button that can be pressed")
    policy = p.evaluate("document.querySelector('meta[http-equiv=Content-Security-Policy]')?.content ?? ''")
    check("C16", "default-src 'none'" in policy and "connect-src 'none'" in policy, f"the policy of the page: {policy or 'none'}")
    w.shot(p, "0-start")
    for name in tabs_of(p):
        tab(p, name)
        check("C15", sideways(p) <= 0, f"{z}: {name} with no unit sticks out by {sideways(p)}")
        if name != "start":
            w.shot(p, f"0-{name}-no-unit")
    p.close()


def with_demo(w):
    p, z = w.open(), w.size
    p.click("#demo")
    if not check("C3", until(p, ON), f"{z}: the demo unit answers"):
        return p
    p.wait_for_timeout(500)
    names = tabs_of(p)
    for need in ("play", "firmware", "log", "help"):
        if need not in names and need != "play":
            check("C4", False, f"no tab #tab-{need}: there are {names}")
    play = "play" if "play" in names else names[1]
    tab(p, play)
    w.shot(p, "1-play")
    svg = "[...document.querySelectorAll('aside.face svg')].map((e) => e.getBoundingClientRect()).filter((b) => b.width)"
    tall = p.evaluate(f"(() => {{ const b = {svg}; return b.length ? Math.max(...b.map((x) => x.bottom)) - Math.min(...b.map((x) => x.top)) : 0 }})()")
    check("C4", tall > 40 and p.evaluate("[...document.querySelectorAll('aside.face svg')].some((e) => !e.closest('[inert]'))"), f"{z}: the panel is on {play}")
    if z == "low":
        check("C24", 0 < tall <= SIZES[z][1], f"the panel is {tall:.0f} px high in a window of {SIZES[z][1]}")
    for name in names:
        tab(p, name)
        if name != play:
            w.shot(p, f"1-{name}")
        check("C15", sideways(p) <= 0, f"{z}: {name} sticks out by {sideways(p)}")
        check("C5", len(text(p, "#status")) > 4 and p.locator("#status").is_visible(), f"{z}: {name} says which unit: {text(p, '#status')!r}")
        body = report_of(p, "footer")
        check("C8", body is not None, f"{z}: {name}: Report a bug at the foot")
        links = p.evaluate("[...document.querySelectorAll('footer a')].filter((a) => a.offsetWidth).map((a) => a.href)")
        source = [x for x in links if "/tree/" in x and "github.com" in x]
        page = [x for x in links if re.fullmatch(r"https://github\.com/[^/]+/[^/]+/?", x)]
        check("C9", source and page, f"{z}: {name}: links to the source of firmware and page")
        for x in source[:1]:
            folder = urllib.parse.unquote(re.sub(r".*?/tree/[^/]+/?", "", x))
            check("C9", (DIR / folder).is_dir(), f"the firmware's source is in the repo, in {folder}/")
        wiki = "[...document.querySelectorAll('%s a')].filter((a) => a.offsetWidth).map((a) => a.href)"
        for where in ["footer"] + (["main"] if name == "help" else []):
            check("C26", any(re.fullmatch(r"https://wiki\.jamtronix\.com/[a-z0-9-]+/", x) for x in p.evaluate(wiki % where)), f"{z}: {name}: a link to the device's wiki page in {where}")
        if name != "start":
            small = p.locator("#strip").count()
            check("C4", p.locator("aside.face svg").count() and (name == play or not small or p.locator("#strip [inert] svg").count()), f"{z}: {name} has the panel, or a strip that can't be pressed")
            if small and name == "log":
                p.click("#show-panel")
                check("C4", until(p, "!document.querySelector('#strip') && !!document.querySelector('aside.face svg')", 3), f"{z}: the strip leads to the whole panel")
                tab(p, name)
    return p


def use(p, sel):
    """Something of everything: the first controls that `sel` finds, by the keys that any control takes."""
    for i in range(min(p.locator(sel).count(), 24)):
        c = p.locator(sel).nth(i)
        try:
            if not c.is_visible() or not c.is_enabled():
                continue
            c.focus(timeout=1000)
            p.keyboard.press("ArrowUp")
            p.keyboard.press("Enter")
        except Error:  # it went away with what the one before it did
            pass
        no_dialog(p)
    p.wait_for_timeout(700)


def log_and_help(w, p):
    z, play = w.size, "play" if "play" in tabs_of(p) else tabs_of(p)[1]
    tab(p, play)
    use(p, "aside.face [tabindex='0']")
    for name in tabs_of(p):  # what the page adds
        if name in KITS and name != "play":
            continue
        tab(p, name)
        use(p, "#view :is(button, input:not([type=file]), [tabindex='0'])")
        w.shot(p, f"1-{name}-used")
        if not until(p, ON, 5):  # one of them has ended the demo unit, or put other firmware on it
            tab(p, "start")
            if not p.locator("#demo").count():
                p.click("#disconnect")
                tab(p, "start")
            p.click("#demo")
            until(p, ON)
    tab(p, "log")
    lines = p.locator(".log li").all_inner_texts()
    check("C6", len(lines) >= 3, f"{z}: {len(lines)} lines after the panel was used")
    check("C6", not [x for x in lines if "unknown" in x.lower()], f"{z}: messages without words: {[x for x in lines if 'unknown' in x.lower()][:3]}")
    check("C6", re.search(r"\d", text(p, "#poll-count")), f"{z}: the regular reading is counted")
    p.check("#polls")
    p.wait_for_timeout(2500)
    lines = p.locator(".log li").all_inner_texts()
    check("C6", not [x for x in lines if "unknown" in x.lower()], f"{z}: with the regular reading, messages without words: {[x for x in lines if 'unknown' in x.lower()][:3]}")
    p.uncheck("#polls")
    w.shot(p, "2-log")
    p.click("#log-copy")
    p.wait_for_timeout(300)
    head = "\n".join(p.evaluate("navigator.clipboard.readText()").split("\n")[:3])
    now = re.split(r" · ", text(p, "#status"), maxsplit=1)[-1].split(",")[0]
    check("C7", VERSION in head and "Chrome" in head and re.search(r"build|firmware|\d", head.split("\n")[0].replace(VERSION, "")), f"{z}: what is copied begins {head!r} (version {VERSION}, unit: {now})")
    for name in ("log", "help"):
        tab(p, name)
        body = report_of(p, "main")
        check("C8", body is not None, f"{z}: {name}: Report a bug in the view itself")
        for part in ("Page:", "Firmware:", "Browser:"):
            check("C8", body and re.search(rf"{part} \S", body) and "unknown" not in body, f"{z}: {name}: the form has {part}")
        check("C8", body and VERSION in body, f"{z}: {name}: the form has the page's version {VERSION}")
    w.shot(p, "3-help")
    heads = [h.strip() for h in p.locator("main h2, main h3").all_inner_texts()]
    for what, like in {"Start": r"^start", "Controls": r"^controls", "the device with our firmware": r"\bwith\b|differ|firmware.*(new|change)|^the ", "Firmware": r"^firmware", "Limits": r"^limits", "Nothing happens?": r"^nothing happens|trouble", "More": r"^more", "Credits": r"^credits", "Privacy": r"^privacy"}.items():
        check("C10", any(re.search(like, h, re.I) for h in heads), f"Help has no section {what}: {heads}")
    said = text(p, "main").lower()
    check("C10", "licen" in said and "not made" in said and "endorsed" in said, "Help names the licences, and says that the maker has no part in it")
    check("C11", p.locator("main table.claims tr").count() > 2, f"{z}: the table of what was tried")


OPEN = "(() => { const n = document.querySelector('#next'); return !!n && !n.disabled })()"
step_of = lambda p: p.locator(".steps > li.on").get_attribute("data-step")  # noqa: E731


def one_step(p, w, pull, must):
    """Does what the open step asks for, as an owner would who has only the page. Returns whether it was shut at first, or why the next didn't open."""
    step = step_of(p)
    # the page's own word counts too: a Next that can be pressed while something is missing is wrong, and said, but the walk goes on as if it were shut
    done_ = f"{OPEN} && !document.querySelector('#missing')?.innerText.trim()"
    ready = lambda s=0.0: until(p, done_, s) if s else p.evaluate(done_)  # noqa: E731
    shut, lacks = not p.evaluate(OPEN), text(p, "#missing").strip()
    if p.locator("#next").count():
        check("C17", shut or not lacks, f"{w.size}: Next can be pressed in step {step}, though the page says {lacks!r}")
        if step in must:
            check("C17", shut, f"{w.size}: step {step} asks for nothing: Next can be pressed at once")
    later = p.locator(".steps > li.later .head")
    check("C17", all(later.nth(i).is_disabled() for i in range(later.count())), f"{w.size}: {step}: the steps after it are shut")
    check("C15", sideways(p) <= 0, f"{w.size}: firmware step {step} sticks out by {sideways(p)}")
    w.shot(p, f"5-{step}{'-again' if not pull else ''}")
    if pull and p.locator(STEPS["pull"]).count():
        p.check(STEPS["pull"])
    if p.locator("#step #send").count() or not p.locator("#next").count():
        return False  # the caller sends, or it is the last one
    done = set()
    for sel in STEPS["steps"].get(step, []):
        p.click(sel)
        ready(6)
    while not ready():
        boxes = p.locator(f"#step input[type=checkbox]:not(:checked):not(:disabled):not({STEPS['pull']})")
        radios = p.evaluate("""(() => { const names = new Set([...document.querySelectorAll('#step input[type=radio]')].map((r) => r.name)); for (const n of names) if (!document.querySelector(`#step input[name="${n}"]:checked`)) return n; return null })()""")
        if boxes.count():
            boxes.first.check()
        elif radios:
            p.locator(f"#step input[name='{radios}']").last.check()
        else:
            left = [b for b in p.locator("#step button.main:enabled, #step button:enabled:not(.link)").all() if (b.get_attribute("id") or b.inner_text()) not in done | {"next", "back"}]
            if not left:
                return f"{w.size}: step {step} doesn't open the next: {text(p, '#missing')!r}"
            done.add(left[0].get_attribute("id") or left[0].inner_text())
            left[0].click()
            ready(6)
            continue
        p.wait_for_timeout(60)
    return shut


def install(p, w, pull, kept=()):
    """From the first step to the last. True if it got there. `kept`: steps that may be done already, from the time before."""
    shut, seen = 0, []
    for _ in range(40):
        seen.append(step_of(p))
        got = one_step(p, w, pull, MUST - set(kept))
        if isinstance(got, str):
            return check("C17", False, got)
        shut += bool(got)
        if p.locator("#step #send").count():
            p.click("#send")
            until(p, "!!document.querySelector('#send:disabled, #send-state .good, #fw-failed')", 5)
            if p.locator("#send:disabled").count() and w.size != "low":
                check("C19", p.locator("#back").is_disabled() and p.locator(STEPS["practise"]).is_disabled() and p.locator(".steps > li:first-child .head").is_disabled(), f"{w.size}: nothing on the Firmware tab leads away from it")
                tab(p, "help")
                still = text(p, ".notice")
                tab(p, "firmware")
                if p.locator("#send:disabled").count():
                    check("C19", still, f"{w.size}: on another tab it is said: {still!r}")
            end = "!!document.querySelector('#send-state .good, #fw-failed')"
            if not check("C17", until(p, end, 120), f"{w.size}: the install ends"):
                return False
            broke = p.locator("#fw-failed").count() > 0
            if broke != pull:
                return check("C18" if pull else "C17", False, f"{w.size}: the install {'broke off' if broke else 'went through, though the cable was pulled'}: {text(p, '#send-state')[:160]!r}")
            if broke:
                said = text(p, "#fw-failed")
                check("C18", re.search(r"\d", said) and p.locator("#fw-failed li:visible").count(), f"{w.size}: how far it got, and what to do: {said[:200]!r}")
                check("C18", p.locator("#next").count() == 0 or p.locator("#next").is_disabled(), f"{w.size}: no going on after it")
                w.shot(p, "5-broken")
                if not check("C18", p.locator("#fw-again").is_enabled(), f"{w.size}: a button to do it again"):
                    return False
                p.click("#fw-again")
                pull = False
                continue
        if p.locator("#next").count() == 0:
            check("C17", shut >= 2, f"{w.size}: only {shut} steps waited for something")
            check("C17", "risk" in seen or "risk" in STEPS["open"], f"{w.size}: no step 'risk', with what can go wrong: {seen}")
            if p.locator("#fw-connect:enabled").count():
                p.click("#fw-connect")
                check("C17", until(p, ON), f"{w.size}: afterwards the unit answers with our firmware")
            return True
        p.click("#next")
        p.wait_for_timeout(120)
        if step_of(p) == seen[-1]:
            return check("C17", False, f"{w.size}: Next can be pressed in step {seen[-1]}, and leads nowhere: {text(p, '#missing')!r}")
    return check("C17", False, f"{w.size}: 40 steps and no end: {seen[:12]}")


def firmware(w, p):
    tab(p, "firmware")
    if p.locator("main a[href*='/issues/new']").count() == 0:
        check("C8", False, "Report a bug where an install went wrong")
    p.click(STEPS["practise"])
    can = p.locator(STEPS["pull"]).count() > 0 or "C18" not in excused
    if install(p, w, can and w.size != "low"):
        check("C18", True, "done again to the end") if can and w.size != "low" else None
        check("C17", True, f"{w.size}: put on")
        w.shot(p, "6-done")
        p.locator(".steps > li:first-child .head").click()
        back = p.locator(STEPS["back"])
        if check("C17", back.count(), f"the way back ({STEPS['back']})"):
            back.check()
            install(p, w, False, kept={"file"})
            check("C17", p.locator("#next").count() == 0, f"{w.size}: and taken off again")


def keyboard(w):
    p = w.open()
    focus = "(() => { const e = document.activeElement; return e === document.body || !e ? '' : e.id || e.getAttribute('aria-label') || e.tagName })()"
    p.keyboard.press("Tab")
    check("C13", p.evaluate(focus) == "skip", f"the first Tab is at the skip link, not at {p.evaluate(focus)!r}")
    p.keyboard.press("Enter")
    check("C13", p.evaluate(focus) == "view", f"and it leads to the view, not to {p.evaluate(focus)!r}")
    ways = []
    for _ in range(60):
        if p.evaluate(focus) == "demo":
            break
        p.keyboard.press("Tab")
        ways.append(p.evaluate(focus))
    if not check("C12", p.evaluate(focus) == "demo", f"the demo unit by Tab: {ways[-20:]}"):
        return
    p.keyboard.press("Enter")
    check("C12", until(p, ON), "and started by Enter")
    p.wait_for_timeout(500)
    all_ = p.locator("aside.face [tabindex='0'], aside.face button:enabled").count()
    p.evaluate("document.querySelector('#tab-play, nav [aria-selected=true]').focus()")
    got = set()
    seen = None
    for _ in range(all_ + 12):
        p.keyboard.press("Tab")
        at = p.evaluate("(() => { const e = document.activeElement, a = document.querySelector('aside.face'); return a?.contains(e) ? [...a.querySelectorAll('[tabindex=\"0\"], button')].indexOf(e) : -1 })()")
        if at < 0 and got:
            break
        if at >= 0:
            got.add(at)
            if seen is None:
                box = p.evaluate("(() => { const b = document.activeElement.getBoundingClientRect(); return { x: b.x - 6, y: b.y - 6, width: b.width + 12, height: b.height + 12 } })()")
                clip = {**box, "x": max(0, box["x"]), "y": max(0, box["y"])}
                with_, _x = p.screenshot(clip=clip), p.evaluate("(window.__was = document.activeElement).blur()")
                seen = with_ != p.screenshot(clip=clip)
                p.evaluate("window.__was.focus()")
    check("C12", all_ and len(got) >= all_, f"Tab reaches {len(got)} of {all_} controls of the panel")
    check("C12", seen, "the focus can be seen on a control of the panel")
    # and what the page adds: everything on its own tabs that can be worked, but for the parts of a group that one Tab stop stands for
    names = tabs_of(p)
    for name in [n for n in names if n not in KITS or n == "play"]:
        tab(p, name)
        n = p.evaluate("""(() => { const all = [...document.querySelectorAll('#view :is(a[href], button, input, select, textarea, summary, [tabindex], [role=button], [role=slider], [role=switch], [role=checkbox], [role=spinbutton])')];
          window.__all = all.filter((e) => e.getClientRects().length && !e.closest('[inert]') && !e.disabled && e.getAttribute('tabindex') !== '-1' && e.type !== 'radio' && e.getAttribute('aria-disabled') !== 'true'); return window.__all.length })()""")
        p.evaluate("document.querySelector('#view').focus()")
        at = set()
        for _ in range(n + 20):
            p.keyboard.press("Tab")
            here = p.evaluate("document.querySelector('#view').contains(document.activeElement) ? window.__all.indexOf(document.activeElement) : -2")
            if here == -2:
                break
            at.add(here)
        missed = p.evaluate("(got) => window.__all.filter((e, i) => e.isConnected && !got.includes(i)).map((e) => e.id || e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30) || e.tagName)", list(at))
        check("C12", not missed, f"{name}: Tab doesn't reach {missed[:6]}")
    p.evaluate("document.querySelector('nav [aria-selected=true]').focus()")
    p.keyboard.press("Home")
    p.wait_for_timeout(100)
    for want in [*names[1:], names[0]]:
        p.keyboard.press("ArrowRight")
        check("C12", until(p, f"document.activeElement?.id === 'tab-{want}' && document.activeElement.ariaSelected === 'true'", 2), f"arrow keys lead to the tab {want}")
    p.go_back()
    check("C12", until(p, f"document.querySelector('#tab-{names[-1]}').ariaSelected === 'true'", 3), "Back goes to the tab before")
    p.close()


def mine(p):
    """Connects to the pretend port as an owner would, choosing the ports if the page doesn't know them."""
    tab(p, "start")
    p.click("#mine")
    p.wait_for_timeout(700)
    if p.locator("#port-output").count() and not p.locator("#port-output").input_value():
        p.select_option("#port-output", "o1")
        p.select_option("#port-input", "i1")


sent = lambda p: p.evaluate("window.__midi.sent")  # noqa: E731


def silent(browser, url):
    w = Walk(browser, url, "wide", "silent")
    p = w.open()
    mine(p)
    said = until(p, "!!document.querySelector('#trouble')", 6)
    p.wait_for_timeout(2500)
    out = sent(p)
    check("C20", said and p.locator("#trouble li:visible").count() >= 3 and (CONFIG.get("originalAnswers") or "firmware" in text(p, "#trouble").lower()), "the likely causes, the original firmware among them")
    check("C20", 1 <= len(out) <= 6 and len(set(out)) == 1, f"only the question goes out: {sorted(set(out))[:4]}, {len(out)} times")
    check("C20", p.locator("#port-output").count() and p.locator("#port-input").count(), "the ports can be changed there")
    check("C20", not p.evaluate(ON) and "not answer" in text(p, "#status"), f"the top of the page says it: {text(p, '#status')!r}")
    way = p.locator("#trouble a[href='#firmware'], #trouble button.link")
    if check("C20", way.count(), "a way to the Firmware tab"):
        way.first.click()
        check("C20", until(p, "document.querySelector('#tab-firmware').ariaSelected === 'true'", 3), "and it leads there")
    w.shot(p, "7-silent")
    w.close()


def ports(browser, url):
    w = Walk(browser, url, "wide", "unit")
    p = w.open()
    mine(p)
    if not check("C21", until(p, ON), f"the page finds the unit on a MIDI port: {text(p, '#status')!r}"):
        return w.close()
    p.wait_for_timeout(500)
    body = report_of(p, "footer") or ""
    check("C8", body and MARK not in body, "no port names in a bug report")
    p.reload()
    p.wait_for_selector("#tab-start")
    tab(p, "start")
    p.click("#mine")
    check("C21", until(p, ON), "after a reload the ports are known")
    p.wait_for_timeout(300)
    p.evaluate("window.__midi.plug(false)")
    check("C21", until(p, f"!({ON}) && /unplugged/i.test(document.querySelector('#status').innerText)", 4), f"unplugged: {text(p, '#status')!r}")
    p.evaluate("window.__midi.plug(true)")
    check("C21", until(p, ON), "plugged in again, it goes on by itself")
    # another tab
    q = w.open()
    q.click("#mine")
    check("C22", until(q, "!!document.querySelector('#unit-elsewhere')", 6), "a second tab says that the unit is in use")
    q.wait_for_timeout(400)
    check("C22", not sent(q), f"and sends nothing: {sent(q)[:3]}")
    if q.locator("#take-over").count():
        q.click("#take-over")
        check("C22", until(q, ON), "it can take the unit over")
        check("C22", "taken" in text(p, "#message") and not p.evaluate(ON), f"and the first one says so: {text(p, '#message')!r}")
    w.close()


# what a browser does when its window loses the focus: the element hears it, then the window
BLUR = "(() => { const e = document.activeElement; if (e && e !== document.body) e.dispatchEvent(new FocusEvent('blur')), e.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); dispatchEvent(new FocusEvent('blur')) })()"


def letting_go(browser, url):
    holds = CONFIG.get("hold", [])
    if not holds:
        check("C23", False, 'checklist.json says nothing under "hold": what can the page hold down?')
    for h in holds:
        what, latched, home = h.get("key") or h["press"], bool(h.get("shift")), h.get("tab", "play")

        def hand(p, on):
            """on: down; off: up again. True if it was down on the unit too."""
            n = len(sent(p))
            if "key" in h:
                (p.keyboard.down if on else p.keyboard.up)(h["key"])
            elif on:
                p.locator(h["press"]).first.hover()
                p.mouse.down()
            else:
                p.mouse.up()
            return on and heard(p, n, "down")

        def heard(p, since, way, s=4.0):
            return until(p, f"window.__midi.sent.slice({since}).some((m) => /{h[way]}/.test(m))", s)

        def last(m):
            return list(dict.fromkeys(m[-40:]))[-4:]  # each once: the regular reading fills the rest

        def connected():
            w = Walk(browser, url, "wide", "unit")
            p = w.open()
            mine(p)
            until(p, ON)
            p.wait_for_timeout(700)
            tab(p, home)
            p.wait_for_timeout(300)
            return w, p

        def ends(p, name, how):
            """Down, then `how`, and the unit must hear the end. A hand that is still on it is taken off afterwards."""
            n = len(sent(p))
            if latched:  # a whole press with Shift: some pages latch as it begins, some as it ends
                p.keyboard.down("Shift")
                hand(p, True)
                hand(p, False)
                p.keyboard.up("Shift")
            down = heard(p, n, "down") if latched else hand(p, True)
            check("C23", down, f"{what}: goes down with a message like {h['down']}: {last(sent(p))}")
            if down and latched:
                check("C23", not heard(p, n, "up", 0.6), f"{what} with Shift: it doesn't stay down when the hand goes")
            n = len(sent(p))
            how()
            check("C23", not down or heard(p, n, "up", 2.5), f"{what}{' with Shift' if latched else ''}: {name}, and it isn't let go of: {last(sent(p)[n:])}")

        w, p = connected()
        if not latched:  # a latch is meant to outlast these three: "Notes off" is on every tab
            ends(p, "the hand lets go", lambda: hand(p, False))
            p.wait_for_timeout(200)
            ends(p, "the window loses the focus", lambda: p.evaluate(BLUR))
            hand(p, False)
            p.wait_for_timeout(200)
            # by the page itself, as Back does it: the hand is still where it was, and no focus moves
            ends(p, "another tab is opened", lambda: p.evaluate("document.querySelector('#tab-log').click()"))
            hand(p, False)
            tab(p, home)
            p.wait_for_timeout(300)
        ends(p, "the page is closed", lambda: p.evaluate("dispatchEvent(new PageTransitionEvent('pagehide'))"))
        w.close()
        w, p = connected()
        ends(p, "Disconnect", lambda: p.evaluate("document.querySelector('#disconnect').click()"))
        w.close()


def no_midi(browser, url):
    w = Walk(browser, url, "wide", script=NO_MIDI)
    p = w.open()
    first = p.evaluate("document.querySelector('.three > section')?.id")
    check("C2", p.locator("#cant").count() and p.locator("#cant").is_visible() and first == "card-demo", f"it is said, and the first way in is {first}")
    check("C2", p.locator("#mine").is_disabled(), "connecting is shut")
    p.click("#demo")
    check("C2", until(p, ON), "the demo unit works there")
    w.close()


def main():
    for r, why in excused.items():
        if r not in ROWS or not isinstance(why, str) or len(why) < 10:
            sys.exit(f'checklist.json: "excused" has {r}: {why!r}. It needs a row of the list, and a reason')
    for step, why in STEPS["open"].items():
        if not isinstance(why, str) or len(why) < 10:
            sys.exit(f'checklist.json: "firmware": "open" has {step}: {why!r}. It needs a reason')
    left_over()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=DIR / "dist"))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--mute-audio"])

        def part(name, fn):
            print(name, flush=True)
            try:
                fn()
            except Error as e:  # an element that isn't there: the rows it was for are not checked, and fail
                print(f"  stopped: {str(e).splitlines()[0]}", flush=True)
                stopped.append(f"{name}: {str(e).splitlines()[0]}")

        stopped = []
        for size in SIZES:
            w = Walk(browser, url, size)
            part(f"{size} {SIZES[size][0]} x {SIZES[size][1]}: the start screen", lambda w=w: start_screen(w))
            part(f"{size}: the demo unit, the log, Help", lambda w=w: log_and_help(w, with_demo(w)))
            w.close()
            w = Walk(browser, url, size)
            part(f"{size}: the firmware steps", lambda w=w: firmware(w, w.open()))
            w.close()
        w = Walk(browser, url, "wide")
        part("by the keyboard alone", lambda: keyboard(w))
        part("no Web MIDI", lambda: no_midi(browser, url))
        part("a port, and nobody answers", lambda: silent(browser, url))
        part("the unit on a MIDI port, and a second tab", lambda: ports(browser, url))
        part("letting go", lambda: letting_go(browser, url))
        browser.close()
    check("C14", True, "watched")
    check("C16", True, "watched")
    bad = 0
    print()
    for r, what in ROWS.items():
        if only and r not in only:
            continue
        got = found[r]
        wrong = [x for ok, x in got if not ok]
        if r in excused:
            print(f"excused  {r:4} {what}: {excused[r]}{'' if wrong or not got else ' (it holds all the same: the excuse can go)'}")
        elif wrong or not got:
            bad += 1
            print(f"FAIL     {r:4} {what}" + ("" if got else ": the walk never came to it"))
        else:
            print(f"ok       {r:4} {what}")
    for s in stopped:
        print(f"stopped: {s}")
    print("checklist: ok" if not bad and not stopped else f"checklist: {bad} of {len(ROWS)} rows FAILED" + (", and a walk stopped" if stopped else ""))
    return 1 if bad or stopped else 0


sys.exit(main())
