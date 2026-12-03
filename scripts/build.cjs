const esbuild = require("esbuild");
esbuild.buildSync({
  absWorkingDir: require("node:path").resolve(__dirname,".."),
  loader: {".woff2":"file",".woff":"file",".png":"file"},
  assetNames:"fonts/[name]-[hash]",
  entryPoints: ["public/src/app.js"],
  bundle: true,
  format: "esm",
  target: ["chrome110"],
  outfile: "public/app.js",
  minify: true,
  legalComments: "linked",
});
console.log("画面のビルド完了");
esbuild.buildSync({
  absWorkingDir: require("node:path").resolve(__dirname,".."),
  entryPoints:["public/src/sheet-reader.js"],bundle:true,format:"esm",
  target:["chrome110"],outfile:"public/sheet-reader.js",minify:true,legalComments:"linked",
});
// Fixed asset names need a new revision so browser caches cannot retain old UI.
const fs = require("node:fs");
const path = require("node:path");
const publicRoot = path.resolve(__dirname, "../public");
const revision = Date.now().toString(36);
for (const name of ["index", "admin", "monitor", "display"]) {
  const filename = path.join(publicRoot, name + ".html");
  const html = fs.readFileSync(filename, "utf8").replace(/((?:src|href)="\/(?:app\.js|app\.css|style\.css))(?:\?[^\"]*)?"/g, "$1?v=" + revision + '"');
  fs.writeFileSync(filename, html);
}
const stylesheet = path.join(publicRoot, "style.css");
fs.writeFileSync(stylesheet, fs.readFileSync(stylesheet, "utf8").replace(/(\.\/css\/[a-z-]+\.css)(?:\?v=[^\"]*)?/g, "$1?v=" + revision));
