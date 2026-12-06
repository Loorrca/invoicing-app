"use strict";

// Tests des calculs d'argent des factures (electron/lib/invoiceTemplate.js) :
// totaux HT/FODEC/TVA/TTC au millime pres, timbre, mode "Prix TTC imposes",
// taux de TVA reglable, montant en toutes lettres. Lances par `npm test`
// (Node.js, sans dependance) et avant chaque construction de l'installeur.
//
// Les valeurs attendues sont calculees a la main (ou reprises de factures
// reellement emises), JAMAIS recopiees depuis le resultat du code : un test
// qui se contente de figer la sortie actuelle ne detecterait pas une erreur
// deja presente.

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  calculerTotaux,
  tauxTvaFacture,
  renderInvoiceHtml,
} = require("../electron/lib/invoiceTemplate");
const { montantEnLettresDT } = require("../electron/lib/numberToWords");

const L = (quantite, prixUnitaire) => ({ quantite, prixUnitaire });

test("facture simple avec FODEC : 2 x 12,500 + 3 x 15,700", () => {
  // HT 72,100 ; FODEC 1 % = 0,721 ; TVA 19 % de 72,821 = 13,83599 -> 13,836
  // TTC = 72,100 + 0,721 + 13,83599 = 86,65699 -> 86,657
  const t = calculerTotaux([L(2, 12.5), L(3, 15.7)], true, false, 0, false);
  assert.deepEqual(t, { ht: 72.1, fodec: 0.721, tva: 13.836, ttc: 86.657, timbre: 0, totalGeneral: 86.657 });
});

test("le timbre fiscal s'ajoute au TTC sans etre taxe", () => {
  const t = calculerTotaux([L(2, 12.5), L(3, 15.7)], true, true, 1, false);
  assert.equal(t.ttc, 86.657);
  assert.equal(t.timbre, 1);
  assert.equal(t.totalGeneral, 87.657);
});

test("sans FODEC : 10 x 45,000", () => {
  const t = calculerTotaux([L(10, 45)], false, false, 0, false);
  assert.deepEqual(t, { ht: 450, fodec: 0, tva: 85.5, ttc: 535.5, timbre: 0, totalGeneral: 535.5 });
});

test("FODEC et TVA appliques une seule fois sur le total (100 x 6,4 + 200 x 4)", () => {
  // Exemple du commentaire de calculerTotaux : HT 1 440 ; FODEC 14,4 ;
  // TVA 19 % de 1 454,4 = 276,336 ; TTC 1 730,736 exactement.
  const t = calculerTotaux([L(100, 6.4), L(200, 4)], true, false, 0, false);
  assert.deepEqual(t, { ht: 1440, fodec: 14.4, tva: 276.336, ttc: 1730.736, timbre: 0, totalGeneral: 1730.736 });
});

test("un prix unitaire a 4 decimales est arrondi au millime avant la quantite", () => {
  // 16,2304 -> 16,230 (comme imprime en P.U.HT) ; 100 x 16,230 = 1 623,000
  const t = calculerTotaux([L(100, 16.2304)], false, false, 0, false);
  assert.equal(t.ht, 1623);
});

test("Prix TTC imposes : facture 2026130 (TEXBANNER) retombe exactement sur 3 660,000", () => {
  // Facture reellement emise : 200 x 6,150 + 50 x 28,000 + 50 x 7,600 +
  // 50 x 13,000 TTC imposes, avec FODEC. Totaux imprimes : P.T.H.T 3 045,178 ;
  // FODEC 30,452 ; TVA 584,370 ; TOTAL T.T.C 3 660,000.
  const t = calculerTotaux([L(200, 6.15), L(50, 28), L(50, 7.6), L(50, 13)], true, false, 0, true);
  assert.deepEqual(t, { ht: 3045.178, fodec: 30.452, tva: 584.37, ttc: 3660, timbre: 0, totalGeneral: 3660 });
});

test("Prix TTC imposes : Qte x P.U.TTC = TTC au millime pres, quelle que soit la quantite", () => {
  for (const [quantite, prix] of [
    [1, 19.23],
    [7, 3.333],
    [100, 19.23],
    [333, 0.997],
    [1250, 12.345],
  ]) {
    for (const avecFodec of [true, false]) {
      const t = calculerTotaux([L(quantite, prix)], avecFodec, false, 0, true);
      const attendu = Math.round(quantite * prix * 1000) / 1000;
      assert.equal(t.ttc, attendu, `${quantite} x ${prix} (FODEC ${avecFodec})`);
    }
  }
});

test("taux de TVA reglable : 7 % sur 100,000 HT sans FODEC", () => {
  const t = calculerTotaux([L(1, 100)], false, false, 0, false, 7);
  assert.deepEqual(t, { ht: 100, fodec: 0, tva: 7, ttc: 107, timbre: 0, totalGeneral: 107 });
});

test("taux de TVA d'une facture : 19 % par defaut, sinon celui enregistre", () => {
  assert.equal(tauxTvaFacture({}), 19);
  assert.equal(tauxTvaFacture({ tauxTva: null }), 19);
  assert.equal(tauxTvaFacture({ tauxTva: "" }), 19);
  assert.equal(tauxTvaFacture({ tauxTva: 150 }), 19);
  assert.equal(tauxTvaFacture({ tauxTva: -1 }), 19);
  assert.equal(tauxTvaFacture({ tauxTva: 7 }), 7);
  assert.equal(tauxTvaFacture({ tauxTva: 0 }), 0);
  assert.equal(tauxTvaFacture({ tauxTva: 13 }), 13);
});

test("le PDF affiche le bon taux de TVA et le bon montant en lettres", () => {
  const facture = {
    numero: "TEST-1",
    date: "2026-12-02",
    client: { nom: "Client test" },
    avecFodec: true,
    prixImposesTtc: true,
    lignes: [L(200, 6.15), L(50, 28), L(50, 7.6), L(50, 13)].map((l, i) => ({ ...l, code: `C${i}`, designation: "x" })),
  };
  const company = { company_name: "Test", invoice_template: "classic" };
  const html19 = renderInvoiceHtml(company, facture);
  assert.match(html19, /T\.V\.A 19%/);
  assert.match(html19, /TROIS MILLE SIX CENT SOIXANTE DINARS/);
  const html7 = renderInvoiceHtml(company, { ...facture, tauxTva: 7 });
  assert.match(html7, /T\.V\.A 7%/);
  assert.doesNotMatch(html7, /T\.V\.A 19%/);
});

test("montant en toutes lettres (factures reelles)", () => {
  assert.equal(montantEnLettresDT(3660), "TROIS MILLE SIX CENT SOIXANTE DINARS");
  assert.equal(montantEnLettresDT(87.657), "QUATRE VINGT SEPT DINARS 657 MILLIMES");
  assert.equal(montantEnLettresDT(1038.36), "MILLE TRENTE HUIT DINARS 360 MILLIMES");
  assert.equal(montantEnLettresDT(1415.877), "MILLE QUATRE CENT QUINZE DINARS 877 MILLIMES");
});

// Arrondi au millime le plus proche, demi-millime vers le haut. Erreur
// trouvee par ces tests et corrigee le 6/12/2026 : quand la valeur exacte
// tombait pile sur un demi-millime, le calcul en virgule flottante de
// JavaScript donnait parfois un resultat juste en dessous (2,650 x 0,19 =
// 0,50349999... au lieu de 0,5035) et l'arrondi partait vers le bas. Cas
// reel : factures 2026034/056/057/073 (TVA 47,015 au lieu de 47,016).
test("demi-millime arrondi vers le haut (TVA de 2,650 HT = 0,504)", () => {
  const t = calculerTotaux([L(1, 2.65)], false, false, 0, false);
  assert.equal(t.tva, 0.504); // 2,650 x 19 % = 0,5035 exactement
  const t2 = calculerTotaux([L(1, 245)], true, false, 0, false);
  assert.equal(t2.tva, 47.016); // (245 + 2,45) x 19 % = 47,0155 exactement
  assert.equal(t2.ttc, 294.466);
});

test("demi-millime : tous les HT de 0,050 a 2 000,000 tombant pile sur un demi-millime de TVA", () => {
  // HT en millimes m, TVA exacte = m x 19 / 100 millimes ; demi-millime
  // exact quand m se termine par 50. Reference calculee en nombres entiers
  // (aucune virgule flottante) : arrondi vers le haut = floor((m*19 + 50) / 100).
  for (let m = 50; m <= 2000000; m += 100) {
    const t = calculerTotaux([L(1, m / 1000)], false, false, 0, false);
    const attendu = Math.floor((m * 19 + 50) / 100) / 1000;
    if (t.tva !== attendu) assert.fail(`HT ${m / 1000} : TVA ${t.tva} au lieu de ${attendu}`);
  }
});
