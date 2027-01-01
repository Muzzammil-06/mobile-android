/* Android/iOS: keep the journal in real files. The WebView's localStorage is written
   to disk late, so a killed app can lose everything saved in it.
   Offers the same getData/setData contract the desktop app uses (Neutralino.storage). */
(() => {
  const C = window.Capacitor;
  if (!C || !C.isNativePlatform() || !C.Plugins.Filesystem) return;
  const FS = C.Plugins.Filesystem, DIR = "DATA", ROOT = "journal";
  const ready = FS.mkdir({ path: ROOT, directory: DIR, recursive: true }).catch(() => {});
  const list = async () => { await ready; return (await FS.readdir({ path: ROOT, directory: DIR })).files.map(f => f.name); };
  window.RJ_STORE = {
    async getData(key) {
      if (!(await list()).includes(key + ".json")) throw { code: "NE_ST_NOSTKEX" };
      return (await FS.readFile({ path: ROOT + "/" + key + ".json", directory: DIR, encoding: "utf8" })).data;
    },
    async setData(key, value) {
      await ready;
      const path = ROOT + "/" + key + ".json";
      await FS.writeFile({ path: path + ".tmp", directory: DIR, encoding: "utf8", data: String(value) });
      await FS.rename({ from: path + ".tmp", to: path, directory: DIR, toDirectory: DIR });
    }
  };
})();
