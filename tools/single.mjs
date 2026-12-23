// The built page as one file, for sending. The policy goes: inline code is the point of it.
import { readFileSync, writeFileSync } from "node:fs";
let h = readFileSync("dist/ave100/index.html", "utf8");
h = h.replace(/\s*<meta http-equiv="Content-Security-Policy"[^>]*>/, "");
h = h.replace(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/g, (_, f) => `<style>${readFileSync(`dist/ave100/${f}`, "utf8")}</style>`);
let js = "";
h = h.replace(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/g, (_, f) => ((js += readFileSync(`dist/ave100/${f}`, "utf8")), ""));
h = h.replace("</body>", () => `<script type="module">${js.replaceAll("</script", "<\\/script")}</script></body>`);
if (/(src|href)="\.\//.test(h)) throw new Error("something is still outside the file");
writeFileSync("dist/ave100-mockup.html", h);
console.log(`dist/ave100-mockup.html, ${Math.round(h.length / 1024)} KB`);
