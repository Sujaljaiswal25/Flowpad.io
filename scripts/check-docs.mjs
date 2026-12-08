// Checks that the docs still match the code. Run with `pnpm docs:check`; CI runs it too.
// See "Keeping Docs Current" in CLAUDE.md.
//
// 1. Every file or folder path written in backticks in a doc exists. A bare name such as
//    `culling.ts` may live anywhere; a partial path such as `sync/conflict.ts` must match the
//    end of a real path. Fenced code blocks and spans with placeholders (<id>, *) are skipped.
// 2. Every relative Markdown link (and its #anchor) in a doc resolves.
// 3. Every LLD section (and "item" or "step" number) cited in code or docs exists in docs/LLD.md.
// 4. Every PRD requirement ID or section cited in code or docs exists in docs/PRD.md.
// 5. Every rule number cited in code or docs exists in the Rules section of CLAUDE.md.
// 6. Every task ID cited in code exists in docs/ROADMAP.md.
// 7. Nothing refers to a retired doc (RETIRED below).
//
// Skipped on purpose: URL paths (`/dev/ui`), bare extensions (`.json`), and Turborepo's managed
// block in AGENTS.md. A path that may legitimately be missing goes in OPTIONAL_PATHS.
//
// No dependencies. Uses `git ls-files`, so gitignored files (build output, generated code) are
// never matched and never scanned.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SELF = "scripts/check-docs.mjs";

const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\n")
  .map((f) => f.trim())
  .filter((f) => f && existsSync(join(root, f)));

const docs = files.filter(
  (f) => /^(CLAUDE|AGENTS|README)\.md$/.test(f) || /^docs\/.+\.md$/.test(f),
);
const sources = files.filter(
  (f) =>
    /\.(ts|tsx|js|mjs|cjs|css|yml|yaml|prisma|sql)$/.test(f) &&
    f !== SELF &&
    f !== "pnpm-lock.yaml",
);

const read = (f) => readFileSync(join(root, f), "utf8");
const problems = [];
const report = (file, line, message) => problems.push(`${file}:${line}: ${message}`);
const counts = { paths: 0, links: 0, lld: 0, prd: 0, rules: 0, tasks: 0 };

// ---------- Targets: what exists ----------

const PATH_EXT = /\.(ts|tsx|js|mjs|cjs|css|json|md|prisma|yml|yaml|sql|svg|sh)$/;
const PATH_WORD = /^[\w@.\-/()[\]]+$/;
/** Documented as optional: the code works without them. */
const OPTIONAL_PATHS = new Set(["apps/web/public/landing/hero.svg"]);
/** Docs that were merged into PRD, LLD and ROADMAP. Point to those instead. */
const RETIRED = /\b(UI-PLAN|UI-AUDIT|convergence-findings|docs\/PLAN\.md)\b/g;

function isCheckablePath(word) {
  if (!PATH_WORD.test(word) || !(PATH_EXT.test(word) || word.endsWith("/"))) return false;
  if (word.startsWith("/")) return false; // a URL path such as /dev/ui or /icons/light.svg
  if (/^\.[a-z]+$/i.test(word)) return false; // a bare extension such as .json
  return /[a-z]/i.test(word) && !word.startsWith("http");
}

function pathExists(token) {
  if (OPTIONAL_PATHS.has(token)) return true;
  const t = token.replace(/^\.\//, "");
  if (t.endsWith("/")) return files.some((f) => f.startsWith(t) || f.includes(`/${t}`));
  return files.some((f) => f === t || f.endsWith(`/${t}`));
}

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[`*_]/g, "")
    .replace(/[^\w\- ]/g, "")
    .replace(/ /g, "-");
}

function headingSlugs(text) {
  return new Set([...text.matchAll(/^#{1,6} (.+)$/gm)].map((m) => slug(m[1])));
}

/** Section number -> set of top-level numbered list items inside it ("1." at line start). */
function numberedSections(text) {
  const sections = new Map();
  let current = null;
  for (const line of text.split("\n")) {
    const heading = /^#{2,3} (\d+(?:\.\d+)?)[. ]/.exec(line);
    if (heading) {
      current = new Set();
      sections.set(heading[1], current);
      continue;
    }
    const item = /^(\d+)\. /.exec(line);
    if (item && current) current.add(item[1]);
  }
  return sections;
}

const lldText = read("docs/LLD.md");
const prdText = read("docs/PRD.md");
const roadmapText = read("docs/ROADMAP.md");
const claudeText = read("CLAUDE.md");

const lldSections = numberedSections(lldText);
const prdSections = numberedSections(prdText);
const prdIds = new Set(
  [...prdText.matchAll(/^\| ((?:AUTH|AI|EXP|ED|COL)-\d+) +\|/gm)].map((m) => m[1]),
);

const rulesBlock = claudeText.split(/^## /m).find((s) => s.startsWith("Rules")) ?? "";
const ruleIds = new Set([
  ...[...rulesBlock.matchAll(/^(\d+)\. /gm)].map((m) => m[1]),
  ...[...rulesBlock.matchAll(/^- (U\d+)\. /gm)].map((m) => m[1]),
]);

const taskIndex = roadmapText;
function taskExists(id) {
  const escaped = (s) => s.replace(/\./g, "\\.");
  const parent = id.replace(/\.\d+[a-z]?$/, "");
  return [id, parent].some((candidate) =>
    new RegExp(`(^|[^\\w.])${escaped(candidate)}(?![\\w])`, "m").test(taskIndex),
  );
}

// ---------- Citations (code and docs) ----------

const LLD_REF =
  /\bLLD (?:section )?(\d+(?:\.\d+)?)(?:,? (?:items?|steps?) (\d+(?:(?:, | and |,)\d+)*))?/g;
const PRD_ID_IN_CODE = /\bPRD ((?:AUTH|AI|EXP|ED|COL)-\d+)/g;
const PRD_ID_BARE = /\b((?:AUTH|AI|EXP|ED|COL)-\d+)\b/g;
const PRD_SECTION = /\bPRD (?:section )?(\d+(?:\.\d+)?)\b/g;
const RULE_REF = /\brules? (U?\d+(?:(?:, | and )U?\d+)*)\b/g;
const TASK_REF = /\btasks? (U?\d+(?:\.\d+)?[a-z]?)\b|\((U\d+(?:\.\d+)?)[,)]/g;

function checkCitations(file, line, text, { isDoc }) {
  for (const m of text.matchAll(RETIRED)) {
    report(
      file,
      line,
      `refers to ${m[1]}, a retired doc (now in docs/PRD.md, LLD.md or ROADMAP.md)`,
    );
  }
  for (const m of text.matchAll(LLD_REF)) {
    counts.lld++;
    const items = lldSections.get(m[1]);
    if (!items) {
      report(file, line, `cites LLD ${m[1]}, which is not a section of docs/LLD.md`);
      continue;
    }
    for (const item of m[2]?.split(/, | and |,/) ?? []) {
      if (!items.has(item))
        report(file, line, `cites LLD ${m[1]} item ${item}, which does not exist`);
    }
  }
  if (file !== "docs/PRD.md") {
    for (const m of text.matchAll(isDoc ? PRD_ID_BARE : PRD_ID_IN_CODE)) {
      counts.prd++;
      if (!prdIds.has(m[1]))
        report(file, line, `cites ${m[1]}, which is not a requirement in docs/PRD.md`);
    }
    for (const m of text.matchAll(PRD_SECTION)) {
      counts.prd++;
      if (!prdSections.has(m[1]))
        report(file, line, `cites PRD ${m[1]}, which is not a section of docs/PRD.md`);
    }
  }
  if (file !== "CLAUDE.md") {
    for (const m of text.matchAll(RULE_REF)) {
      for (const id of m[1].split(/, | and /)) {
        counts.rules++;
        if (!ruleIds.has(id))
          report(file, line, `cites rule ${id}, which is not in the Rules section of CLAUDE.md`);
      }
    }
  }
  if (!isDoc) {
    for (const m of text.matchAll(TASK_REF)) {
      const id = m[1] ?? m[2];
      counts.tasks++;
      if (!taskExists(id)) report(file, line, `cites task ${id}, which is not in docs/ROADMAP.md`);
    }
  }
}

// ---------- Docs: paths, links, citations ----------

for (const doc of docs) {
  const text = read(doc);
  const anchors = headingSlugs(text);
  let fenced = false;
  let managed = false;
  text.split("\n").forEach((raw, i) => {
    const line = i + 1;
    if (/^<!-- BEGIN:/.test(raw)) managed = true;
    if (/^<!-- END:/.test(raw)) managed = false;
    if (managed) return;
    if (/^\s*```/.test(raw)) {
      fenced = !fenced;
      return;
    }
    if (fenced) return;

    for (const span of raw.matchAll(/`([^`]+)`/g)) {
      for (const word of span[1].split(/\s+/)) {
        if (!isCheckablePath(word)) continue;
        counts.paths++;
        if (!pathExists(word))
          report(doc, line, `names \`${word}\`, but no such file or folder exists`);
      }
    }

    for (const link of raw.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = link[1];
      if (/^(https?:|mailto:)/.test(target)) continue;
      counts.links++;
      const [path, anchor] = target.split("#");
      const targetFile = path ? posix.normalize(posix.join(posix.dirname(doc), path)) : doc;
      if (!existsSync(join(root, targetFile))) {
        report(doc, line, `links to ${target}, which does not exist`);
      } else if (anchor) {
        const targetAnchors = path ? headingSlugs(read(targetFile)) : anchors;
        if (!targetAnchors.has(anchor))
          report(doc, line, `links to ${target}, but that heading does not exist`);
      }
    }

    checkCitations(doc, line, raw, { isDoc: true });
  });
}

// ---------- Code: citations ----------

for (const source of sources) {
  read(source)
    .split("\n")
    .forEach((raw, i) => checkCitations(source, i + 1, raw, { isDoc: false }));
}

// ---------- Result ----------

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\ndocs:check found ${problems.length} problem(s). Fix the doc or the reference.`);
  process.exit(1);
}
console.log(
  `docs:check OK: ${docs.length} docs; ${counts.paths} paths, ${counts.links} links, ` +
    `${counts.lld} LLD, ${counts.prd} PRD, ${counts.rules} rule and ${counts.tasks} task references.`,
);
