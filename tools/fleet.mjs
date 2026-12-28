// The panels on this kit (fleet.json): which commit each is pinned to, whether each still works with the kit as it is here, and raising a pin.
//
//     node tools/fleet.mjs [PANEL|DIR ...] [--branch next]     lists them, from GitHub's raw files (read only). A folder is read as it is
//     node tools/fleet.mjs --test [PANEL|DIR ...] [--walk]     typecheck, tests and build of each with this clone of the kit, in a temporary clone.
//                                                              --walk: also the walk in Chrome, for those that have a checklist.json
//     node tools/fleet.mjs --pin COMMIT DIR                    writes the pin into DIR's package.json and package-lock.json (git+https in both) and its
//                                                              workflow. It commits nothing
//     node tools/fleet.mjs --link DIR                          DIR's node_modules anew, with this clone of the kit in place of the pinned commit
//
// Nothing here writes to GitHub, or to any folder but the one that --pin or --link names. A folder is tested as it was committed.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { commitOf, git, json, KIT, link, pin, pinned, pushed } from "./lib.mjs";

const args = process.argv.slice(2), stop = (why) => (console.error(`fleet: ${why}`), process.exit(2));
const flag = (n) => args.includes(n) && args.splice(args.indexOf(n), 1).length > 0;

if (flag("--pin")) {
  const [to, dir] = args;
  if (!to || !dir || args.length !== 2) stop("--pin COMMIT DIR");
  let commit;
  try {
    commit = commitOf(to);
    pin(resolve(dir), commit);
  } catch (e) {
    stop(`nothing was changed: ${e.message.split("\n")[0]}`);
  }
  console.log(`${dir} is pinned to ${commit}.${pushed(commit) ? "" : " That commit isn't pushed, as far as this clone knows: push the kit first."}`);
  process.exit(0);
}
if (flag("--link")) {
  if (args.length !== 1 || !existsSync(join(args[0], "package-lock.json"))) stop("--link DIR, a panel's folder");
  link(resolve(args[0]));
  console.log(`${args[0]} uses the kit in ${KIT} until the next npm ci.`);
  process.exit(0);
}
const test = flag("--test"), walk = flag("--walk"), b = args.indexOf("--branch"), branch = b < 0 ? null : args.splice(b, 2)[1];
if (args.some((a) => a.startsWith("--"))) stop(`${args.find((a) => a.startsWith("--"))}?`);
const all = json(join(KIT, "tools/fleet.json")).panels;
const panels = !args.length ? all : args.map((a) => all.find((p) => p.name === a) ?? (existsSync(join(a, "package.json")) ? { name: resolve(a).split("/").pop(), dir: resolve(a) } : stop(`"${a}" is no panel of fleet.json, and no folder with a package.json`)));

/** its package.json, or null: there is none (a panel that isn't on the kit may have no build at all) */
async function packOf(p) {
  if (p.dir) return branch ? JSON.parse(git(p.dir, "show", `${branch}:package.json`)) : json(join(p.dir, "package.json"));
  const r = await fetch(`https://raw.githubusercontent.com/${p.repo}/${branch ?? "main"}/package.json`);
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub says ${r.status}`);
  return r.json();
}
const head = commitOf("HEAD"), pad = (s, n) => String(s).padEnd(n);
/** how far a pin is behind this clone */
function behind(commit) {
  if (!commit) return "not on the kit";
  try {
    const n = Number(git(KIT, "rev-list", "--count", `${commit}..${head}`));
    return n ? `${n} behind` : commitOf(commit) === head ? "the newest" : "not in this branch of the kit";
  } catch {
    return "a commit this clone doesn't know";
  }
}
console.log(`the kit here: ${head.slice(0, 7)}${git(KIT, "status", "--porcelain") ? ", with changes that aren't committed" : ""}${pushed(head) ? "" : ", not pushed"}\n`);
const on = [];
let bad = 0;
for (const p of panels) {
  try {
    const pack = await packOf(p), commit = pack && pinned(pack);
    if (commit) on.push(p);
    console.log(`${pad(p.name, 18)}${pad(pack?.version ?? "", 9)}${pad(commit?.slice(0, 7) ?? "", 10)}${pack || !branch ? behind(commit) : `no branch ${branch}`}`);
  } catch (e) {
    bad++;
    console.log(`${pad(p.name, 18)}can't be read: ${e.message.split("\n")[0]}`);
  }
}
if (test) {
  const tmp = mkdtempSync(join(tmpdir(), "fleet-"));
  console.log("");
  try {
    for (const p of on) {
      // a panel may be a folder in a bigger repo: that is cloned, and the panel is found in it
      const top = p.dir && git(p.dir, "rev-parse", "--show-toplevel").trim(), copy = join(tmp, p.name), dir = top ? join(copy, relative(realpathSync(top), realpathSync(p.dir))) : copy, run = (cmd, ...a) => spawnSync(cmd, a, { cwd: dir, encoding: "utf8", env: { ...process.env, CI: "1", NO_COLOR: "1" }, maxBuffer: 1 << 28 });
      try {
        execFileSync("git", ["clone", "--quiet", "--depth=1", ...(branch ? ["--branch", branch] : []), top ? `file://${top}` : `https://github.com/${p.repo}.git`, copy], { stdio: ["ignore", "ignore", "pipe"] });
        link(dir);
      } catch (e) {
        bad++;
        console.log(`${pad(p.name, 18)}FAILED to begin: ${(e.stderr?.toString() || e.message).trim().split("\n").pop()}`);
        continue;
      }
      // the kit is a link here: without --preserveSymlinks its types would come twice
      const steps = [["typecheck", "npx", "tsc", "--noEmit", "-p", ".", "--preserveSymlinks"], ["tests", "npx", "vitest", "run"], ["build", "npx", "vite", "build"], ...(walk && existsSync(join(dir, "checklist.json")) ? [["walk", "node", join(KIT, "src/testing/checklist.mjs"), dir]] : [])];
      const said = [];
      let out = "";
      for (const [what, ...cmd] of steps) {
        const r = run(...cmd), text = `${r.stdout}${r.stderr}`, ok = r.status === 0;
        const n = what === "tests" ? ` (${/^\s*Tests\s+(.*)$/m.exec(text)?.[1] ?? "no count"})` : "";
        said.push(`${what} ${ok ? "ok" : "FAILED"}${n}`);
        if (!ok) bad++, (out += text.split("\n").filter((l) => /error TS|FAIL|Error:|stopped:/.test(l)).slice(0, 12).map((l) => `    ${l.trim()}\n`).join("") || `    ${text.trim().split("\n").slice(-6).join("\n    ")}\n`);
      }
      console.log(`${pad(p.name, 18)}${said.join(", ")}`);
      if (out) process.stdout.write(out);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
process.exit(bad ? 1 : 0);
