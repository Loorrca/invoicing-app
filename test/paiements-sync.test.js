"use strict";

// Synchronisation des paiements entre postes (7/12/2026) : operations
// BIATNET importees sur un seul poste, verifications et associations
// manuelles faites sur n'importe lequel. Chaque "poste" est simule par un
// dossier de donnees separe ; la fusion est celle de la synchronisation
// Drive (syncMerge.fusionnerParId).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const payments = require("../electron/payments");
const activite = require("../electron/lib/activityImports");
const { fusionnerParId } = require("../electron/lib/syncMerge");

const C = "c1";

function poste(contenuOverrides) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "paiements-sync-"));
  if (contenuOverrides !== undefined) {
    fs.writeFileSync(path.join(dir, "payments-overrides.json"), JSON.stringify(contenuOverrides));
  }
  return dir;
}

// Bascule l'etat (module unique) sur un poste donne.
function sur(dir) {
  payments.initPayments(dir, dir);
}

function etat() {
  return { overrides: payments.listAllOverridesForSync(), operations: activite.listAllForSync() };
}

function synchroniser(a, b) {
  sur(a);
  const ea = etat();
  sur(b);
  const eb = etat();
  // Comme sur Drive, chaque poste fusionne SA copie avec celle de l'autre
  // (l'ordre des enregistrements differe donc d'un poste a l'autre).
  sur(a);
  payments.remplacerTousLesOverrides(fusionnerParId(ea.overrides, eb.overrides));
  activite.remplacerTout(fusionnerParId(ea.operations, eb.operations));
  sur(b);
  payments.remplacerTousLesOverrides(fusionnerParId(eb.overrides, ea.overrides));
  activite.remplacerTout(fusionnerParId(eb.operations, ea.operations));
}

function decisions(dir) {
  sur(dir);
  return payments
    .listAllOverridesForSync()
    .filter((r) => !r.deletedAt)
    .map((r) => `${r.cle}=${r.valeur}`)
    .sort();
}

const pause = () => new Promise((r) => setTimeout(r, 5));

test("ancien format du fichier repris tel quel", () => {
  const dir = poste({ [C]: { "f1::import-activite::k1": "confirmed", "f2::import-activite::k2": "manual" } });
  assert.deepEqual(decisions(dir), ["f1::import-activite::k1=confirmed", "f2::import-activite::k2=manual"]);
});

test("une verification faite sur un poste arrive sur l'autre", () => {
  const a = poste();
  const b = poste();
  sur(a);
  payments.verifyPayment(C, "f1", "import-activite::k1", true);
  synchroniser(a, b);
  assert.deepEqual(decisions(b), ["f1::import-activite::k1=confirmed"]);
});

test("retirer une verification sur l'autre poste ne la fait pas revenir", async () => {
  const a = poste();
  const b = poste();
  sur(a);
  payments.verifyPayment(C, "f1", "import-activite::k1", true);
  synchroniser(a, b);
  await pause();
  sur(b);
  payments.verifyPayment(C, "f1", "import-activite::k1", false);
  synchroniser(a, b);
  assert.deepEqual(decisions(a), []);
  assert.deepEqual(decisions(b), []);
});

test("association manuelle : la plus recente gagne si deux postes ont choisi differemment", async () => {
  const a = poste();
  const b = poste();
  sur(a);
  payments.manualMatch(C, "f1", "import-activite::k1", true);
  await pause();
  sur(b);
  payments.manualMatch(C, "f1", "import-activite::k2", true);
  synchroniser(a, b);
  // Les deux liens existent dans les donnees, mais un seul compte : le plus recent.
  for (const dir of [a, b]) {
    sur(dir);
    activite.fusionnerImport(C, "export.csv", [
      { cle: "k1", dateOperation: "2026-11-02", dateValeur: "2026-11-02", sens: "Credit", montant: 50, reference: "", typeOperation: "VIR", libelle: "A" },
      { cle: "k2", dateOperation: "2026-11-03", dateValeur: "2026-11-03", sens: "Credit", montant: 60, reference: "", typeOperation: "VIR", libelle: "B" },
    ]);
    const res = await payments.scanPayments({ id: C, company_name: "TEST" }, [
      { id: "f1", numero: "2026001", date: "2026-11-01", client: "Client", totaux: { ht: 84, ttc: 100 } },
    ]);
    const ligne = res.rows.find((r) => r.invoiceId === "f1");
    assert.equal(ligne.associationManuelle, true);
    assert.equal(ligne.operationKey, "import-activite::k2");
  }
});

test("operations BIATNET importees sur un poste : connues de l'autre sans import", () => {
  const a = poste();
  const b = poste();
  sur(a);
  const ops = [
    { cle: "k1", dateOperation: "2026-11-02", dateValeur: "2026-11-02", sens: "Credit", montant: 3660, reference: "R1", typeOperation: "VIR", libelle: "VIR RECU" },
    { cle: "k2", dateOperation: "2026-11-05", dateValeur: "2026-11-05", sens: "Credit", montant: 120.5, reference: "R2", typeOperation: "VIR", libelle: "VIR RECU" },
  ];
  // meme chemin que importActivityFile, sans passer par un vrai fichier CSV
  activite.fusionnerImport(C, "export.csv", ops);
  synchroniser(a, b);
  sur(b);
  assert.equal(activite.aDesOperationsImportees(C), true);
  assert.deepEqual(activite.operationsImportees(C).map((o) => o.cle), ["k1", "k2"]);
  assert.equal(activite.dernierImport(C).nomFichier, "export.csv");
  // reimporter sur l'autre poste n'ajoute rien en double
  const r = activite.fusionnerImport(C, "export.csv", ops);
  assert.equal(r.nouvelles, 0);
});
