// Remplace electron-updater sur le telephone (bouton "Mise a jour" du menu) :
// meme deroulement que sur PC (voir configurerAutoUpdater dans
// electron/main.js), mais la nouvelle version est le fichier .apk attache a
// la derniere Release GitHub du depot, installe par l'installeur d'Android.

import { Capacitor } from "@capacitor/core";
import { Filesystem, Directory } from "@capacitor/filesystem";
import { ouvrirCheminNatif } from "../src/plateforme/fichiersNatifs.js";

const DEPOT = "Loorrca/invoicing-app";

function comparerVersions(a, b) {
  const pa = String(a).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/, "").split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

class MiseAJour {
  constructor() {
    this.autoDownload = true;
    this.autoInstallOnAppQuit = false;
    this._ecouteurs = {};
    this._apk = null;
    this._page = null;
  }

  on(evenement, fn) {
    (this._ecouteurs[evenement] ||= []).push(fn);
    return this;
  }

  _emettre(evenement, ...args) {
    for (const fn of this._ecouteurs[evenement] || []) fn(...args);
  }

  async checkForUpdates() {
    try {
      const res = await globalThis.fetch(`https://api.github.com/repos/${DEPOT}/releases/latest`, {
        headers: { Accept: "application/vnd.github+json" },
      });
      if (!res.ok) throw new Error(`GitHub a repondu ${res.status}`);
      const release = await res.json();
      const version = String(release.tag_name || "").replace(/^v/, "");
      const apk = (release.assets || []).find((a) => /\.apk$/i.test(a.name));
      if (!version || !apk || comparerVersions(version, __APP_VERSION__) <= 0) {
        this._emettre("update-not-available", { version: __APP_VERSION__ });
        return null;
      }
      const info = { version, releaseName: release.name, releaseDate: release.published_at };
      this._page = release.html_url;
      this._emettre("update-available", info);
      if (!Capacitor.isNativePlatform()) throw new Error("Installation possible uniquement sur le telephone.");
      // A la racine du dossier prive de l'application (le meme que les PDF,
      // que les autres applications savent deja ouvrir) : le telechargement
      // natif ne cree pas les sous-dossiers manquants.
      const chemin = "facturation-mise-a-jour.apk";
      await Filesystem.deleteFile({ directory: Directory.Data, path: chemin }).catch(() => {});
      const resultat = await Filesystem.downloadFile({
        url: apk.browser_download_url,
        directory: Directory.Data,
        path: chemin,
      });
      this._apk = resultat.path || (await Filesystem.getUri({ directory: Directory.Data, path: chemin })).uri;
      this._emettre("update-downloaded", info);
      return { updateInfo: info };
    } catch (err) {
      this._emettre("error", err);
      throw err;
    }
  }

  quitAndInstall() {
    if (!this._apk) return;
    ouvrirCheminNatif(this._apk).catch(() => {
      // Installeur d'Android impossible a lancer depuis l'application : on
      // ouvre la page de la version dans le navigateur, d'ou l'APK peut etre
      // telecharge et installe a la main.
      if (this._page) window.open(this._page, "_system");
    });
  }
}

export const autoUpdater = new MiseAJour();
export default { autoUpdater };
