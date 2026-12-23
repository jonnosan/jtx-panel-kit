"""Clicks through the built page in headless Chrome, both as a site and as the single file. No MIDI device is touched.

    uv run --no-project --with playwright python tests/browser.py
"""
import functools
import http.server
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / "shots"
SHOTS.mkdir(exist_ok=True)
bad = 0


def check(what, ok):
    global bad
    bad += not ok
    print("  ok  " if ok else "  FAIL", what)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "dist")))
threading.Thread(target=srv.serve_forever, daemon=True).start()
SITE = f"http://127.0.0.1:{srv.server_port}/ave100/index.html"


def run(browser, url, width, height, name):
    print(name)
    ctx = browser.new_context(viewport={"width": width, "height": height}, has_touch=width < 500, device_scale_factor=1)
    p = ctx.new_page()
    errors = []
    p.on("pageerror", lambda e: errors.append(str(e)))
    p.on("console", lambda m: m.type in ("error", "warning") and errors.append(m.text))
    shot = lambda n, full=False: p.screenshot(path=str(SHOTS / f"{name}-{n}.png"), full_page=full)
    p.goto(url)
    shot("0-start", True)
    p.click("#mine")
    check("your unit: says it isn't in the mock-up", p.locator("text=Not in this mock-up").is_visible())
    p.click("#demo")
    p.wait_for_selector(".lamp.on")
    p.wait_for_timeout(400)
    knob = p.locator('.panel [aria-label="AUTO TUNE"]')
    say = lambda l: l.get_attribute("aria-valuetext")
    before = say(knob)
    knob.focus()
    p.keyboard.press("End")
    p.wait_for_timeout(400)
    check(f"knob by keyboard: {before} to {say(knob)}", say(knob) == "100 %")
    b = p.locator('.panel [aria-label="REVERB"]').bounding_box()
    p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 3)
    p.mouse.down()
    for i in range(12):
        p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 3 - 5 * i)
        p.wait_for_timeout(12)
    held = say(p.locator('.panel [aria-label="REVERB"]'))
    p.mouse.up()
    p.wait_for_timeout(600)
    after = say(p.locator('.panel [aria-label="REVERB"]'))
    check(f"knob by dragging: {held}, and the unit agrees: {after}", held == after != "35 %")
    p.click('.panel [aria-label="Key A"]')
    p.locator('.panel [aria-label="mode"], .panel [aria-label="KeyLearn"]').first.focus()
    p.wait_for_timeout(300)
    check("key A", "A major" in p.locator("p.now").inner_text())
    p.click('.panel [aria-label^="PITCH pad"]')
    p.wait_for_timeout(500)
    check("PITCH pad off", "off" in p.locator('.panel [aria-label^="PITCH pad"]').get_attribute("aria-label"))
    p.click('.panel [aria-label^="PITCH pad"]')
    rec = p.locator('.panel [aria-label^="Recorder"]')
    rec.click()
    p.wait_for_timeout(700)
    check("recorder records", "recording" in rec.get_attribute("aria-label"))
    rec.click()
    p.wait_for_timeout(700)
    check("recorder plays", "playing" in rec.get_attribute("aria-label"))
    rec.dblclick()
    p.wait_for_timeout(700)
    check("two quick clicks stop it", "stopped" in rec.get_attribute("aria-label"))
    b = rec.bounding_box()
    p.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] / 4)
    p.mouse.down()
    p.wait_for_timeout(1000)
    p.mouse.up()
    p.wait_for_timeout(500)
    check("a long press clears it", "empty" in rec.get_attribute("aria-label"))
    p.click("#byhand")
    p.wait_for_timeout(500)
    check("turned on the unit, seen here", say(p.locator('.panel [aria-label="REVERB"]')) != after)
    p.click("#sing")
    p.wait_for_timeout(4200)
    shot("1-play", width < 500)
    p.click("#tab-guide")
    p.click("#guide-on")
    p.wait_for_selector("text=Guide is on")
    p.keyboard.down("d")
    p.wait_for_timeout(900)
    lit = p.locator('.panel [aria-label="Key E"] rect').count()
    check("guide note E lights key E", lit == 4)
    p.keyboard.up("d")
    p.wait_for_timeout(200)
    k = p.locator('.keys [aria-label="F4"]').bounding_box()
    p.mouse.move(k["x"] + k["width"] / 2, k["y"] + k["height"] - 15)
    p.mouse.down()
    p.wait_for_timeout(700)
    shot("2-guide", width < 500)
    p.mouse.up()
    p.click("#sing")
    p.click("#tab-log")
    p.wait_for_timeout(300)
    n = p.locator(".log li").count()
    check(f"log: {n} lines, each with words", n > 20 and "unknown" not in p.locator(".log").inner_text())
    shot("3-log")
    p.check("#polls")
    p.wait_for_timeout(1100)
    check("log with the regular reading", p.locator("text=read the lights").count() > 5)
    p.click("#tab-help")
    check("help has credits", p.locator("h2:text-is('Credits')").is_visible())
    shot("4-help", True)
    p.click("text=Disconnect")
    p.click("#tab-play")
    p.click("#stock")
    p.click("#stock-demo")
    p.wait_for_timeout(700)
    p.click("#tab-play")
    p.wait_for_selector("text=The unit does not answer")
    shot("5-silent")
    p.click("#tab-install")
    p.check("#noted")
    p.click("#madeup")
    check("no sending before update mode", p.locator("#send").is_disabled())
    p.click("text=Switch on, holding Anti-Feedback + Recorder")
    p.click("#send")
    p.wait_for_timeout(1500)
    p.click("#pull")
    p.wait_for_selector("text=Stopped half-way")
    p.get_by_role("button", name="Switch on", exact=True).click()
    check("cable pulled: dark", p.locator("text=nothing lights up").first.is_visible())
    p.click("text=Switch on, holding Anti-Feedback + Recorder")
    p.click("#send")
    p.wait_for_timeout(2500)
    shot("6-install", True)
    p.wait_for_selector("text=Sent. Now switch", timeout=15000)
    p.get_by_role("button", name="Switch on", exact=True).click()
    check("installed, but a sound card", p.locator("text=Installed, but it runs as a sound card").is_visible())
    p.click("text=Switch on, holding D + A")
    p.wait_for_selector("text=The page has reached it", timeout=6000)
    check("reached after D + A", True)
    p.click("#tab-guide")
    size = min(e.bounding_box()["width"] for e in p.locator(".keys .white").all() if e.is_visible())
    check(f"white keys {size:.0f} px wide", size >= 38)
    if width > 1000:
        b = p.locator(".unit").bounding_box()
        check(f"the panel and its words fit the window ({b['y'] + b['height']:.0f} of {height})", b["y"] + b["height"] <= height)
    wide = p.evaluate("document.documentElement.scrollWidth - innerWidth")
    check(f"no sideways scroll ({wide})", wide <= 0)
    check(f"console clean {errors[:3]}", not errors)
    ctx.close()


with sync_playwright() as pw:
    b = pw.chromium.launch(channel="chrome", headless=True, args=["--autoplay-policy=no-user-gesture-required", "--mute-audio"])
    run(b, SITE, 1280, 860, "site-1280")
    run(b, SITE, 1366, 768, "site-768")
    run(b, SITE, 390, 844, "site-390")
    run(b, (ROOT / "dist/ave100-mockup.html").as_uri(), 1280, 860, "single-1280")
    b.close()
print("all ok" if not bad else f"{bad} FAILED")
raise SystemExit(bool(bad))
