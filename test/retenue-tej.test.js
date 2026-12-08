"use strict";

// Tests de la retenue a la source sur les achats (electron/lib/retenueAchats.js)
// et du fichier XML des certificats pour la plateforme TEJ
// (electron/lib/tejXml.js). Montants en millimes, comme dans le fichier TEJ.

const test = require("node:test");
const assert = require("node:assert/strict");
const { montantsAchat, retenueAchat, codeOperationPourTaux } = require("../electron/lib/retenueAchats");
const {
  preparerDeclarationTej,
  normaliserMatriculeFiscal,
  categorieDepuisMatricule,
  nettoyerTexte,
} = require("../electron/lib/tejXml");

const FOURNISSEUR_1 = {
  id: "f1",
  nom: "Société Tissage & Filature",
  typeIdentifiant: "MF",
  identifiant: "1234567/A/B/M/000",
  categorie: "PM",
  adresse: "Zone industrielle, 4000 Sousse",
  email: "contact@tissage.tn",
  telephone: "73 000 000",
  regimeRS: "1",
};

test("ventilation HT/TVA d'un achat : 23 801,000 dont timbre 1,000, TVA 19 %", () => {
  // TTC hors timbre 23 800 ; HT = 23 800 / 1,19 = 20 000 ; TVA 3 800
  const m = montantsAchat({ montant: 23801, timbre: 1, tauxTVA: 19 });
  assert.deepEqual(m, { totalM: 23801000, timbreM: 1000, tauxTVA: 19, htM: 20000000, tvaM: 3800000, ttcM: 23800000 });
});

test("ventilation : TVA 19 % par defaut pour un ancien achat sans taux", () => {
  const m = montantsAchat({ montant: 1190 });
  assert.equal(m.htM, 1000000);
  assert.equal(m.tvaM, 190000);
});

test("retenue au taux du fournisseur a partir de 1 000 DT TTC", () => {
  const rs = retenueAchat({ montant: 23801, timbre: 1, tauxTVA: 19 }, FOURNISSEUR_1);
  assert.equal(rs.applique, true);
  assert.equal(rs.taux, 1);
  assert.equal(rs.code, "RS7_000002");
  assert.equal(rs.montantRSM, 238000); // 1 % de 23 800,000
  assert.equal(rs.netM, 23800000 - 238000);
});

test("seuil de 1 000 DT : 999,999 non soumis, 1 000,000 soumis", () => {
  assert.equal(retenueAchat({ montant: 999.999 }, FOURNISSEUR_1).applique, false);
  assert.equal(retenueAchat({ montant: 1000 }, FOURNISSEUR_1).applique, true);
  // le seuil s'apprecie hors timbre fiscal
  assert.equal(retenueAchat({ montant: 1000.5, timbre: 1 }, FOURNISSEUR_1).applique, false);
});

test("arrondi de la retenue au millime : 1,5 % de 1 234,567", () => {
  const rs = retenueAchat({ montant: 1234.567 }, { ...FOURNISSEUR_1, regimeRS: "1.5" });
  assert.equal(rs.montantRSM, 18519); // 18,518505 -> 18,519
  assert.equal(rs.code, "RS7_000001");
});

test("fournisseur non soumis (eau, electricite...) : jamais de retenue", () => {
  const rs = retenueAchat({ montant: 50000 }, { ...FOURNISSEUR_1, regimeRS: "non_soumis" });
  assert.equal(rs.applique, false);
  assert.equal(rs.montantRSM, 0);
});

test("retenue forcee a la main sur un achat", () => {
  const sans = retenueAchat({ montant: 5000, retenueManuelle: { applique: false } }, FOURNISSEUR_1);
  assert.equal(sans.applique, false);
  const exo = retenueAchat({ montant: 5000, retenueManuelle: { applique: true, taux: 0 } }, FOURNISSEUR_1);
  assert.deepEqual([exo.applique, exo.taux, exo.code, exo.montantRSM], [true, 0, "RS7_000006", 0]);
  const petit = retenueAchat({ montant: 500, retenueManuelle: { applique: true, taux: 0.5 } }, FOURNISSEUR_1);
  assert.equal(petit.montantRSM, 2500); // force meme sous le seuil
});

test("probleme signale quand le fournisseur ou son taux manque", () => {
  assert.equal(retenueAchat({ montant: 5000 }, null).probleme, "fournisseur à choisir");
  assert.equal(retenueAchat({ montant: 5000 }, { ...FOURNISSEUR_1, regimeRS: "" }).probleme, "taux de retenue du fournisseur à définir");
});

test("codes d'operation TEJ par taux", () => {
  assert.equal(codeOperationPourTaux(1.5), "RS7_000001");
  assert.equal(codeOperationPourTaux(1), "RS7_000002");
  assert.equal(codeOperationPourTaux(0.5), "RS7_000003");
  assert.equal(codeOperationPourTaux(0), "RS7_000006");
  assert.equal(codeOperationPourTaux(2), null);
  assert.equal(codeOperationPourTaux(null), null);
});

test("matricule fiscal au format TEJ (7 chiffres + lettre cle)", () => {
  assert.equal(normaliserMatriculeFiscal("1086786/Z/A/M/000"), "1086786Z");
  assert.equal(normaliserMatriculeFiscal("1086786Z"), "1086786Z");
  assert.equal(normaliserMatriculeFiscal(" 1086786 z "), "1086786Z");
  assert.equal(normaliserMatriculeFiscal("123456/A/M/000"), "0123456A");
  assert.equal(normaliserMatriculeFiscal(""), null);
  assert.equal(normaliserMatriculeFiscal("ABC"), null);
  assert.equal(categorieDepuisMatricule("1086786/Z/A/M/000"), "PM");
  assert.equal(categorieDepuisMatricule("1234567/B/A/P/000"), "PP");
  assert.equal(categorieDepuisMatricule("1234567A"), null);
});

test("caracteres interdits par TEJ retires des textes", () => {
  assert.equal(nettoyerTexte("Société Tissage & Filature"), "Societe Tissage et Filature");
  assert.equal(nettoyerTexte("Rue de l'Église; n°3 -- *bis*"), "Rue de l Eglise n°3 - bis");
  assert.equal(nettoyerTexte("a /* b"), "a / b");
});

// --- Fichier XML complet ---------------------------------------------------

const ENTREPRISE = { id: "c1", company_name: "TEXBANNER", tax_id: "1086786/Z/A/M/000" };
const ACHATS = [
  { id: "aaaaaaaa-1111", date: "2026-11-05", montant: 23801, timbre: 1, tauxTVA: 19, entrepriseId: "c1", fournisseurId: "f1" },
  { id: "bbbbbbbb-2222", date: "2026-11-20", montant: 1234.567, tauxTVA: 19, entrepriseId: "c1", fournisseurId: "f1", retenueManuelle: { applique: true, taux: 1.5 } },
  { id: "cccccccc-3333", date: "2026-11-21", montant: 800, entrepriseId: "c1", fournisseurId: "f1" }, // sous le seuil
  { id: "dddddddd-4444", date: "2026-10-30", montant: 5000, entrepriseId: "c1", fournisseurId: "f1" }, // autre mois
  { id: "eeeeeeee-5555", date: "2026-11-22", montant: 5000, entrepriseId: "autre", fournisseurId: "f1" }, // autre entreprise
  { id: "ffffffff-6666", date: "2026-11-23", montant: 5000 }, // sans entreprise
];

function preparer(achats = ACHATS, fournisseurs = [FOURNISSEUR_1]) {
  return preparerDeclarationTej({
    company: ENTREPRISE,
    achats,
    getFournisseur: (id) => fournisseurs.find((f) => f.id === id) || null,
    annee: "2026",
    mois: "11",
  });
}

function valeurs(xml, balise) {
  return [...xml.matchAll(new RegExp(`<${balise}>([^<]*)</${balise}>`, "g"))].map((m) => m[1]);
}

test("declaration TEJ : bons achats retenus, nom de fichier, avertissement", () => {
  const d = preparer();
  assert.deepEqual(d.erreurs, []);
  assert.equal(d.nomFichier, "1086786Z-2026-11-0.xml");
  assert.deepEqual(d.certificats.map((c) => c.achatId), ["aaaaaaaa-1111", "bbbbbbbb-2222"]);
  assert.equal(d.totalRS, 256.519); // 238,000 + 18,519
  assert.equal(d.avertissements.length, 1); // l'achat sans entreprise
  assert.ok(d.xml);
});

test("declaration TEJ : montants coherents au millime dans le XML", () => {
  const { xml } = preparer();
  const ht = valeurs(xml, "MontantHT").map(Number);
  const tva = valeurs(xml, "MontantTVA").map(Number);
  const ttc = valeurs(xml, "MontantTTC").map(Number);
  const rs = valeurs(xml, "MontantRS").map(Number);
  const net = valeurs(xml, "MontantNetServi").map(Number);
  const taux = valeurs(xml, "TauxRS").map(Number);
  assert.deepEqual(ttc, [23800000, 1234567]);
  assert.deepEqual(rs, [238000, 18519]);
  for (let i = 0; i < ttc.length; i++) {
    assert.equal(ht[i] + tva[i], ttc[i], "TTC = HT + TVA");
    assert.equal(rs[i], Math.round((ttc[i] * taux[i]) / 100), "RS = TTC x taux");
    assert.equal(net[i], ttc[i] - rs[i], "net = TTC - RS");
    for (const v of [ht[i], tva[i], ttc[i], rs[i], net[i]]) assert.ok(Number.isInteger(v), "montants entiers en millimes");
  }
  // une seule operation par certificat : totaux = montants de l'operation
  assert.deepEqual(valeurs(xml, "TotalMontantTTC").map(Number), ttc);
  assert.deepEqual(valeurs(xml, "TotalMontantRS").map(Number), rs);
  assert.deepEqual(valeurs(xml, "TotalMontantNetServi").map(Number), net);
});

test("declaration TEJ : structure et ordre des balises du cahier des charges", () => {
  const { xml } = preparer();
  assert.ok(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<DeclarationsRS VersionSchema="1.0">'));
  const ordre = (balises) => new RegExp(balises.map((b) => `<${b}[ >]`).join("[\\s\\S]*?"));
  assert.match(xml, ordre(["Declarant", "TypeIdentifiant", "Identifiant", "CategorieContribuable", "ReferenceDeclaration", "ActeDepot", "AnneeDepot", "MoisDepot", "AjouterCertificats"]));
  assert.match(xml, ordre(["Certificat", "Beneficiaire", "IdTaxpayer", "MatriculeFiscal", "Resident", "NometprenonOuRaisonsociale", "Adresse", "InfosContact", "AdresseMail", "NumTel", "DatePayement", "Ref_certif_chez_declarant", "ListeOperations", "Operation", "AnneeFacturation", "CNPC", "P_Charge", "MontantHT", "TauxRS", "TauxTVA", "MontantTVA", "MontantTTC", "MontantRS", "MontantNetServi", "TotalPayement", "TotalMontantHT", "TotalMontantTVA", "TotalMontantTTC", "TotalMontantRS", "TotalMontantNetServi"]));
  assert.deepEqual(valeurs(xml, "DatePayement"), ["05/11/2026", "20/11/2026"]);
  assert.deepEqual(valeurs(xml, "Identifiant"), ["1086786Z", "1234567A", "1234567A"]);
  assert.match(xml, /<Operation IdTypeOperation="RS7_000002">/);
  assert.match(xml, /<Operation IdTypeOperation="RS7_000001">/);
});

test("declaration TEJ : aucun caractere interdit dans le fichier", () => {
  const { xml } = preparer();
  assert.doesNotMatch(xml, /[À-ÿ]/, "accents");
  assert.doesNotMatch(xml, /[&;*]/);
  assert.doesNotMatch(xml, /--|\/\*|<!--/);
  assert.doesNotMatch(xml, /'(OR|AND)/i);
});

test("declaration TEJ : refusee si le fournisseur est incomplet", () => {
  const incomplet = { ...FOURNISSEUR_1, email: "", adresse: "", identifiant: "" };
  const d = preparer(ACHATS, [incomplet]);
  assert.equal(d.xml, null);
  assert.equal(d.erreurs.length, 1);
  assert.match(d.erreurs[0], /matricule fiscal/);
  assert.match(d.erreurs[0], /adresse/);
  assert.match(d.erreurs[0], /e-mail/);
});

test("declaration TEJ : refusee si le matricule de l'entreprise est invalide", () => {
  const d = preparerDeclarationTej({
    company: { ...ENTREPRISE, tax_id: "" },
    achats: ACHATS,
    getFournisseur: () => FOURNISSEUR_1,
    annee: "2026",
    mois: "11",
  });
  assert.equal(d.xml, null);
  assert.match(d.erreurs[0], /Matricule fiscal de l'entreprise/);
});

test("declaration TEJ : fournisseur identifie par CIN", () => {
  const cin = { ...FOURNISSEUR_1, typeIdentifiant: "CIN", identifiant: "01234567", dateNaissance: "1975-03-20", categorie: "PP" };
  const { xml, erreurs } = preparer([ACHATS[0]], [cin]);
  assert.deepEqual(erreurs, []);
  assert.match(xml, /<CIN>\s*<TypeIdentifiant>2<\/TypeIdentifiant>\s*<Identifiant>01234567<\/Identifiant>\s*<DateNaissance>20\/03\/1975<\/DateNaissance>\s*<CategorieContribuable>PP<\/CategorieContribuable>\s*<\/CIN>/);
});
