"use strict";
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const read = (name) => fs.readFileSync(path.join(__dirname, name), "utf8").replaceAll("\r\n", "\n");
const hash = (code) => createHash("sha256").update(code).digest("base64");
function build() {
  const inline = (name) => JSON.stringify(JSON.parse(read(name))).replaceAll("<", "\\u003c");
  const demo = inline("examples/season.json");
  const data = inline("src/zones.json");
  const css = "\n" + read("src/style.css");
  const js = [
    "\n/*",
    read("LICENSE"),
    "*/",
    "(() => {",
    '"use strict";',
    read("src/season.js"),
    read("src/weekly.js"),
    "/* UTC offset facts from the public domain IANA time zone database. */",
    "const P=createPlanner(" + data + "), W=createWeekly(P);",
    "const demo = " + demo + ";",
    read("src/app.js"),
    "})();\n",
  ].join("\n");
  if (/<\/script/i.test(js) || /<\/style/i.test(css))
    throw Error("Unexpected tag in bundled source");
  const values = { CSS: css, CSS_HASH: hash(css), JS: js, JS_HASH: hash(js) };
  const template = read("src/index.html");
  if (!template.includes("<style>@@CSS@@</style>") || !template.includes("<script>@@JS@@</script>"))
    throw Error("Unexpected content around CSP-pinned markers");
  for (const key of Object.keys(values)) {
    if (template.split("@@" + key + "@@").length !== 2)
      throw Error("Expected one marker for " + key);
  }
  return template.replace(/@@([A-Z_]+)@@/g, (_, k) => values[k]);
}
if (require.main === module) {
  const page = build();
  if (process.argv.includes("--check")) {
    if (read("index.html") !== page) throw Error("Run node build.cjs to update index.html.");
  } else fs.writeFileSync(path.join(__dirname, "index.html"), page);
}
module.exports = build;
