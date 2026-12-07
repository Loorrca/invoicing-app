// Systeme de fichiers de la version telephone.
//
// Tout le code "serveur" de l'application (electron/*.js : factures, clients,
// sauvegarde, synchronisation Drive...) est ecrit pour Node.js et lit/ecrit
// ses fichiers JSON de maniere SYNCHRONE (fs.readFileSync, fs.writeFileSync,
// fs.renameSync...). Sur Android, le seul acces disque disponible depuis la
// WebView (plugin @capacitor/filesystem) est ASYNCHRONE.
//
// Pour faire tourner ce code tel quel, sans le reecrire, ce module garde une
// copie en memoire de l'arborescence de l'application :
//   - au demarrage, `initialiser()` lit le disque et remplit la memoire
//     (contenu complet des fichiers de donnees ; seulement la liste des
//     fichiers pour les documents - PDF, releves - charges a la demande) ;
//   - ensuite, toutes les lectures/ecritures synchrones (voir shims/fs.js) se
//     font en memoire, instantanement ;
//   - chaque modification est recopiee sur le disque en arriere-plan, dans
//     l'ordre, par `vider()` (appelee automatiquement).
//
// Chemins "virtuels" (ceux que voit le code de l'application) :
//   /userData/...   -> donnees de l'appli (companies.json, invoices.json...)
//   /Documents/...  -> dossier Facturation (PDF, releves, TEJ, sauvegardes)
//   /tmp/...        -> fichiers temporaires (jamais recharges au demarrage)

const RACINES = [
  { virtuel: "/userData", dossier: "DATA", sousDossier: "userData", chargerContenu: true },
  { virtuel: "/Documents", dossier: "DATA", sousDossier: "Documents", chargerContenu: false },
  { virtuel: "/tmp", dossier: "CACHE", sousDossier: "tmp", chargerContenu: false, temporaire: true },
];

// Extensions toujours ecrites/relues en texte UTF-8 sur le disque (le reste
// est ecrit en binaire, encode en base64 pour traverser le pont natif).
const EXTENSIONS_TEXTE = new Set(["json", "xml", "csv", "txt", "html", "tmp"]);

const encodeur = new TextEncoder();
const decodeur = new TextDecoder("utf-8");

// chemin -> { contenu: string | Uint8Array | null (pas encore charge), taille, mtimeMs }
const fichiers = new Map();
const dossiers = new Set(["/"]);
// chemin -> "ecrire" | "supprimer" | "dossier" : ce qui reste a recopier sur le disque
const enAttente = new Map();

let adaptateur = null;
let viderEnCours = null;
let relancerVider = false;

export function normaliser(chemin) {
  const brut = String(chemin || "").replace(/\\/g, "/");
  const parties = [];
  for (const p of brut.split("/")) {
    if (!p || p === ".") continue;
    if (p === "..") parties.pop();
    else parties.push(p);
  }
  return "/" + parties.join("/");
}

function parent(chemin) {
  const i = chemin.lastIndexOf("/");
  return i <= 0 ? "/" : chemin.slice(0, i);
}

function racineDe(chemin) {
  return RACINES.find((r) => chemin === r.virtuel || chemin.startsWith(r.virtuel + "/")) || null;
}

function estTexte(chemin) {
  const ext = chemin.split(".").pop().toLowerCase();
  return EXTENSIONS_TEXTE.has(ext);
}

function ajouterDossiersParents(chemin) {
  let p = parent(chemin);
  while (!dossiers.has(p)) {
    dossiers.add(p);
    p = parent(p);
  }
}

export function enOctets(contenu) {
  if (contenu == null) return new Uint8Array(0);
  if (typeof contenu === "string") return encodeur.encode(contenu);
  if (contenu instanceof Uint8Array) return contenu;
  if (contenu instanceof ArrayBuffer) return new Uint8Array(contenu);
  if (ArrayBuffer.isView(contenu)) return new Uint8Array(contenu.buffer, contenu.byteOffset, contenu.byteLength);
  return encodeur.encode(String(contenu));
}

export function enTexte(contenu) {
  if (typeof contenu === "string") return contenu;
  return decodeur.decode(enOctets(contenu));
}

export function base64VersOctets(b64) {
  const binaire = atob(String(b64 || "").replace(/^data:[^,]*,/, ""));
  const octets = new Uint8Array(binaire.length);
  for (let i = 0; i < binaire.length; i++) octets[i] = binaire.charCodeAt(i);
  return octets;
}

export function octetsVersBase64(octets) {
  let binaire = "";
  const pas = 0x8000;
  for (let i = 0; i < octets.length; i += pas) {
    binaire += String.fromCharCode.apply(null, octets.subarray(i, i + pas));
  }
  return btoa(binaire);
}

function erreur(code, message, chemin, syscall) {
  const e = new Error(`${code}: ${message}, ${syscall} '${chemin}'`);
  e.code = code;
  e.errno = code === "ENOENT" ? -2 : -1;
  e.path = chemin;
  e.syscall = syscall;
  return e;
}

// ---------------------------------------------------------------------------
// Demarrage
// ---------------------------------------------------------------------------

export async function initialiser(adapt) {
  adaptateur = adapt;
  for (const racine of RACINES) {
    dossiers.add(racine.virtuel);
    if (racine.temporaire) {
      await adaptateur.supprimerDossier(racine).catch(() => {});
      continue;
    }
    const entrees = await adaptateur.lister(racine).catch(() => []);
    for (const e of entrees) {
      const chemin = normaliser(racine.virtuel + "/" + e.relatif);
      if (e.type === "directory") {
        dossiers.add(chemin);
        ajouterDossiersParents(chemin);
        continue;
      }
      ajouterDossiersParents(chemin);
      fichiers.set(chemin, { contenu: null, taille: e.taille || 0, mtimeMs: e.mtimeMs || Date.now() });
    }
    if (racine.chargerContenu) await chargerContenus(racine.virtuel);
  }
}

// Charge (une fois) le contenu des fichiers sous `prefixe` qui ne sont encore
// connus que par leur nom : appele avant les operations qui lisent les
// documents en bloc (sauvegarde, lecture des releves bancaires...).
export async function chargerContenus(prefixe = "/") {
  const base = normaliser(prefixe);
  for (const [chemin, f] of fichiers) {
    if (f.contenu !== null) continue;
    if (!(chemin === base || chemin.startsWith(base === "/" ? "/" : base + "/"))) continue;
    const racine = racineDe(chemin);
    if (!racine) continue;
    const relatif = chemin.slice(racine.virtuel.length + 1);
    try {
      if (estTexte(chemin)) {
        f.contenu = await adaptateur.lireTexte(racine, relatif);
      } else {
        f.contenu = await adaptateur.lireBinaire(racine, relatif);
      }
      f.taille = enOctets(f.contenu).length;
    } catch (err) {
      console.error("Lecture impossible :", chemin, err);
      f.contenu = new Uint8Array(0);
    }
  }
}

// ---------------------------------------------------------------------------
// Recopie sur le disque (en arriere-plan, dans l'ordre)
// ---------------------------------------------------------------------------

function marquer(chemin, action) {
  if (!racineDe(chemin)) return;
  enAttente.delete(chemin); // garde l'ordre : la derniere action passe en dernier
  enAttente.set(chemin, action);
  planifierVider();
}

function planifierVider() {
  if (viderEnCours) {
    relancerVider = true;
    return;
  }
  viderEnCours = Promise.resolve().then(boucleVider);
}

async function boucleVider() {
  try {
    do {
      relancerVider = false;
      while (enAttente.size > 0) {
        const [chemin, action] = enAttente.entries().next().value;
        enAttente.delete(chemin);
        await appliquerSurDisque(chemin, action);
      }
    } while (relancerVider);
  } finally {
    viderEnCours = null;
    if (enAttente.size > 0) planifierVider();
  }
}

async function appliquerSurDisque(chemin, action) {
  const racine = racineDe(chemin);
  if (!racine || !adaptateur) return;
  const relatif = chemin.slice(racine.virtuel.length + 1);
  try {
    if (action === "supprimer") {
      await adaptateur.supprimer(racine, relatif);
    } else if (action === "dossier") {
      if (dossiers.has(chemin)) await adaptateur.creerDossier(racine, relatif);
    } else {
      const f = fichiers.get(chemin);
      if (!f || f.contenu === null) return;
      if (estTexte(chemin)) await adaptateur.ecrireTexte(racine, relatif, enTexte(f.contenu));
      else await adaptateur.ecrireBinaire(racine, relatif, enOctets(f.contenu));
    }
  } catch (err) {
    console.error(`Ecriture disque impossible (${action}) :`, chemin, err);
  }
}

// Attend que tout ce qui a ete modifie en memoire soit bien sur le disque
// (avant d'ouvrir un fichier avec une autre application, de recharger
// l'interface, de passer en arriere-plan...).
export async function vider() {
  while (viderEnCours || enAttente.size > 0) {
    if (!viderEnCours) planifierVider();
    await viderEnCours;
  }
}

// Chemin natif (file://...) d'un fichier, pour l'ouvrir/le partager/l'imprimer
// avec une autre application Android. Vide d'abord la file d'ecriture.
export async function uriNative(chemin) {
  const c = normaliser(chemin);
  const racine = racineDe(c);
  if (!racine) throw new Error(`Chemin hors des dossiers de l'application : ${c}`);
  await vider();
  return adaptateur.uri(racine, c.slice(racine.virtuel.length + 1));
}

// ---------------------------------------------------------------------------
// API synchrone utilisee par shims/fs.js
// ---------------------------------------------------------------------------

export function existe(chemin) {
  const c = normaliser(chemin);
  return fichiers.has(c) || dossiers.has(c);
}

export function infos(chemin) {
  const c = normaliser(chemin);
  if (fichiers.has(c)) {
    const f = fichiers.get(c);
    return { estFichier: true, taille: f.contenu === null ? f.taille : enOctets(f.contenu).length, mtimeMs: f.mtimeMs };
  }
  if (dossiers.has(c)) return { estFichier: false, taille: 0, mtimeMs: Date.now() };
  throw erreur("ENOENT", "no such file or directory", c, "stat");
}

export function lire(chemin) {
  const c = normaliser(chemin);
  const f = fichiers.get(c);
  if (!f) {
    if (dossiers.has(c)) throw erreur("EISDIR", "illegal operation on a directory", c, "read");
    throw erreur("ENOENT", "no such file or directory", c, "open");
  }
  if (f.contenu === null) {
    throw new Error(`Fichier pas encore charge en memoire : ${c} (voir chargerContenus)`);
  }
  return f.contenu;
}

export function ecrire(chemin, contenu) {
  const c = normaliser(chemin);
  if (dossiers.has(c)) throw erreur("EISDIR", "illegal operation on a directory", c, "open");
  if (!dossiers.has(parent(c))) throw erreur("ENOENT", "no such file or directory", c, "open");
  const valeur = typeof contenu === "string" ? contenu : enOctets(contenu).slice();
  fichiers.set(c, { contenu: valeur, taille: enOctets(valeur).length, mtimeMs: Date.now() });
  marquer(c, "ecrire");
}

export function renommer(de, vers) {
  const a = normaliser(de);
  const b = normaliser(vers);
  if (a === b) return;
  const f = fichiers.get(a);
  if (f) {
    if (!dossiers.has(parent(b))) throw erreur("ENOENT", "no such file or directory", b, "rename");
    fichiers.delete(a);
    fichiers.set(b, { ...f, mtimeMs: Date.now() });
    marquer(a, "supprimer");
    marquer(b, "ecrire");
    return;
  }
  if (dossiers.has(a)) {
    // Renommage d'un dossier entier (jamais fait par l'application, mais gere
    // pour etre complet) : deplace chaque fichier un par un.
    for (const chemin of [...fichiers.keys()]) {
      if (chemin.startsWith(a + "/")) renommerFichierInterne(chemin, b + chemin.slice(a.length));
    }
    for (const d of [...dossiers]) {
      if (d === a || d.startsWith(a + "/")) {
        dossiers.delete(d);
        dossiers.add(b + d.slice(a.length));
      }
    }
    return;
  }
  throw erreur("ENOENT", "no such file or directory", a, "rename");
}

function renommerFichierInterne(a, b) {
  const f = fichiers.get(a);
  fichiers.delete(a);
  ajouterDossiersParents(b);
  fichiers.set(b, f);
  marquer(a, "supprimer");
  marquer(b, "ecrire");
}

export function supprimer(chemin) {
  const c = normaliser(chemin);
  if (!fichiers.has(c)) {
    if (dossiers.has(c)) throw erreur("EISDIR", "illegal operation on a directory", c, "unlink");
    throw erreur("ENOENT", "no such file or directory", c, "unlink");
  }
  fichiers.delete(c);
  marquer(c, "supprimer");
}

export function creerDossier(chemin, recursif) {
  const c = normaliser(chemin);
  if (dossiers.has(c)) {
    if (recursif) return undefined;
    throw erreur("EEXIST", "file already exists", c, "mkdir");
  }
  if (fichiers.has(c)) throw erreur("EEXIST", "file already exists", c, "mkdir");
  if (!dossiers.has(parent(c))) {
    if (!recursif) throw erreur("ENOENT", "no such file or directory", c, "mkdir");
    creerDossier(parent(c), true);
  }
  dossiers.add(c);
  marquer(c, "dossier");
  return c;
}

export function listerDossier(chemin) {
  const c = normaliser(chemin);
  if (!dossiers.has(c)) {
    if (fichiers.has(c)) throw erreur("ENOTDIR", "not a directory", c, "scandir");
    throw erreur("ENOENT", "no such file or directory", c, "scandir");
  }
  const prefixe = c === "/" ? "/" : c + "/";
  const noms = new Map();
  for (const f of fichiers.keys()) {
    if (f.startsWith(prefixe) && !f.slice(prefixe.length).includes("/")) noms.set(f.slice(prefixe.length), true);
  }
  for (const d of dossiers) {
    if (d !== c && d.startsWith(prefixe) && !d.slice(prefixe.length).includes("/")) noms.set(d.slice(prefixe.length), false);
  }
  return [...noms.entries()].map(([nom, estFichier]) => ({ nom, estFichier }));
}

// Pour les tests et le diagnostic.
export function _etat() {
  return { fichiers, dossiers, enAttente };
}
