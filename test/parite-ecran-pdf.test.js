"use strict";

// Certains calculs existent en DEUX exemplaires : cote Electron (PDF, export
// TEJ) et cote ecran (React), car les deux parties de l'application n'ont pas
// le meme systeme de modules. Ces tests verifient que les deux copies donnent
// toujours le meme resultat : si l'une est modifiee sans l'autre, l'ecran
// afficherait un total different de celui imprime sur la facture.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { calculerTotaux } = require("../electron/lib/invoiceTemplate");
const taxRatesElectron = require("../electron/lib/taxRates");

const racine = path.join(__dirname, "..");
// Fins de ligne normalisees : sous Windows, git peut extraire les fichiers en
// CRLF (\r\n), et le \r restant en bout de ligne empechait de retirer les
// commentaires (constate sur la construction GitHub Windows du 6/12/2026).
const lire = (rel) => fs.readFileSync(path.join(racine, rel), "utf-8").replace(/\r\n?/g, "\n");

// Extrait le texte complet d'une fonction `function nom(...) { ... }`.
function extraireFonction(source, nom) {
  const debut = source.indexOf(`function ${nom}(`);
  assert.notEqual(debut, -1, `fonction ${nom} introuvable`);
  let i = source.indexOf("{", source.indexOf(")", debut));
  let profondeur = 0;
  for (; i < source.length; i++) {
    if (source[i] === "{") profondeur++;
    else if (source[i] === "}" && --profondeur === 0) return source.slice(debut, i + 1);
  }
  throw new Error(`fin de ${nom} introuvable`);
}

// Code sans commentaires ni lignes vides, pour comparer deux copies.
function codeSeul(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/\/\/.*$/, "").trimEnd())
    .filter((l) => l.trim() && l.trim() !== '"use strict";')
    .join("\n")
    .replace(/^module\.exports = \{/m, "EXPORT {")
    .replace(/^export \{/m, "EXPORT {");
}

test("taux de TVA et de FODEC identiques cote ecran et cote PDF", () => {
  const src = lire("src/utils/taxRates.js");
  const tva = Number(src.match(/export const TAUX_TVA = ([\d.]+)/)[1]);
  const fodec = Number(src.match(/export const TAUX_FODEC = ([\d.]+)/)[1]);
  assert.equal(tva, taxRatesElectron.TAUX_TVA);
  assert.equal(fodec, taxRatesElectron.TAUX_FODEC);
});

test("retenue sur achats : les deux copies (ecran et export TEJ) ont le meme code", () => {
  assert.equal(codeSeul(lire("src/utils/retenueAchats.js")), codeSeul(lire("electron/lib/retenueAchats.js")));
});

test("totaux de la facture : l'ecran (NewInvoice.jsx) calcule comme le PDF", () => {
  const src = lire("src/pages/NewInvoice.jsx");
  const calculEcran = new Function(
    "TAUX_TVA",
    "TAUX_FODEC",
    `${extraireFonction(src, "round")}\n${extraireFonction(src, "calculerTotaux")}\nreturn calculerTotaux;`
  )(taxRatesElectron.TAUX_TVA, taxRatesElectron.TAUX_FODEC);

  const L = (quantite, prixUnitaire) => ({ quantite, prixUnitaire });
  const cas = [
    [[L(2, 12.5), L(3, 15.7)], true, false, 0, false, 19],
    [[L(2, 12.5), L(3, 15.7)], true, true, 1, false, 19],
    [[L(10, 45)], false, false, 0, false, 19],
    [[L(100, 6.4), L(200, 4)], true, false, 0, false, 19],
    [[L(100, 16.2304)], false, false, 0, false, 19],
    [[L(200, 6.15), L(50, 28), L(50, 7.6), L(50, 13)], true, false, 0, true, 19],
    [[L(7, 3.333), L(1250, 12.345)], false, true, 1, true, 19],
    [[L(1, 100)], false, false, 0, false, 7],
    [[L(3, 99.999)], true, false, 0, false, 13],
  ];
  for (const args of cas) {
    assert.deepEqual(calculEcran(...args), calculerTotaux(...args), JSON.stringify(args));
  }
});
