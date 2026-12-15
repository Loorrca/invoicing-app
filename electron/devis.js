"use strict";

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

// Devis (onglet "Devis", ajoute le 14/12/2026) : meme principe que les
// factures (voir invoices.js) mais totalement independants — aucun lien avec
// les factures, les bons de commande, les bons de livraison ni le stock. Un
// devis garde, comme une facture, un instantane de l'entreprise au moment
// ou il est emis. Le numero est facultatif (un devis peut etre envoye sans
// numero).

let filePath = null;
let devis = null; // [{ id, companyId, numero, date, client, lignes, ..., company, totaux, createdAt }]

// Logo et QR code : jamais copies dans l'instantane (voir invoices.js, meme raison).
const CHAMPS_MEDIAS = ["logo_data_url", "qr_data_url"];

function sansMedias(company) {
  if (!company) return company;
  const reste = { ...company };
  for (const champ of CHAMPS_MEDIAS) delete reste[champ];
  return reste;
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
  fs.writeFileSync(tmp, JSON.stringify(devis, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

function initDevis(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  filePath = path.join(userDataDir, "devis.json");
  devis = load();
  persist();
}

function listDevis(companyId) {
  return devis
    .filter((d) => d.companyId === companyId && !d.deletedAt)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
}

// Tombstones inclus : reserve a la synchronisation entre postes.
function listAllForSync() {
  return devis;
}

function getDevis(id) {
  return devis.find((d) => d.id === id) || null;
}

// Prochain numero propose, meme format que les factures ("AAAANNN", rang
// dans l'annee) mais avec sa propre suite : le 1er devis de 2026 est 2026001
// quel que soit le nombre de factures. Le champ reste modifiable, et peut
// etre vide.
function nextNumero(companyId) {
  const annee = String(new Date().getFullYear());
  let dernierRang = 0;
  for (const d of devis) {
    if (d.companyId !== companyId || d.deletedAt) continue;
    if ((d.date || "").slice(0, 4) !== annee) continue;
    const s = String(d.numero || "").trim();
    if (!/^\d{7}$/.test(s)) continue;
    const rang = parseInt(s.slice(4), 10);
    if (rang > dernierRang) dernierRang = rang;
  }
  return `${annee}${String(dernierRang + 1).padStart(3, "0")}`;
}

function addDevis(fields = {}) {
  const maintenant = new Date().toISOString();
  const d = { id: crypto.randomUUID(), createdAt: maintenant, ...fields, company: sansMedias(fields.company), updatedAt: maintenant };
  devis.push(d);
  persist();
  return d;
}

function updateDevis(id, fields = {}) {
  const idx = devis.findIndex((d) => d.id === id);
  if (idx === -1) return null;
  const champs = fields.company ? { ...fields, company: sansMedias(fields.company) } : fields;
  devis[idx] = { ...devis[idx], ...champs, id, updatedAt: new Date().toISOString() };
  persist();
  return devis[idx];
}

// Suppression douce (tombstone), comme les factures.
function deleteDevis(id) {
  const idx = devis.findIndex((d) => d.id === id);
  if (idx === -1) return;
  const maintenant = new Date().toISOString();
  devis[idx] = { ...devis[idx], deletedAt: maintenant, updatedAt: maintenant };
  persist();
}

function remplacerTousLesDevis(nouveaux) {
  devis = nouveaux;
  persist();
}

module.exports = {
  initDevis,
  listDevis,
  listAllForSync,
  getDevis,
  nextNumero,
  addDevis,
  updateDevis,
  deleteDevis,
  remplacerTousLesDevis,
};
