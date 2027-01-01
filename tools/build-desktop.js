/* Makes the desktop app's single file from the same source as the phone app.
   Usage: node tools/build-desktop.js ../reading-journal
   Writes app.html there. update-manifest.json is left alone: raising its version is what
   sends the update to installed copies. */
const fs = require("fs"), path = require("path");
const www = path.join(__dirname, "..", "www"), out = process.argv[2];
if (!out || !fs.existsSync(path.join(out, "update-manifest.json"))) { console.error("Give the folder of the desktop repository."); process.exit(1); }
const ANDROID_ONLY = ["mobile-storage.js", "mobile-reader.js"];
const read = f => fs.readFileSync(path.join(www, f), "utf8").replace(/\r\n/g, "\n");
const html = read("index.html").replace(/^<script src="(mobile-[\w-]+\.js)"><\/script>\n/gm, (_, f) =>
  ANDROID_ONLY.includes(f) ? "" : "<script>\n" + read(f).replace(/<\/script/gi, "<\\/script") + "</script>\n");
if (/<script src=/.test(html)) throw new Error("A script was not built in");
fs.writeFileSync(path.join(out, "app.html"), html);
console.log("app.html", /APP_VERSION = "([^"]+)"/.exec(html)[1], html.length, "characters");
