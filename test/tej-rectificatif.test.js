"use strict";

// Tests de la declaration TEJ rectificative (electron/lib/tejXml.js) et du
// suivi des depots (electron/lib/tejDepots.js) : une fois un mois depose,
// le fichier suivant ne contient que les certificats ajoutes, modifies ou
// annules.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { preparerDeclarationTej } = require("../electron/lib/tejXml");
const tejDepots = require("../electron/lib/tejDepots");

const ENTREPRISE = { id: "c1", company_name: "TEXBANNER", tax_id: "1086786/Z/A/M/000" };
const FOURNISSEUR = {
  id: "f1",
  nom: "Tissage du Sahel",
  typeIdentifiant: "MF",
  identifiant: "1234567/A/B/M/000",
  categorie: "PM",
  adresse: "Sousse",
  email: "contact@tissage.tn",
  telephone: "73 000 000",
  regimeRS: "1",
};
const A1 = { id: "aaaaaaaa-1", date: "2026-11-05", montant: 2380, tauxTVA: 19, entrepriseId: "c1", fournisseurId: "f1" };
const A2 = { id: "bbbbbbbb-2", date: "2026-11-12", montant: 5950, tauxTVA: 19, entrepriseId: "c1", fournisseurId: "f1" };

function preparer(achats, deposes = null, fournisseur = FOURNISSEUR) {
  return preparerDeclarationTej({
    company: ENTREPRISE,
    achats,
    getFournisseur: () => fournisseur,
    annee: "2026",
    mois: "11",
    deposes,
  });
}

const blocs = (xml) => [...xml.matchAll(/<(Ajouter|Modifier|Annuler)Certificats>/g)].map((m) => m[1]);
const refs = (xml, bloc) => {
  const m = xml.match(new RegExp(`<${bloc}Certificats>([\\s\\S]*?)</${bloc}Certificats>`));
  return m ? [...m[1].matchAll(/<Ref_certif_chez_declarant>([^<]*)</g)].map((x) => x[1]) : [];
};

test("premier fichier du mois : declaration initiale (acte 0)", () => {
  const d = preparer([A1, A2]);
  assert.equal(d.mode, "initial");
  assert.equal(d.acte, "0");
  assert.equal(d.nomFichier, "1086786Z-2026-11-0.xml");
  assert.match(d.xml, /<ActeDepot>0<\/ActeDepot>/);
  assert.deepEqual(blocs(d.xml), ["Ajouter"]);
  assert.deepEqual(Object.keys(d.etat).sort(), ["ACH-AAAAAAAA", "ACH-BBBBBBBB"]);
});

test("rien de change depuis le depot : pas de fichier", () => {
  const deposes = preparer([A1, A2]).etat;
  const d = preparer([A1, A2], deposes);
  assert.equal(d.mode, "aucun-changement");
  assert.equal(d.xml, null);
  assert.match(d.avertissements.join(" "), /Rien n'a changé/);
});

test("montant corrige : certificat dans ModifierCertificats seulement (acte 1)", () => {
  const deposes = preparer([A1, A2]).etat;
  const d = preparer([A1, { ...A2, montant: 7140 }], deposes);
  assert.equal(d.mode, "rectificatif");
  assert.equal(d.acte, "1");
  assert.equal(d.nomFichier, "1086786Z-2026-11-1.xml");
  assert.match(d.xml, /<ActeDepot>1<\/ActeDepot>/);
  assert.deepEqual(blocs(d.xml), ["Modifier"]);
  assert.deepEqual(refs(d.xml, "Modifier"), ["ACH-BBBBBBBB"]);
  assert.equal(d.modifications[0].montantRS, 71.4);
  assert.equal(d.modifications[0].avant.montantRS, 59.5);
});

test("achat supprime ou deplace : AnnulerCertificats avec la seule reference", () => {
  const deposes = preparer([A1, A2]).etat;
  for (const achats of [[A1], [A1, { ...A2, date: "2026-12-01" }], [A1, { ...A2, entrepriseId: "autre" }], [A1, { ...A2, retenueManuelle: { applique: false } }]]) {
    const d = preparer(achats, deposes);
    assert.deepEqual(blocs(d.xml), ["Annuler"]);
    assert.match(d.xml, /<AnnulerCertificats>\s*<Certificat>\s*<Ref_certif_chez_declarant>ACH-BBBBBBBB<\/Ref_certif_chez_declarant>\s*<\/Certificat>\s*<\/AnnulerCertificats>/);
  }
});

test("achat oublie : AjouterCertificats avec ce seul certificat", () => {
  const deposes = preparer([A1]).etat;
  const d = preparer([A1, A2], deposes);
  assert.deepEqual(blocs(d.xml), ["Ajouter"]);
  assert.deepEqual(refs(d.xml, "Ajouter"), ["ACH-BBBBBBBB"]);
  assert.equal(d.ajouts.length, 1);
});

test("les trois a la fois, dans l'ordre Ajouter / Modifier / Annuler", () => {
  const A3 = { ...A1, id: "cccccccc-3", date: "2026-11-20" };
  const deposes = preparer([A1, A2]).etat;
  const d = preparer([{ ...A1, montant: 3570 }, A3], deposes);
  assert.deepEqual(blocs(d.xml), ["Ajouter", "Modifier", "Annuler"]);
  assert.deepEqual(refs(d.xml, "Ajouter"), ["ACH-CCCCCCCC"]);
  assert.deepEqual(refs(d.xml, "Modifier"), ["ACH-AAAAAAAA"]);
  assert.deepEqual(refs(d.xml, "Annuler"), ["ACH-BBBBBBBB"]);
});

test("fiche fournisseur corrigee apres depot : certificats modifies", () => {
  const deposes = preparer([A1, A2]).etat;
  const d = preparer([A1, A2], deposes, { ...FOURNISSEUR, email: "nouveau@tissage.tn" });
  assert.deepEqual(blocs(d.xml), ["Modifier"]);
  assert.deepEqual(refs(d.xml, "Modifier"), ["ACH-AAAAAAAA", "ACH-BBBBBBBB"]);
});

test("suivi des depots : fichier cree -> depose -> annulation du marquage", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tej-depots-"));
  tejDepots.initTejDepots(dir);
  assert.equal(tejDepots.getDepot("c1", "2026", "11"), null);
  assert.throws(() => tejDepots.marquerDepose("c1", "2026", "11"), /Aucun fichier/);

  const initial = preparer([A1, A2]);
  tejDepots.enregistrerFichierCree("c1", "2026", "11", { acte: initial.acte, nomFichier: initial.nomFichier, certificats: initial.etat });
  assert.equal(tejDepots.getDepot("c1", "2026", "11").certificats, null, "pas encore depose");

  tejDepots.marquerDepose("c1", "2026", "11");
  let d = tejDepots.getDepot("c1", "2026", "11");
  assert.deepEqual(d.certificats, initial.etat);
  assert.equal(d.enAttente, null);
  assert.equal(d.depots.length, 1);

  const rect = preparer([A1], d.certificats);
  tejDepots.enregistrerFichierCree("c1", "2026", "11", { acte: rect.acte, nomFichier: rect.nomFichier, certificats: rect.etat });
  tejDepots.marquerDepose("c1", "2026", "11");
  d = tejDepots.getDepot("c1", "2026", "11");
  assert.deepEqual(Object.keys(d.certificats), ["ACH-AAAAAAAA"]);
  assert.equal(d.depots.length, 2);

  tejDepots.annulerDernierDepot("c1", "2026", "11");
  d = tejDepots.getDepot("c1", "2026", "11");
  assert.deepEqual(d.certificats, initial.etat, "retour a l'etat du premier depot");
  assert.equal(d.depots.length, 1);
  assert.equal(d.enAttente.nomFichier, "1086786Z-2026-11-1.xml", "le rectificatif redevient en attente");

  // relu depuis le fichier : le suivi survit a un redemarrage
  tejDepots.initTejDepots(dir);
  assert.equal(tejDepots.getDepot("c1", "2026", "11").depots.length, 1);
});
