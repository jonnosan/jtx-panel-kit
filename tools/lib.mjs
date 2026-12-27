// What new-panel.mjs and fleet.mjs share: the kit's present commit, its place in a panel's files, and a panel's folder with the kit linked in.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const KIT = fileURLToPath(new URL("..", import.meta.url)).replace(/\/$/, "");
export const HOME = "git+https://github.com/jonnosan/jtx-panel-kit.git";
export const git = (dir, ...a) => execFileSync("git", ["-C", dir, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const json = (f) => JSON.parse(readFileSync(f, "utf8"));
export const write = (f, x) => writeFileSync(f, JSON.stringify(x, null, 2) + "\n");
/** the kit's commit that a panel's package.json names, or null */
export const pinned = (pack) => /jtx-panel-kit(?:\.git)?#([0-9a-f]{7,40})/.exec(pack.dependencies?.["jtx-panel-kit"] ?? "")?.[1] ?? null;
/** A commit of the kit in full. Throws if this clone has none of that name. */
export const commitOf = (x) => git(KIT, "rev-parse", "--verify", `${x}^{commit}`);
/** Whether it was pushed, as far as this clone knows: only then can anybody else install it. */
export const pushed = (commit) => git(KIT, "branch", "-r", "--contains", commit) !== "";

/** What package-lock.json says of the kit at a commit. No `integrity`: the commit says it, and npm would refuse the sum of another one. */
export function lockEntry(commit) {
  const kit = JSON.parse(git(KIT, "show", `${commit}:package.json`));
  return { version: kit.version, resolved: `${HOME}#${commit}`, license: kit.license, dependencies: kit.dependencies };
}
/** Writes the pin into a panel's package.json and package-lock.json, git+https in both (npm itself writes git+ssh, which only we can install), and into
 *  the workflow, if it calls the kit's. */
export function pin(dir, commit) {
  const pack = json(join(dir, "package.json")), at = `${HOME}#${commit}`;
  if (!pack.dependencies?.["jtx-panel-kit"]) throw new Error(`${dir} is no panel: its package.json doesn't name the kit`);
  const entry = lockEntry(commit), lock = json(join(dir, "package-lock.json")), preact = entry.dependencies.preact;
  if (preact !== lock.packages["node_modules/preact"]?.version) throw new Error(`the kit at ${commit.slice(0, 7)} wants preact ${preact}, and the panel has another. Raise that first: npm install --save-exact preact@${preact}`);
  pack.dependencies["jtx-panel-kit"] = at;
  lock.packages[""].dependencies["jtx-panel-kit"] = at;
  lock.packages["node_modules/jtx-panel-kit"] = entry;
  write(join(dir, "package.json"), pack);
  write(join(dir, "package-lock.json"), lock);
  const flow = join(dir, ".github/workflows/pages.yml");
  if (existsSync(flow)) writeFileSync(flow, readFileSync(flow, "utf8").replace(/(jtx-panel-kit\/\.github\/workflows\/panel\.yml@)\S+/, `$1${commit}`));
}

/** node_modules for a panel, with this clone of the kit in place of the pinned commit. What the panel's files say stays: `npm ci` puts the pinned one
 *  back. */
export function link(dir) {
  const pack = json(join(dir, "package.json")), lock = json(join(dir, "package-lock.json")), tmp = mkdtempSync(join(dir, ".link-"));
  try {
    delete pack.dependencies["jtx-panel-kit"];
    delete lock.packages[""].dependencies["jtx-panel-kit"];
    delete lock.packages["node_modules/jtx-panel-kit"];
    write(join(tmp, "package.json"), pack);
    write(join(tmp, "package-lock.json"), lock);
    execFileSync("npm", ["ci", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: tmp, stdio: ["ignore", "ignore", "inherit"] });
    rmSync(join(dir, "node_modules"), { recursive: true, force: true });
    renameSync(join(tmp, "node_modules"), join(dir, "node_modules"));
    symlinkSync(KIT, join(dir, "node_modules/jtx-panel-kit"));
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
