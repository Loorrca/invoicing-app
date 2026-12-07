"use strict";

const path = require("node:path");
const fs = require("node:fs");

// Suivi des declarations TEJ deja deposees (demande du 7/12/2026), pour
// pouvoir produire ensuite une declaration RECTIFICATIVE ne contenant que
// les differences (certificats ajoutes, modifies ou annules) au lieu de
// redeposer tout le mois. Voir electron/lib/tejXml.js.
//
// Un enregistrement par entreprise et par mois, avec un id stable
// ("<entrepriseId>_<AAAA>_<MM>") pour que la synchronisation entre postes
// (syncOrchestrator.js) fusionne le meme mois au lieu d'en creer deux :
//   {
//     id, entrepriseId, annee, mois,
//     certificats: { <reference>: <contenu> } | null  -> etat connu de TEJ
//                                                       (null = rien depose)
//     depots: [{ deposeLe, acte, nomFichier, nombre, certificats,
//                certificatsAvant }]                  -> historique
//     enAttente: { creeLe, acte, nomFichier, certificats } | null
//                -> dernier fichier cree, pas encore marque comme depose
//     createdAt, updatedAt
//   }
// `contenu` = donnees d'un certificat telles qu'envoyees (voir
// contenuCertificat dans tejXml.js) : sert a detecter une modification.

let filePath = null;
let depots = null;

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
  fs.writeFileSync(tmp, JSON.stringify(depots, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

function initTejDepots(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  filePath = path.join(userDataDir, "tejDepots.json");
  depots = load();
  persist();
}

function idDepot(entrepriseId, annee, mois) {
  return `${entrepriseId}_${annee}_${mois}`;
}

function getDepot(entrepriseId, annee, mois) {
  return depots.find((d) => d.id === idDepot(entrepriseId, annee, mois)) || null;
}

function obtenirOuCreer(entrepriseId, annee, mois) {
  let d = getDepot(entrepriseId, annee, mois);
  if (!d) {
    const maintenant = new Date().toISOString();
    d = {
      id: idDepot(entrepriseId, annee, mois),
      entrepriseId,
      annee,
      mois,
      certificats: null,
      depots: [],
      enAttente: null,
      createdAt: maintenant,
      updatedAt: maintenant,
    };
    depots.push(d);
  }
  return d;
}

// Retient le fichier qui vient d'etre cree (pas encore depose).
function enregistrerFichierCree(entrepriseId, annee, mois, { acte, nomFichier, certificats }) {
  const d = obtenirOuCreer(entrepriseId, annee, mois);
  const maintenant = new Date().toISOString();
  d.enAttente = { creeLe: maintenant, acte, nomFichier, certificats };
  d.updatedAt = maintenant;
  persist();
  return d;
}

// L'utilisateur confirme avoir depose sur TEJ le dernier fichier cree : son
// contenu devient l'etat connu de TEJ pour ce mois.
function marquerDepose(entrepriseId, annee, mois) {
  const d = getDepot(entrepriseId, annee, mois);
  if (!d || !d.enAttente) throw new Error("Aucun fichier créé pour ce mois : créez d'abord le fichier XML.");
  const maintenant = new Date().toISOString();
  const { acte, nomFichier, certificats } = d.enAttente;
  d.depots = [
    ...(d.depots || []),
    {
      deposeLe: maintenant,
      acte,
      nomFichier,
      nombre: Object.keys(certificats).length,
      certificats,
      certificatsAvant: d.certificats,
    },
  ];
  d.certificats = certificats;
  d.enAttente = null;
  d.updatedAt = maintenant;
  persist();
  return d;
}

// Annule le dernier marquage "depose" (clique par erreur, ou fichier refuse
// par TEJ) : on revient a l'etat connu d'avant, et le fichier redevient "en
// attente" (a redeposer puis remarquer, ou a recreer).
function annulerDernierDepot(entrepriseId, annee, mois) {
  const d = getDepot(entrepriseId, annee, mois);
  if (!d || !(d.depots || []).length) return d;
  const dernier = d.depots[d.depots.length - 1];
  d.depots = d.depots.slice(0, -1);
  d.certificats = dernier.certificatsAvant || null;
  d.enAttente = {
    creeLe: dernier.deposeLe,
    acte: dernier.acte,
    nomFichier: dernier.nomFichier,
    certificats: dernier.certificats,
  };
  d.updatedAt = new Date().toISOString();
  persist();
  return d;
}

function listAllForSync() {
  return depots;
}

function remplacerTousLesDepots(nouveaux) {
  depots = nouveaux;
  persist();
}

module.exports = {
  initTejDepots,
  getDepot,
  enregistrerFichierCree,
  marquerDepose,
  annulerDernierDepot,
  listAllForSync,
  remplacerTousLesDepots,
};
