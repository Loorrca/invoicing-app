"use strict";

// Onglet Devis (14/12/2026) : meme gabarit que la facture, sans lien avec le
// reste, numero facultatif.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { renderInvoiceHtml } = require("../electron/lib/invoiceTemplate");
const devisStore = require("../electron/devis");

const SOCIETE = { id: "c1", company_name: "TEXBANNER", invoice_template: "classic", rib: "0810", siege: "BIAT" };
const DOC = {
  numero: "",
  date: "2026-12-14",
  client: { nom: "Shawki Walha" },
  avecFodec: false,
  tauxTva: 19,
  lignes: [{ code: "", designation: "Drapeau 1.5/1m", quantite: 1, prixUnitaire: 60 }],
};

test("devis : titre DEVIS, pas de N° sans numero, 'le present devis'", () => {
  const html = renderInvoiceHtml(SOCIETE, DOC, { document: "devis" });
  assert.match(html, /<p class="title">DEVIS<\/p>/);
  assert.doesNotMatch(html, /class="numero"/);
  assert.match(html, /Arr&ecirc;t&eacute; le pr&eacute;sent devis/);
  assert.doesNotMatch(html, /<p class="title">FACTURE|pr&eacute;sente facture/);
});

test("devis avec numero : N° affiche", () => {
  const html = renderInvoiceHtml(SOCIETE, { ...DOC, numero: "2026001" }, { document: "devis" });
  assert.match(html, /<p class="numero">N&deg; 2026001<\/p>/);
});

test("facture inchangee par defaut", () => {
  const html = renderInvoiceHtml(SOCIETE, { ...DOC, numero: "2026130" });
  assert.match(html, /<p class="title">FACTURE<\/p>/);
  assert.match(html, /<p class="numero">N&deg; 2026130<\/p>/);
  assert.match(html, /Arr&ecirc;t&eacute;e la pr&eacute;sente facture/);
});

test("numerotation propre aux devis, suppression douce", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "devis-"));
  devisStore.initDevis(dir);
  const annee = String(new Date().getFullYear());
  assert.equal(devisStore.nextNumero("c1"), `${annee}001`);
  const a = devisStore.addDevis({ companyId: "c1", numero: `${annee}001`, date: `${annee}-01-10` });
  devisStore.addDevis({ companyId: "c1", numero: "", date: `${annee}-01-11` }); // sans numero
  assert.equal(devisStore.nextNumero("c1"), `${annee}002`);
  assert.equal(devisStore.listDevis("c1").length, 2);
  devisStore.deleteDevis(a.id);
  assert.equal(devisStore.listDevis("c1").length, 1);
  assert.equal(devisStore.listAllForSync().length, 2); // tombstone garde pour la synchro
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "devis.json"), "utf-8")).length, 2);
});
