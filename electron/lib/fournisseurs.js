"use strict";

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

// Catalogue des fournisseurs (demande du 4/12/2026, pour l'export des
// certificats de retenue a la source vers la plateforme TEJ, voir
// electron/lib/tejXml.js). Partage entre les deux entreprises, comme le
// catalogue clients (voir clients.js) : un meme fournisseur peut vendre a
// TEXBANNER et a MASTERFLAG.
//
// Champs exiges par TEJ pour chaque beneficiaire d'un certificat :
// identifiant (matricule fiscal, ou CIN + date de naissance pour une
// personne physique sans matricule), nom/raison sociale, adresse, e-mail et
// telephone (les deux sont obligatoires dans le schema XML TEJ). `regimeRS`
// donne le taux de retenue applique par defaut a ses factures (voir
// REGIMES_RS dans tejXml.js).

let filePath = null;
let fournisseurs = null;
// [{ id, nom, typeIdentifiant: "MF"|"CIN", identifiant, dateNaissance,
//    categorie: "PM"|"PP", adresse, email, telephone, regimeRS,
//    createdAt, updatedAt, deletedAt }]

const CHAMPS = [
  "nom",
  "typeIdentifiant",
  "identifiant",
  "dateNaissance",
  "categorie",
  "adresse",
  "email",
  "telephone",
  "regimeRS",
];

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    if (Array.isArray(raw)) return raw;
  } catch {
    // pas de fichier, ou fichier invalide : on repart d'une liste vide
  }
  return [];
}

function persist() {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(fournisseurs, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

function initFournisseurs(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  filePath = path.join(userDataDir, "fournisseurs.json");
  fournisseurs = load();
  persist();
}

function listFournisseurs() {
  return fournisseurs
    .filter((f) => !f.deletedAt)
    .sort((a, b) => (a.nom || "").localeCompare(b.nom || "", "fr"));
}

// Version non filtree (tombstones inclus), reservee a la synchronisation
// entre postes (voir electron/lib/syncOrchestrator.js).
function listAllForSync() {
  return fournisseurs;
}

function nettoyer(fields) {
  const propre = {};
  for (const champ of CHAMPS) {
    if (fields[champ] !== undefined) propre[champ] = String(fields[champ] ?? "").trim();
  }
  if (propre.typeIdentifiant !== undefined && !["MF", "CIN"].includes(propre.typeIdentifiant)) {
    propre.typeIdentifiant = "MF";
  }
  if (propre.categorie !== undefined && !["PM", "PP"].includes(propre.categorie)) {
    propre.categorie = "PM";
  }
  return propre;
}

function addFournisseur(fields = {}) {
  const propre = nettoyer(fields);
  if (!propre.nom) throw new Error("Nom du fournisseur requis");
  const maintenant = new Date().toISOString();
  const fournisseur = {
    id: crypto.randomUUID(),
    nom: "",
    typeIdentifiant: "MF",
    identifiant: "",
    dateNaissance: "",
    categorie: "PM",
    adresse: "",
    email: "",
    telephone: "",
    regimeRS: "",
    ...propre,
    createdAt: maintenant,
    updatedAt: maintenant,
  };
  fournisseurs.push(fournisseur);
  persist();
  return fournisseur;
}

function updateFournisseur(id, fields = {}) {
  const fournisseur = fournisseurs.find((f) => f.id === id);
  if (!fournisseur) throw new Error("Fournisseur introuvable");
  const propre = nettoyer(fields);
  if (propre.nom !== undefined && !propre.nom) throw new Error("Nom du fournisseur requis");
  Object.assign(fournisseur, propre, { updatedAt: new Date().toISOString() });
  persist();
  return fournisseur;
}

// Suppression "douce" (tombstone), meme principe que clients.js.
function deleteFournisseur(id) {
  const fournisseur = fournisseurs.find((f) => f.id === id);
  if (!fournisseur) return;
  const maintenant = new Date().toISOString();
  fournisseur.deletedAt = maintenant;
  fournisseur.updatedAt = maintenant;
  persist();
}

// Remplace tout le catalogue par une liste deja fusionnee avec le distant
// (voir syncOrchestrator.js).
function remplacerTousLesFournisseurs(nouveaux) {
  fournisseurs = nouveaux;
  persist();
}

// Tous les fournisseurs, supprimes compris : un achat deja enregistre peut
// encore pointer vers un fournisseur supprime depuis (export TEJ d'un mois
// passe, par exemple).
function getFournisseurParId(id) {
  return fournisseurs.find((f) => f.id === id) || null;
}

module.exports = {
  initFournisseurs,
  listFournisseurs,
  listAllForSync,
  addFournisseur,
  updateFournisseur,
  deleteFournisseur,
  remplacerTousLesFournisseurs,
  getFournisseurParId,
};
