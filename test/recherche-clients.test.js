"use strict";

// Recherche "intelligente" des clients (arabe <-> latin) : onglet Factures,
// onglet Clients, bons de livraison et case Client d'une nouvelle facture
// utilisent tous src/utils/translitteration.js. Cas reels signales.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let mod;
test.before(async () => {
  // Le fichier est un module ES (code de l'interface) : copie en .mjs pour l'importer ici.
  const copie = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "recherche-")), "translitteration.mjs");
  fs.copyFileSync(path.join(__dirname, "..", "src", "utils", "translitteration.js"), copie);
  mod = await import("file://" + copie);
});

const trouve = (nom, q) => mod.correspondTranslitteration(nom, q);

test("ولاية سوسة : wilayet / sousse dans toutes les graphies", () => {
  for (const q of ["wilayet soussa", "wilayet sousse", "wileyat sousa", "wilyet", "wileyat", "wilaya", "sousse", "sousa", "soussa", "susa", "gouvernorat sousse", "ولاية سوسة"]) {
    assert.equal(trouve("ولاية سوسة", q), true, q);
  }
});

test("cas deja couverts avant", () => {
  assert.equal(trouve("بلدية التضامن", "tadhamen"), true);
  assert.equal(trouve("بلدية التضامن", "tadamen"), true);
  assert.equal(trouve("المستشفى المحلي بقلعة سنان", "sinan"), true);
  assert.equal(trouve("المستشفى المحلي بقلعة سنان", "hopital"), true);
  assert.equal(trouve("بلدية وادي الليل", "oued ellil"), true);
  assert.equal(trouve("بلدية وادي الليل", "wedellil"), true);
  assert.equal(trouve("بلدية وادي الليل", "commune"), true);
  assert.equal(trouve("المندوبية الجهوية للتربية بالمنستير", "monastir"), true);
});

test("moins de resultats sans rapport", () => {
  assert.equal(trouve("وزارة التعليم العالي و البحث العلمي", "monastir"), false); // ministere != monastir
  assert.equal(trouve("المندوبية الجهوية للتربية بالمنستير", "wilayet"), false);
  assert.equal(trouve("Société Nationale de Distribution de Pétrole", "sousse"), false);
  assert.equal(trouve("Municipalité Gaafour", "kef"), false);
});
