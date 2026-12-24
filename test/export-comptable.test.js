"use strict";

// Export mensuel pour le comptable (22/12/2026) : journaux des ventes et des
// achats (CSV + XLSX) et archive ZIP a deux dossiers, uniquement pour les
// documents coches ; la case et la date d'envoi survivent a la modification
// d'une facture ou d'un achat.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");
const XLSX = require("xlsx");

const ec = require("../electron/lib/exportComptable");
const { calculerTotaux, tauxTvaFacture } = require("../electron/lib/invoiceTemplate");
const { montantsAchat, retenueAchat } = require("../electron/lib/retenueAchats");
const invoicesStore = require("../electron/invoices");
const achatsStore = require("../electron/achats");

const FACTURES = [
  {
    id: "f2",
    numero: "2026041",
    date: "2026-12-10",
    client: { code: "037", nom: "المستشفى المحلي بالسبيخة", matriculeFiscal: "1234567/A", adresse: "Sbikha; Kairouan" },
    avecFodec: true,
    avecTimbre: true,
    timbre: 1,
    tauxTva: 19,
    lignes: [{ quantite: 10, prixUnitaire: 100 }],
  },
  {
    id: "f1",
    numero: "2026040",
    date: "2026-12-02",
    client: { nom: "Client B" },
    avecFodec: false,
    avecTimbre: false,
    tauxTva: 7,
    lignes: [{ quantite: 1, prixUnitaire: 50 }],
  },
];

const FOURNISSEURS = {
  s1: { id: "s1", nom: "Tissus du Sahel", typeIdentifiant: "MF", identifiant: "7654321B", adresse: "Sousse", regimeRS: "1.5" },
};

const ACHATS = [
  { id: "a1", date: "2026-12-05", montant: 1191, timbre: 1, tauxTVA: 19, fournisseurId: "s1", numeroFacture: "F-88", entrepriseId: "c1" },
];

function lignesVentes() {
  return ec.lignesJournalVentes(FACTURES, {
    totauxDe: (f) => calculerTotaux(f.lignes, f.avecFodec !== false, !!f.avecTimbre, f.timbre, !!f.prixImposesTtc, tauxTvaFacture(f)),
    tauxDe: tauxTvaFacture,
    nomFichierDe: (f) => `facture-${f.numero}.pdf`,
  });
}

function lignesAchats() {
  return ec.lignesJournalAchats(ACHATS, {
    getFournisseur: (id) => FOURNISSEURS[id] || null,
    montantsAchat,
    retenueAchat,
  });
}

test("journal des ventes : mentions legales, tri par date, totaux du PDF", () => {
  const l = lignesVentes();
  assert.deepEqual(l.map((x) => x.numero), ["2026040", "2026041"]);
  const f = l[1];
  assert.equal(f.mfClient, "1234567/A");
  assert.equal(f.ht, 1000);
  assert.equal(f.fodec, 10);
  assert.equal(f.baseTva, 1010);
  assert.equal(f.tauxTva, 19);
  assert.equal(f.tva, 191.9);
  assert.equal(f.ttc, 1201.9);
  assert.equal(f.timbre, 1);
  assert.equal(f.net, 1202.9);
  assert.equal(l[0].tauxTva, 7);
});

test("journal des achats : HT/TVA, retenue 1,5 % et net a payer", () => {
  const [a] = lignesAchats();
  assert.equal(a.fournisseur, "Tissus du Sahel");
  assert.equal(a.identifiant, "7654321B");
  assert.equal(a.ttc, 1190);
  assert.equal(a.ht, 1000);
  assert.equal(a.tva, 190);
  assert.equal(a.tauxRs, 1.5);
  assert.equal(a.retenue, 17.85);
  assert.equal(a.net, 1173.15);
});

test("CSV : ';', virgule decimale, BOM, champ echappe, ligne TOTAL", () => {
  const csv = ec.versCsv(ec.COLONNES_VENTES, lignesVentes());
  assert.ok(csv.startsWith("\uFEFFDate;N° facture;"));
  assert.match(csv, /10\/12\/2026;2026041;037;المستشفى المحلي بالسبيخة;1234567\/A;"Sbikha; Kairouan";1000,000;10,000;1010,000;19;191,900;1201,900;1,000;1202,900;facture-2026041\.pdf/);
  assert.match(csv, /\r\nTOTAL;;;;;;1050,000;/);
});

test("ZIP : deux dossiers, journaux CSV + XLSX, PDF dans les ventes", () => {
  const buf = ec.construireZip({
    AdmZip,
    XLSX,
    lignesVentes: lignesVentes(),
    lignesAchats: lignesAchats(),
    fichiersVentes: [{ nom: "facture-2026041.pdf", contenu: Buffer.from("%PDF-1.4") }],
  });
  const zip = new AdmZip(buf);
  const noms = zip.getEntries().map((e) => e.entryName).sort();
  assert.deepEqual(noms, [
    "Journal des achats/",
    "Journal des achats/Journal des achats.csv",
    "Journal des achats/Journal des achats.xlsx",
    "Journal des ventes/",
    "Journal des ventes/Journal des ventes.csv",
    "Journal des ventes/Journal des ventes.xlsx",
    "Journal des ventes/facture-2026041.pdf",
  ]);
  const wb = XLSX.read(zip.readFile("Journal des ventes/Journal des ventes.xlsx"));
  const lignes = XLSX.utils.sheet_to_json(wb.Sheets.Ventes, { header: 1 });
  assert.equal(lignes.length, 4); // en-tete + 2 factures + total
  assert.equal(lignes[2][11], 1201.9);
  assert.equal(lignes[3][0], "TOTAL");
  const achats = XLSX.read(zip.readFile("Journal des achats/Journal des achats.xlsx"));
  assert.equal(XLSX.utils.sheet_to_json(achats.Sheets.Achats, { header: 1 })[1][12], 17.85);
});

test("moisReference : mois le plus recent des documents", () => {
  assert.equal(ec.moisReference([{ date: "2026-11-30" }, { date: "2026-12-02" }, { date: "" }]), "2026-12");
});

test("case cochee et date d'envoi : conservees a la modification, tombstone ignore", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "comptable-"));
  invoicesStore.initInvoices(dir);
  const f = invoicesStore.addInvoice({ companyId: "c1", numero: "2026001", date: "2026-12-01" });
  invoicesStore.setComptable(f.id, { aEnvoyer: true });
  invoicesStore.updateInvoice(f.id, { numero: "2026001", lignes: [] });
  assert.deepEqual(invoicesStore.getInvoice(f.id).comptable, { aEnvoyer: true, envoyeLe: "" });
  invoicesStore.setComptable(f.id, { aEnvoyer: false, envoyeLe: "2026-12-22" });
  assert.deepEqual(invoicesStore.getInvoice(f.id).comptable, { aEnvoyer: false, envoyeLe: "2026-12-22" });
  invoicesStore.deleteInvoice(f.id);
  assert.equal(invoicesStore.setComptable(f.id, { aEnvoyer: true }), null);

  achatsStore.initAchats(dir);
  const a = achatsStore.addAchat({ date: "2026-12-05", montant: 10, entrepriseId: "c1" });
  achatsStore.setComptable(a.id, { aEnvoyer: true });
  achatsStore.updateAchat(a.id, { montant: 12 });
  const relu = achatsStore.listAchats().find((x) => x.id === a.id);
  assert.equal(relu.montant, 12);
  assert.deepEqual(relu.comptable, { aEnvoyer: true, envoyeLe: "" });
});

test("XLSX : dates Excel sans decalage horaire", () => {
  const buf = ec.versXlsx(XLSX, "Ventes", ec.COLONNES_VENTES, lignesVentes());
  const ws = XLSX.read(buf).Sheets.Ventes;
  assert.equal(ws.A2.v, 46358); // 02/12/2026
  assert.equal(ws.A2.z || ws.A2.w, ws.A2.z ? "dd/mm/yyyy" : "02/12/2026");
});
