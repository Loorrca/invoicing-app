// Remplace le module Node "fs" (et "node:fs") pour le code de electron/ quand
// il tourne sur le telephone : memes fonctions synchrones, appuyees sur la
// copie en memoire de plateforme/stockage.js (recopiee sur le disque en
// arriere-plan). Seules les fonctions utilisees par l'application et par ses
// dependances (adm-zip pour la sauvegarde, SheetJS pour les releves) sont
// fournies.

import { Buffer } from "buffer";
import * as stockage from "../src/plateforme/stockage.js";

function encodageDe(options) {
  if (typeof options === "string") return options;
  if (options && typeof options === "object") return options.encoding || null;
  return null;
}

function versSortie(contenu, encodage) {
  if (encodage) {
    if (encodage === "utf-8" || encodage === "utf8") return stockage.enTexte(contenu);
    return Buffer.from(stockage.enOctets(contenu)).toString(encodage);
  }
  return Buffer.from(stockage.enOctets(contenu));
}

function versStockage(donnees, encodage) {
  if (typeof donnees === "string") {
    if (!encodage || encodage === "utf-8" || encodage === "utf8") return donnees;
    return new Uint8Array(Buffer.from(donnees, encodage));
  }
  return stockage.enOctets(donnees);
}

export class Stats {
  constructor(infos) {
    this._fichier = infos.estFichier;
    this.size = infos.taille;
    this.mtimeMs = infos.mtimeMs;
    this.mtime = new Date(infos.mtimeMs);
    this.ctime = this.mtime;
    this.birthtime = this.mtime;
    this.atime = this.mtime;
    this.mode = infos.estFichier ? 0o100666 : 0o40777;
  }
  isFile() {
    return this._fichier;
  }
  isDirectory() {
    return !this._fichier;
  }
  isSymbolicLink() {
    return false;
  }
}

class Dirent {
  constructor(nom, estFichier) {
    this.name = nom;
    this._fichier = estFichier;
  }
  isFile() {
    return this._fichier;
  }
  isDirectory() {
    return !this._fichier;
  }
  isSymbolicLink() {
    return false;
  }
}

export function existsSync(p) {
  try {
    return stockage.existe(String(p));
  } catch {
    return false;
  }
}

export function statSync(p, options) {
  try {
    return new Stats(stockage.infos(String(p)));
  } catch (err) {
    if (options && options.throwIfNoEntry === false) return undefined;
    throw err;
  }
}

export const lstatSync = statSync;

export function realpathSync(p) {
  const c = stockage.normaliser(String(p));
  stockage.infos(c); // leve ENOENT si absent, comme Node
  return c;
}
realpathSync.native = realpathSync;

export function readFileSync(p, options) {
  if (typeof p === "number") return versSortie(descripteurs.get(p)?.contenu || new Uint8Array(0), encodageDe(options));
  return versSortie(stockage.lire(String(p)), encodageDe(options));
}

export function writeFileSync(p, donnees, options) {
  const encodage = encodageDe(options);
  const drapeau = options && typeof options === "object" ? options.flag : null;
  if (drapeau === "a" && stockage.existe(String(p))) {
    const avant = stockage.enOctets(stockage.lire(String(p)));
    const ajout = stockage.enOctets(versStockage(donnees, encodage));
    const tout = new Uint8Array(avant.length + ajout.length);
    tout.set(avant, 0);
    tout.set(ajout, avant.length);
    stockage.ecrire(String(p), tout);
    return;
  }
  stockage.ecrire(String(p), versStockage(donnees, encodage));
}

export function appendFileSync(p, donnees, options) {
  writeFileSync(p, donnees, { ...(typeof options === "object" ? options : { encoding: options }), flag: "a" });
}

export function renameSync(de, vers) {
  stockage.renommer(String(de), String(vers));
}

export function unlinkSync(p) {
  stockage.supprimer(String(p));
}

export function rmSync(p, options) {
  const c = String(p);
  if (!stockage.existe(c)) {
    if (options && options.force) return;
    stockage.supprimer(c); // leve ENOENT
  }
  const infos = stockage.infos(c);
  if (infos.estFichier) {
    stockage.supprimer(c);
    return;
  }
  for (const e of stockage.listerDossier(c)) rmSync(`${stockage.normaliser(c)}/${e.nom}`, options);
}

export function copyFileSync(de, vers) {
  stockage.ecrire(String(vers), stockage.enOctets(stockage.lire(String(de))).slice());
}

export function mkdirSync(p, options) {
  const recursif = !!(options && typeof options === "object" && options.recursive);
  return stockage.creerDossier(String(p), recursif);
}

export function readdirSync(p, options) {
  const entrees = stockage
    .listerDossier(String(p))
    .sort((a, b) => (a.nom < b.nom ? -1 : a.nom > b.nom ? 1 : 0));
  if (options && typeof options === "object" && options.withFileTypes) {
    return entrees.map((e) => new Dirent(e.nom, e.estFichier));
  }
  return entrees.map((e) => e.nom);
}

export function chmodSync() {}

export function accessSync(p) {
  stockage.infos(String(p));
}

// Descripteurs de fichiers (utilises par adm-zip pour ecrire l'archive de
// sauvegarde : openSync/writeSync/closeSync).
const descripteurs = new Map();
let prochainDescripteur = 100;

export function openSync(p, drapeaux = "r") {
  const chemin = String(p);
  const fd = prochainDescripteur++;
  if (String(drapeaux).startsWith("r")) {
    descripteurs.set(fd, { chemin, contenu: stockage.enOctets(stockage.lire(chemin)), lecture: true });
  } else {
    stockage.ecrire(chemin, new Uint8Array(0)); // cree/vide le fichier tout de suite, comme Node
    descripteurs.set(fd, { chemin, contenu: new Uint8Array(0), lecture: false });
  }
  return fd;
}

export function writeSync(fd, tampon, decalage = 0, longueur, position) {
  const d = descripteurs.get(fd);
  if (!d) throw new Error("EBADF: bad file descriptor, write");
  const source = typeof tampon === "string" ? stockage.enOctets(tampon) : stockage.enOctets(tampon);
  const lon = typeof tampon === "string" ? source.length : longueur ?? source.length - decalage;
  const morceau = typeof tampon === "string" ? source : source.subarray(decalage, decalage + lon);
  const pos = typeof position === "number" ? position : d.contenu.length;
  const taille = Math.max(d.contenu.length, pos + morceau.length);
  const nouveau = new Uint8Array(taille);
  nouveau.set(d.contenu, 0);
  nouveau.set(morceau, pos);
  d.contenu = nouveau;
  return morceau.length;
}

export function readSync(fd, tampon, decalage, longueur, position) {
  const d = descripteurs.get(fd);
  if (!d) throw new Error("EBADF: bad file descriptor, read");
  const pos = typeof position === "number" ? position : 0;
  const morceau = d.contenu.subarray(pos, pos + longueur);
  tampon.set(morceau, decalage);
  return morceau.length;
}

export function fstatSync(fd) {
  const d = descripteurs.get(fd);
  return new Stats({ estFichier: true, taille: d ? d.contenu.length : 0, mtimeMs: Date.now() });
}

export function closeSync(fd) {
  const d = descripteurs.get(fd);
  descripteurs.delete(fd);
  if (d && !d.lecture) stockage.ecrire(d.chemin, d.contenu);
}

// Versions a callback (adm-zip les reference, l'application n'utilise que les
// versions synchrones ci-dessus).
function versCallback(fn) {
  return (...args) => {
    const cb = typeof args[args.length - 1] === "function" ? args.pop() : null;
    try {
      const r = fn(...args);
      if (cb) setTimeout(() => cb(null, r), 0);
    } catch (err) {
      if (cb) setTimeout(() => cb(err), 0);
    }
  };
}

export const stat = versCallback(statSync);
export const lstat = versCallback(lstatSync);
export const readFile = versCallback(readFileSync);
export const writeFile = versCallback(writeFileSync);
export const readdir = versCallback(readdirSync);
export const mkdir = versCallback(mkdirSync);
export const unlink = versCallback(unlinkSync);
export const open = versCallback(openSync);
export const write = versCallback(writeSync);
export const close = versCallback(closeSync);
export const chmod = versCallback(chmodSync);
export const realpath = versCallback(realpathSync);
export const exists = (p, cb) => setTimeout(() => cb(existsSync(p)), 0);

export const promises = {
  readFile: async (...a) => readFileSync(...a),
  writeFile: async (...a) => writeFileSync(...a),
  stat: async (...a) => statSync(...a),
  readdir: async (...a) => readdirSync(...a),
  mkdir: async (...a) => mkdirSync(...a),
  unlink: async (...a) => unlinkSync(...a),
  rename: async (...a) => renameSync(...a),
};

export const constants = { F_OK: 0, R_OK: 4, W_OK: 2, X_OK: 1 };

const fs = {
  Stats,
  existsSync,
  statSync,
  lstatSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  appendFileSync,
  renameSync,
  unlinkSync,
  rmSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  chmodSync,
  accessSync,
  openSync,
  writeSync,
  readSync,
  fstatSync,
  closeSync,
  stat,
  lstat,
  readFile,
  writeFile,
  readdir,
  mkdir,
  unlink,
  open,
  write,
  close,
  chmod,
  realpath,
  exists,
  promises,
  constants,
};

export default fs;
