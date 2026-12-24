"use strict";

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

// Journal des achats (factures fournisseurs). Saisis a la main dans l'onglet
// Achats depuis le 6/12/2026 ; avant, une photo prise au telephone etait
// deposee sur Drive puis lue par OCR (flux retire : les achats d'alors
// gardent leur photoFileId/photoNom, toujours consultables).
//
// Au depart volontairement MINIMAL (montant + photo + date uniquement).
// Depuis le 4/12/2026 (export des certificats de retenue a la source vers
// TEJ, voir electron/lib/tejXml.js), chaque achat peut aussi porter :
// l'entreprise acheteuse (entrepriseId), le fournisseur (fournisseurId, voir
// lib/fournisseurs.js), le numero de facture fournisseur, le taux de TVA et
// le timbre fiscal de la facture (pour ventiler HT/TVA, voir
// lib/retenueAchats.js), et un eventuel forcage manuel de la retenue
// (retenueManuelle = { applique, taux }, null = calcul automatique). Tous
// optionnels : les achats enregistres avant restent valides. Toujours sans
// designation d'articles ni lien avec le stock. Meme principe de stockage a plat que
// bonsLivraison.js/invoices.js (voir ces fichiers), avec tombstones pour la
// synchronisation entre postes (voir electron/lib/syncOrchestrator.js).

let filePath = null;
let achats = null;
// [{ id, date, montant, photoFileId, photoNom, entrepriseId, fournisseurId,
//    numeroFacture, tauxTVA, timbre, retenueManuelle, createdAt, updatedAt,
//    deletedAt }]

// Champs modifiables apres coup (voir updateAchat), avec leur normalisation.
function champsDetail(fields = {}) {
  const propre = {};
  if (fields.date !== undefined) propre.date = String(fields.date || "");
  if (fields.montant !== undefined) propre.montant = Number(fields.montant) || 0;
  if (fields.entrepriseId !== undefined) propre.entrepriseId = String(fields.entrepriseId || "");
  if (fields.fournisseurId !== undefined) propre.fournisseurId = String(fields.fournisseurId || "");
  if (fields.numeroFacture !== undefined) propre.numeroFacture = String(fields.numeroFacture || "").trim();
  if (fields.tauxTVA !== undefined) {
    const t = Number(fields.tauxTVA);
    propre.tauxTVA = Number.isFinite(t) && t >= 0 && t <= 100 ? t : 19;
  }
  if (fields.timbre !== undefined) propre.timbre = Math.max(Number(fields.timbre) || 0, 0);
  if (fields.retenueManuelle !== undefined) {
    const r = fields.retenueManuelle;
    propre.retenueManuelle =
      r && typeof r === "object"
        ? { applique: !!r.applique, taux: r.applique ? Number(r.taux) : null }
        : null;
  }
  return propre;
}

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
  fs.writeFileSync(tmp, JSON.stringify(achats, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

function initAchats(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  filePath = path.join(userDataDir, "achats.json");
  achats = load();
  persist();
}

function listAchats() {
  return achats
    .filter((a) => !a.deletedAt)
    .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
}

// Version non filtree (tombstones inclus), reservee a la synchronisation
// entre postes (voir electron/lib/syncOrchestrator.js).
function listAllForSync() {
  return achats;
}

function addAchat({ date, montant, photoFileId, photoNom, ...details } = {}) {
  const maintenant = new Date().toISOString();
  const a = {
    id: crypto.randomUUID(),
    date: date || maintenant.slice(0, 10),
    montant: Number(montant) || 0,
    photoFileId: photoFileId || "",
    photoNom: photoNom || "",
    ...champsDetail(details),
    createdAt: maintenant,
    updatedAt: maintenant,
  };
  achats.push(a);
  persist();
  return a;
}

// Complete/corrige un achat deja enregistre (fournisseur, entreprise,
// TVA, retenue...). updatedAt avance : la fusion entre postes (voir
// syncMerge.js) garde donc bien cette version la plus recente.
function updateAchat(id, fields = {}) {
  const idx = achats.findIndex((a) => a.id === id && !a.deletedAt);
  if (idx === -1) throw new Error("Achat introuvable");
  achats[idx] = { ...achats[idx], ...champsDetail(fields), updatedAt: new Date().toISOString() };
  persist();
  return achats[idx];
}

// Suppression "douce" (tombstone), meme principe que bonsLivraison.js.
function deleteAchat(id) {
  const idx = achats.findIndex((a) => a.id === id);
  if (idx === -1) return;
  const maintenant = new Date().toISOString();
  achats[idx] = { ...achats[idx], deletedAt: maintenant, updatedAt: maintenant };
  persist();
}

// Remplace tout l'historique par une liste deja fusionnee avec le distant
// (voir syncOrchestrator.js).
// Suivi de l'envoi au comptable (voir lib/exportComptable.js) :
// comptable = { aEnvoyer: bool (case cochee), envoyeLe: "AAAA-MM-JJ" ou "" }.
// Ne touche pas au reste de l'achat ; updatedAt avance pour que
// la case cochee / la date d'envoi se retrouvent sur les autres postes.
function setComptable(id, patch = {}) {
  const idx = achats.findIndex((a) => a.id === id && !a.deletedAt);
  if (idx === -1) return null;
  const actuel = achats[idx].comptable || {};
  const comptable = { aEnvoyer: !!actuel.aEnvoyer, envoyeLe: actuel.envoyeLe || "" };
  if (patch.aEnvoyer !== undefined) comptable.aEnvoyer = !!patch.aEnvoyer;
  if (patch.envoyeLe !== undefined) comptable.envoyeLe = String(patch.envoyeLe || "");
  achats[idx] = { ...achats[idx], comptable, updatedAt: new Date().toISOString() };
  persist();
  return achats[idx];
}

function remplacerTousLesAchats(nouveaux) {
  achats = nouveaux;
  persist();
}

module.exports = {
  initAchats,
  listAchats,
  listAllForSync,
  addAchat,
  updateAchat,
  deleteAchat,
  remplacerTousLesAchats,
  setComptable,
};
