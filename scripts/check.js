// Checks that versioning.json and the connectors fit together, so an app never fetches one it then refuses. Given an older commit, it also checks that a connector whose code changed since then has a higher version.

const { execFileSync } = require("child_process");
const { createHash } = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const root = path.join(__dirname, "..");
const folders = ["comics", "novels", "mixed", "anime"];
const problems = [];

// Every folder that holds a connector, by the id it is named after.
const connectors = new Map();
for (const folder of folders) {
  const place = path.join(root, folder);
  if (!fs.existsSync(place)) continue;
  for (const id of fs.readdirSync(place)) {
    if (connectors.has(id)) problems.push(`${id} is in two folders`);
    connectors.set(id, `${folder}/${id}/index.js`);
  }
}

function newer(version, than) {
  const [a, b] = [version, than].map((text) => text.split(".").map(Number));
  const at = a.findIndex((part, i) => part !== (b[i] ?? 0));
  return at >= 0 && a[at] > (b[at] ?? 0);
}

const { sources } = JSON.parse(fs.readFileSync(path.join(root, "versioning.json"), "utf8"));
const before = new Map();
if (process.argv[2]) {
  const old = execFileSync("git", ["show", `${process.argv[2]}:versioning.json`], { cwd: root, encoding: "utf8" });
  for (const source of JSON.parse(old).sources) before.set(source.id, source);
}

const seen = new Set();
for (const { id, version, sha256 } of sources) {
  if (seen.has(id)) problems.push(`${id} is listed twice`);
  seen.add(id);
  if (!/^\d+\.\d+\.\d+$/.test(version)) problems.push(`${id} has the version ${version}, which is not like 1.0.0`);
  const file = connectors.get(id);
  if (!file || !fs.existsSync(path.join(root, file))) {
    problems.push(`${id} is listed, but its index.js is missing`);
    continue;
  }
  const code = fs.readFileSync(path.join(root, file));
  const hash = createHash("sha256").update(code).digest("hex");
  if (hash !== sha256) problems.push(`${file} does not match its sha256, which should be ${hash}`);
  try {
    new vm.Script(code.toString("utf8"), { filename: file });
  } catch (error) {
    problems.push(`${file} does not parse: ${error.message}`);
  }
  const old = before.get(id);
  if (old && old.sha256 !== hash && !newer(version, old.version)) problems.push(`${id} changed, so its version has to be higher than ${old.version}`);
}
for (const id of connectors.keys()) if (!seen.has(id)) problems.push(`${id} has a folder, but is not listed in versioning.json`);

for (const problem of problems) console.log(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
if (problems.length) process.exit(1);
console.log(`${sources.length} connectors are fine`);
