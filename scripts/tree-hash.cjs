// Content hash of a directory tree, ignoring VCS metadata (.git), so a fresh clone and a vendored copy compare equal.
// Usage: node scripts/tree-hash.cjs <dir> [<dir> ...]   -> one JSON line per dir: {dir, files, sha256}
// Algorithm: sorted "relative/path sha256(file)" lines joined by "\n", then sha256 of that text.
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
    if (e.name === ".git") return [];
    const p = path.join(d, e.name);
    return e.isDirectory() ? walk(p) : [p];
  });
}

function treeHash(dir) {
  const lines = walk(dir)
    .map((f) => path.relative(dir, f).split(path.sep).join("/"))
    .sort()
    .map((r) => r + " " + crypto.createHash("sha256").update(fs.readFileSync(path.join(dir, r))).digest("hex"));
  return { files: lines.length, sha256: crypto.createHash("sha256").update(lines.join("\n")).digest("hex") };
}

for (const d of process.argv.slice(2)) console.log(JSON.stringify({ dir: d, ...treeHash(d) }));
module.exports = { treeHash };
