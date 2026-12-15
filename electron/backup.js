"use strict";

const fs = require("node:fs");
const path = require("node:path");
const AdmZip = require("adm-zip");

/**
 * Sauvegarde et restauration complete des donnees de l'application, en une
 * seule archive ZIP : les fichiers JSON de l'app (entreprises, factures, bons
 * de livraison, clients, catalogue d'articles, stock, achats, fournisseurs,
 * suivi des paiements) ET les fichiers du dossier
 * Documents/Facturation (PDF de factures, releves BIAT deposes). Pense pour
 * le pire cas : poste perdu/casse — reinstaller l'application ailleurs, puis
 * "Restaurer une sauvegarde" avec ce fichier ZIP remet tout en etat, sans
 * rien reconfigurer a la main.
 */

let userDataDir = null;
let documentsDir = null;
let metaFilePath = null;

// Tous les fichiers JSON connus a la racine du dossier de donnees de l'app.
// Une entree qui n'existe pas encore (ex. activity-imports.json avant le
// premier import CSV) est simplement ignoree.
const APP_DATA_FILES = [
  "companies.json",
  "settings.json", // tout premier format, avant le multi-entreprises — repris s'il existe encore
  "invoices.json",
  "articles.json",
  "clients.json",
  // Ajoutes le 6/12/2026 : jusque-la, une restauration depuis le ZIP perdait
  // les bons de livraison, le stock, les achats et les fournisseurs (seule la
  // synchronisation Drive les conservait).
  "bonsLivraison.json",
  "stockArticles.json",
  "stockMouvements.json",
  "achats.json",
  "fournisseurs.json",
  "tejDepots.json",
  "payments-overrides.json",
  "activity-imports.json",
  "devis.json", // onglet Devis, ajoute le 14/12/2026
];

const MANIFEST_VERSION = 1;

// Les collections aussi concernees par la synchronisation entre postes
// (voir electron/lib/syncOrchestrator.js) : une restauration doit reestampiller
// leurs enregistrements (voir reestampiller() plus bas). Les autres fichiers
// sont recopies tels quels : settings.json n'est pas synchronise, et
// activity-imports.json (operations BIATNET) l'est mais sa fusion ne fait
// qu'ajouter des operations, sans notion de "version la plus recente".
const SYNC_COLLECTION_FILES = new Set([
  "companies.json",
  "clients.json",
  "articles.json",
  "invoices.json",
  "bonsLivraison.json",
  "stockArticles.json",
  "stockMouvements.json",
  "achats.json",
  "fournisseurs.json",
  "tejDepots.json",
  "devis.json",
  // Verifications et associations de paiements : synchronisees depuis le
  // 7/12/2026 (voir payments.js, enregistrements dates).
  "payments-overrides.json",
]);

function initBackup(userDataDirArg, documentsDirArg) {
  userDataDir = userDataDirArg;
  documentsDir = documentsDirArg;
  metaFilePath = path.join(userDataDir, "backup-meta.json");
}

function facturationDir() {
  return path.join(documentsDir, "Facturation");
}

// Petit fichier local (jamais inclus dans l'archive elle-meme) qui retient
// juste la date du dernier export reussi sur ce poste, pour pouvoir rappeler
// a l'utilisateur de sauvegarder quand ca commence a dater (voir
// backup:getLastInfo / la carte sur le tableau de bord).
function loadMeta() {
  try {
    const raw = JSON.parse(fs.readFileSync(metaFilePath, "utf-8"));
    if (raw && typeof raw === "object") return raw;
  } catch {
    // pas de fichier, ou fichier invalide : on repart d'un objet vide
  }
  return {};
}

function persistMeta(meta) {
  const tmp = `${metaFilePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(meta, null, 2), "utf-8");
  fs.renameSync(tmp, metaFilePath);
}

function getLastBackupInfo() {
  const meta = loadMeta();
  return { lastExportAt: meta.lastExportAt || null };
}

/**
 * Cree l'archive ZIP de sauvegarde a l'emplacement demande.
 * @returns {{ path: string, nbFichiersApp: number, nbFichiersDocuments: number }}
 */
function exportBackup(destPath) {
  const zip = new AdmZip();

  let nbFichiersApp = 0;
  for (const name of APP_DATA_FILES) {
    const p = path.join(userDataDir, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      zip.addLocalFile(p, "app-data");
      nbFichiersApp++;
    }
  }

  let nbFichiersDocuments = 0;
  const facDir = facturationDir();
  if (fs.existsSync(facDir)) {
    zip.addLocalFolder(facDir, "documents/Facturation");
    nbFichiersDocuments = zip
      .getEntries()
      .filter((e) => e.entryName.startsWith("documents/Facturation/") && !e.isDirectory).length;
  }

  const manifest = {
    app: "invoicing-app",
    version: MANIFEST_VERSION,
    exportedAt: new Date().toISOString(),
  };
  zip.addFile("manifest.json", Buffer.from(JSON.stringify(manifest, null, 2), "utf-8"));

  zip.writeZip(destPath);
  persistMeta({ ...loadMeta(), lastExportAt: manifest.exportedAt });
  return { path: destPath, nbFichiersApp, nbFichiersDocuments };
}

// Ou ecrire une entree de l'archive lors d'une restauration (securise le
// 7/12/2026). Une archive modifiee a la main ou fabriquee pourrait sinon
// contenir des chemins du genre "documents/Facturation/../../x" ou un chemin
// absolu, et ecrire n'importe ou sur le disque, ou deposer dans le dossier de
// l'app un fichier qu'une sauvegarde ne contient jamais (cle de
// synchronisation Drive, mot de passe de l'app...). Regles :
//   - app-data/ : uniquement les fichiers connus de APP_DATA_FILES, a la
//     racine du dossier de l'app ; tout autre nom est ignore ;
//   - documents/Facturation/ : le chemin final doit rester DANS le dossier
//     Facturation, sinon l'archive entiere est refusee ;
//   - tout le reste (dont manifest.json) est ignore.
// Renvoie { dest } (chemin absolu ou ecrire), { ignore: true } ou
// { refus: "raison" }.
function destinationRestauration(entryName, userDir, facDir) {
  const nom = String(entryName || "").replace(/\\/g, "/");
  if (!nom || nom.includes("\0") || nom.startsWith("/") || /^[a-zA-Z]:/.test(nom)) {
    return { refus: `chemin absolu ou invalide (${nom})` };
  }
  if (nom.startsWith("app-data/")) {
    const rel = nom.slice("app-data/".length);
    if (!APP_DATA_FILES.includes(rel)) return { ignore: true };
    return { dest: path.join(userDir, rel) };
  }
  if (nom.startsWith("documents/Facturation/")) {
    const rel = nom.slice("documents/Facturation/".length);
    if (!rel) return { ignore: true };
    const base = path.resolve(facDir);
    const dest = path.resolve(base, rel);
    if (!dest.startsWith(base + path.sep)) return { refus: `chemin hors du dossier Facturation (${nom})` };
    return { dest };
  }
  return { ignore: true };
}

/** Verifie qu'un fichier ZIP a bien la forme attendue avant d'ecraser quoi que ce soit. */
function inspectBackup(zipPath) {
  let zip;
  try {
    zip = new AdmZip(zipPath);
  } catch (err) {
    return { valid: false, error: `fichier ZIP illisible : ${err.message || err}` };
  }
  const entries = zip.getEntries().map((e) => e.entryName);
  const hasManifest = entries.includes("manifest.json");
  const hasAppData = entries.some((e) => e.startsWith("app-data/"));
  if (!hasManifest || !hasAppData) {
    return { valid: false, error: "ce fichier ne ressemble pas à une sauvegarde valide de l'application" };
  }
  // Aucune ecriture tant qu'une seule entree pose probleme (voir
  // destinationRestauration) : l'archive est refusee en bloc.
  for (const e of zip.getEntries()) {
    if (e.isDirectory) continue;
    const verdict = destinationRestauration(e.entryName, userDataDir || ".", facturationDir());
    if (verdict.refus) {
      return { valid: false, error: `sauvegarde refusée : ${verdict.refus}` };
    }
  }
  return { valid: true, entries: entries.length };
}

// Reestampille (updatedAt) chaque enregistrement d'une collection
// synchronisable avec l'instant de la restauration, sans toucher ni
// createdAt ni deletedAt. Sans ca, une restauration faite pour annuler une
// erreur recente perdrait face a cette meme erreur au cycle de
// synchronisation Drive suivant (voir syncOrchestrator.js) : la fusion garde
// toujours l'enregistrement dont updatedAt est le plus recent, et une
// sauvegarde plus ancienne a forcement des updatedAt plus anciens que
// l'erreur qu'on cherche justement a annuler. En reestampillant tout a
// "maintenant" (l'instant de la restauration, forcement plus recent que
// l'erreur qu'on corrige), la restauration gagne la fusion au lieu d'etre
// silencieusement ecrasee quelques minutes plus tard.
function reestampiller(buffer, nomFichier, maintenant) {
  let donnees;
  try {
    donnees = JSON.parse(buffer.toString("utf-8"));
  } catch {
    return buffer; // JSON illisible : on laisse tel quel plutot que de faire planter la restauration
  }

  // companies.json a une forme a part : { companies: [...], active_company_id }
  if (nomFichier === "companies.json") {
    if (!donnees || !Array.isArray(donnees.companies)) return buffer;
    donnees.companies = donnees.companies.map((c) =>
      c && typeof c === "object" ? { ...c, updatedAt: maintenant } : c
    );
    return Buffer.from(JSON.stringify(donnees, null, 2), "utf-8");
  }

  // Toutes les autres collections synchronisees : simples tableaux
  if (!Array.isArray(donnees)) return buffer;
  const reestampillees = donnees.map((rec) => (rec && typeof rec === "object" ? { ...rec, updatedAt: maintenant } : rec));
  return Buffer.from(JSON.stringify(reestampillees, null, 2), "utf-8");
}

/**
 * Restaure une archive ZIP de sauvegarde : copie d'abord les donnees
 * actuelles de cote par securite (au cas ou le mauvais fichier a ete
 * choisi), puis ecrase les fichiers JSON de l'app et le dossier
 * Documents/Facturation avec le contenu de l'archive.
 *
 * N'affecte pas l'etat deja charge en memoire (listes d'entreprises,
 * factures, etc. chargees au demarrage) : l'appelant doit redemarrer
 * l'application juste apres pour que tout soit relu depuis les fichiers
 * restaures.
 */
function importBackup(zipPath) {
  const check = inspectBackup(zipPath);
  if (!check.valid) throw new Error(check.error);

  // Un seul instant pour toute la restauration : voir reestampiller()
  // ci-dessus.
  const maintenant = new Date().toISOString();
  const zip = new AdmZip(zipPath);

  fs.mkdirSync(userDataDir, { recursive: true });
  const safetyDir = path.join(userDataDir, `avant-restauration-${Date.now()}`);
  fs.mkdirSync(safetyDir, { recursive: true });
  for (const name of APP_DATA_FILES) {
    const p = path.join(userDataDir, name);
    if (fs.existsSync(p) && fs.statSync(p).isFile()) {
      fs.copyFileSync(p, path.join(safetyDir, name));
    }
  }

  let nbFichiersApp = 0;
  let nbFichiersDocuments = 0;

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const { dest, refus } = destinationRestauration(entry.entryName, userDataDir, facturationDir());
    if (refus) throw new Error(`sauvegarde refusée : ${refus}`); // deja exclu par inspectBackup
    if (!dest) continue;

    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (entry.entryName.startsWith("app-data/")) {
      const rel = path.basename(dest);
      const contenu = SYNC_COLLECTION_FILES.has(rel)
        ? reestampiller(entry.getData(), rel, maintenant)
        : entry.getData();
      fs.writeFileSync(dest, contenu);
      nbFichiersApp++;
    } else {
      fs.writeFileSync(dest, entry.getData());
      nbFichiersDocuments++;
    }
  }

  return { safetyDir, nbFichiersApp, nbFichiersDocuments };
}

module.exports = {
  initBackup,
  exportBackup,
  importBackup,
  inspectBackup,
  getLastBackupInfo,
  destinationRestauration,
  APP_DATA_FILES,
};
