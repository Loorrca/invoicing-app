// Remplace le module "electron" sur le telephone, pour que electron/main.js et
// electron/preload.js tournent TELS QUELS dans la WebView Android :
//   - ipcMain.handle / ipcRenderer.invoke : simple appel de fonction dans la
//     meme page (avec copie des donnees, comme l'IPC d'Electron) ;
//   - app : chemins des dossiers, redemarrage ;
//   - BrowserWindow : fenetre principale = la page elle-meme ; fenetres de
//     PDF = iframe cachee + moteur PDF d'Android (voir plateforme/pdf.js) ;
//   - dialog : boites de message, choix de fichier, "Enregistrer sous" ;
//   - shell : ouvrir/partager un fichier avec les applications du telephone ;
//   - Menu : le menu "Mise a jour / Aide" de la version PC, affiche dans le
//     menu du telephone (voir plateforme/coque.js).

import { Buffer } from "buffer";
import * as stockage from "../src/plateforme/stockage.js";
import { FenetreDocument } from "../src/plateforme/pdf.js";
import { boiteMessage, choisirFichiers, avecAttente, annonce } from "../src/plateforme/interface.js";
import { ouvrirFichier, partagerFichier, imprimerPdf } from "../src/plateforme/fichiersNatifs.js";

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

const gestionnaires = new Map();

// Operations qui lisent en bloc les documents (PDF, releves) : leur contenu
// est d'abord charge en memoire (voir plateforme/stockage.js).
const CANAUX_LISANT_LES_DOCUMENTS = new Set(["backup:export", "payments:scan"]);

// Textes affiches pendant les operations longues.
const ATTENTES = {
  "invoice:generatePdf": "Creation du PDF...",
  "invoice:updateAndSave": "Creation du PDF...",
  "invoice:openPdf": "Ouverture du PDF...",
  "invoice:print": "Preparation de l'impression...",
  "bonLivraison:generatePdf": "Creation du PDF...",
  "bonLivraison:updateAndSave": "Creation du PDF...",
  "bonLivraison:openPdf": "Ouverture du PDF...",
  "bonLivraison:print": "Preparation de l'impression...",
  "devis:generatePdf": "Creation du PDF...",
  "devis:updateAndSave": "Creation du PDF...",
  "devis:openPdf": "Ouverture du PDF...",
  "devis:print": "Preparation de l'impression...",
  "backup:export": "Creation de la sauvegarde...",
  "backup:import": "Restauration...",
  "payments:scan": "Lecture des releves...",
  "comptable:exporter": "Preparation de l'envoi au comptable...",
};

export const ipcMain = {
  handle(canal, fn) {
    gestionnaires.set(canal, fn);
  },
  removeHandler(canal) {
    gestionnaires.delete(canal);
  },
  on() {},
};

function copie(valeur) {
  if (valeur === undefined) return undefined;
  return structuredClone(valeur);
}

// Fichier a proposer en partage une fois l'operation en cours terminee (ex.
// la sauvegarde ZIP : "Enregistrer sous" n'existe pas sur telephone, on
// enregistre dans l'appli puis on propose de l'envoyer/l'enregistrer ailleurs).
let fichierAPartager = null;

async function appeler(canal, args) {
  const fn = gestionnaires.get(canal);
  if (!fn) throw new Error(`No handler registered for '${canal}'`);
  if (CANAUX_LISANT_LES_DOCUMENTS.has(canal)) await stockage.chargerContenus("/Documents");
  fichierAPartager = null;
  const resultat = await fn({ sender: null }, ...copie(args));
  if (fichierAPartager && resultat && resultat.ok) {
    const { chemin, titre } = fichierAPartager;
    fichierAPartager = null;
    await partagerFichier(chemin, titre).catch((err) => annonce(`Partage impossible : ${err?.message || err}`));
  }
  return resultat;
}

export const ipcRenderer = {
  async invoke(canal, ...args) {
    try {
      const texte = ATTENTES[canal];
      const resultat = texte ? await avecAttente(texte, () => appeler(canal, args)) : await appeler(canal, args);
      return copie(resultat);
    } catch (err) {
      console.error(`Erreur IPC ${canal}`, err);
      const nom = err && err.name ? err.name : "Error";
      throw new Error(`Error invoking remote method '${canal}': ${nom}: ${err && err.message ? err.message : err}`);
    }
  },
  on() {},
  send() {},
};

export const contextBridge = {
  exposeInMainWorld(nom, objet) {
    window[nom] = objet;
  },
};

// ---------------------------------------------------------------------------
// app
// ---------------------------------------------------------------------------

const CHEMINS = {
  userData: "/userData",
  appData: "/userData",
  documents: "/Documents",
  desktop: "/Documents",
  downloads: "/Documents",
  home: "/Documents",
  temp: "/tmp",
};

let resoudrePret;
const pret = new Promise((r) => (resoudrePret = r));

export const app = {
  name: "Facturation",
  isPackaged: true,
  commandLine: { appendSwitch() {} },
  getPath(nom) {
    if (!CHEMINS[nom]) throw new Error(`Chemin inconnu : ${nom}`);
    return CHEMINS[nom];
  },
  getVersion() {
    return __APP_VERSION__;
  },
  whenReady() {
    return pret;
  },
  // Appele par plateforme (main-mobile.js) une fois le stockage charge.
  __demarrer() {
    resoudrePret();
    return pret;
  },
  on() {},
  quit() {},
  relaunch() {
    app.__relancer = true;
  },
  exit() {
    // backup:import appelle relaunch() puis exit(0) : on recharge toute
    // l'application (equivalent du redemarrage), une fois les fichiers
    // restaures bien ecrits sur le disque.
    setTimeout(async () => {
      await stockage.vider();
      window.location.reload();
    }, 300);
  },
};

// ---------------------------------------------------------------------------
// BrowserWindow
// ---------------------------------------------------------------------------

const IMPRIMANTE_ANDROID = { name: "android", displayName: "Impression Android", isDefault: true, status: 0 };
let compteurImpression = 0;

export class BrowserWindow {
  static getAllWindows() {
    return BrowserWindow._principale ? [BrowserWindow._principale] : [];
  }

  constructor(options = {}) {
    // La fenetre principale (celle qui a un "preload") est la page elle-meme.
    this.principale = !!(options.webPreferences && options.webPreferences.preload);
    if (this.principale) BrowserWindow._principale = this;
    this.options = options;
    this.fenetre = null;
    const self = this;
    this.webContents = {
      async executeJavaScript(code) {
        return self.fenetre ? self.fenetre.executer(code) : undefined;
      },
      async printToPDF() {
        if (!self.fenetre) throw new Error("Aucun document charge");
        return Buffer.from(await self.fenetre.imprimerEnPdf());
      },
      async getPrintersAsync() {
        return [IMPRIMANTE_ANDROID];
      },
      print(_options, rappel) {
        (async () => {
          const octets = await self.fenetre.imprimerEnPdf();
          const chemin = `/tmp/impression/document-${Date.now()}-${compteurImpression++}.pdf`;
          stockage.creerDossier("/tmp/impression", true);
          stockage.ecrire(chemin, octets);
          await imprimerPdf(chemin, "Facturation");
        })().then(
          () => rappel && rappel(true, ""),
          (err) => rappel && rappel(false, String(err?.message || err))
        );
      },
      on() {},
      once() {},
    };
  }

  async loadURL(url) {
    if (this.principale) return;
    if (!this.fenetre) this.fenetre = new FenetreDocument({ width: this.options.width, height: this.options.height });
    await this.fenetre.charger(url);
  }

  once() {}
  on() {}
  show() {}
  maximize() {}
  focus() {}
  isDestroyed() {
    return !this.fenetre && !this.principale;
  }
  destroy() {
    if (this.fenetre) this.fenetre.detruire();
    this.fenetre = null;
  }
}

// ---------------------------------------------------------------------------
// dialog
// ---------------------------------------------------------------------------

function nomSur(nom) {
  return String(nom || "fichier").replace(/[\\/:*?"<>|]+/g, "_");
}

export const dialog = {
  showMessageBox(_fenetre, options) {
    return boiteMessage(options || _fenetre || {});
  },
  showErrorBox(titre, contenu) {
    return boiteMessage({ title: titre, message: contenu });
  },

  // Choix d'un fichier sur le telephone : il est copie dans /tmp (memoire) et
  // son chemin est rendu a l'appelant, qui le lit avec fs comme sur PC.
  async showOpenDialog(_fenetre, options = {}) {
    const fichiers = await choisirFichiers({ multiple: (options.properties || []).includes("multiSelections") });
    if (!fichiers.length) return { canceled: true, filePaths: [] };
    const filePaths = [];
    stockage.creerDossier("/tmp/import", true);
    for (const f of fichiers) {
      const chemin = `/tmp/import/${Date.now()}-${nomSur(f.name)}`;
      stockage.ecrire(chemin, new Uint8Array(await f.arrayBuffer()));
      filePaths.push(chemin);
    }
    return { canceled: false, filePaths };
  },

  // "Enregistrer sous" : enregistre dans Facturation/Exports de l'appli, puis
  // propose de partager le fichier une fois cree (voir appeler()).
  async showSaveDialog(_fenetre, options = {}) {
    const dossier = "/Documents/Facturation/Exports";
    stockage.creerDossier(dossier, true);
    const nom = nomSur(String(options.defaultPath || "fichier").split(/[\\/]/).pop());
    const chemin = `${dossier}/${nom}`;
    fichierAPartager = { chemin, titre: options.title || nom };
    return { canceled: false, filePath: chemin };
  },
};

// ---------------------------------------------------------------------------
// shell
// ---------------------------------------------------------------------------

export const shell = {
  async openPath(chemin) {
    let infos;
    try {
      infos = stockage.infos(chemin);
    } catch {
      return `Fichier introuvable : ${chemin}`;
    }
    if (infos.estFichier) return ouvrirFichier(chemin);
    // Un dossier (dossier des releves bancaires) : sur telephone, "ouvrir le
    // dossier" = y ajouter des fichiers choisis sur le telephone.
    const { response } = await boiteMessage({
      title: "Dossier des releves",
      message: "Ajouter des releves (PDF ou Excel de la banque) a ce dossier ?",
      detail: "Choisissez les fichiers telecharges depuis BIATNET sur ce telephone, puis relancez l'analyse.",
      buttons: ["Annuler", "Choisir les fichiers"],
      defaultId: 1,
      cancelId: 0,
    });
    if (response !== 1) return "";
    const fichiers = await choisirFichiers({ multiple: true });
    for (const f of fichiers) {
      stockage.ecrire(`${stockage.normaliser(chemin)}/${nomSur(f.name)}`, new Uint8Array(await f.arrayBuffer()));
    }
    if (fichiers.length) annonce(`${fichiers.length} fichier(s) ajoute(s) au dossier des releves.`);
    return "";
  },
  showItemInFolder(chemin) {
    partagerFichier(chemin).catch((err) => annonce(`Partage impossible : ${err?.message || err}`));
  },
  openExternal(url) {
    window.open(url, "_blank");
    return Promise.resolve();
  },
};

// ---------------------------------------------------------------------------
// Menu (repris dans le menu du telephone, voir plateforme/coque.js)
// ---------------------------------------------------------------------------

let menuApplication = [];
export const Menu = {
  buildFromTemplate(modele) {
    return modele;
  },
  setApplicationMenu(menu) {
    menuApplication = menu || [];
  },
};
export function __menuApplication() {
  return menuApplication;
}

export const protocol = { registerSchemesAsPrivileged() {}, handle() {} };
export const net = { fetch: (...a) => globalThis.fetch(...a) };

export default { ipcMain, ipcRenderer, contextBridge, app, BrowserWindow, dialog, shell, Menu, protocol, net };
