"""Measures the demo voice in Chrome: it sounds, does not clip, and lands on the note.  uv run --no-project --with playwright --with numpy python tests/sound.py"""
from pathlib import Path
from playwright.sync_api import sync_playwright
import numpy as np
SPY="""(()=>{const C=window.AudioContext;window.AudioContext=class extends C{constructor(...a){super(...a);window.ctx=this;const p=this.createScriptProcessor(4096,1,1);window.rec=[];p.onaudioprocess=e=>rec.push(Array.from(e.inputBuffer.getChannelData(0)));p.connect(this.destination);const con=AudioNode.prototype.connect,d=this.destination;AudioNode.prototype.connect=function(t,...r){if(t===d&&this!==p)con.call(this,p);return con.call(this,t,...r)}}}})()"""
def pitch(x,sr,m):
    # harmonic comb around the expected note: the pitch whose first 12 harmonics carry most energy
    w=x*np.hanning(len(x)); f=abs(np.fft.rfft(w,2**18)); hz=np.fft.rfftfreq(2**18,1/sr)[1]
    best=max(range(-120,121,2),key=lambda c:sum(f[int(round(k*440*2**((m-69+c/100)/12)/hz))] for k in range(1,13))); return best
with sync_playwright() as pw:
    b=pw.chromium.launch(channel="chrome",headless=True,args=["--autoplay-policy=no-user-gesture-required","--mute-audio"]); p=b.new_page(); p.add_init_script(SPY)
    p.goto(Path.home().joinpath("src/jtx-panel-kit/dist/ave100-mockup.html").as_uri()); p.click("#demo"); p.wait_for_selector(".lamp.on")
    for i in ("harmony","echo","reverb"): p.locator(f"#s-{i}").focus(); p.keyboard.press("Home")
    p.locator("#s-tune").focus(); p.keyboard.press("End")
    for mode in ("Through the unit","Plain voice"):
        p.click(f"text={mode}"); p.evaluate("window.rec=window.rec||[]; rec.length=0"); p.click("#sing"); p.wait_for_timeout(5200); p.click("#sing"); p.wait_for_timeout(300)
        r=np.concatenate([np.array(q) for q in p.evaluate("rec")]); sr=p.evaluate("ctx.sampleRate")
        on=int(np.argmax(abs(r)>.004)); notes=[(0.3,57),(0.95,60),(1.6,62),(2.6,64)]
        print(mode,"peak %.2f rms %.3f"%(abs(r).max(),r.std()),[pitch(r[on+int(t*sr):on+int((t+.18)*sr)],sr,m) for t,m in notes],"cents off")
    b.close()
