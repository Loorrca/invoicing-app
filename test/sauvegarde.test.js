"use strict";

// Tests de la sauvegarde / restauration (electron/backup.js) : contenu de
// l'archive, et surtout refus des archives dangereuses (chemins qui
// sortiraient des dossiers de l'application).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const AdmZip = require("adm-zip");
const backup = require("../electron/backup");

function dossiersTemporaires() {
  const racine = fs.mkdtempSync(path.join(os.tmpdir(), "facturation-test-"));
  const userData = path.join(racine, "userData");
  const documents = path.join(racine, "Documents");
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(documents, { recursive: true });
  return { racine, userData, documents, facturation: path.join(documents, "Facturation") };
}

// Archive "fabriquee" : adm-zip nettoie les noms a l'ajout, on force donc le
// nom brut apres coup pour simuler une archive malveillante.
function archive(entrees) {
  const zip = new AdmZip();
  zip.addFile("manifest.json", Buffer.from(JSON.stringify({ app: "invoicing-app", version: 1 })));
  entrees.forEach(([nom, contenu], i) => {
    const provisoire = `tmp-${i}.bin`;
    zip.addFile(provisoire, Buffer.from(contenu));
    zip.getEntry(provisoire).entryName = nom;
  });
  return zip;
}

test("destination d'une entree : seuls les chemins surs sont acceptes", () => {
  const { userData, facturation } = dossiersTemporaires();
  const d = (nom) => backup.destinationRestauration(nom, userData, facturation);

  assert.equal(d("app-data/invoices.json").dest, path.join(userData, "invoices.json"));
  assert.equal(d("app-data/achats.json").dest, path.join(userData, "achats.json"));
  assert.equal(d("documents/Facturation/Factures/TEXBANNER/facture-1.pdf").dest, path.join(facturation, "Factures", "TEXBANNER", "facture-1.pdf"));

  // fichiers que la sauvegarde ne contient jamais : ignores
  assert.equal(d("app-data/drive-sync-key.json").ignore, true);
  assert.equal(d("app-data/sous-dossier/invoices.json").ignore, true);
  assert.equal(d("app-data/../invoices.json").ignore, true);
  assert.equal(d("autre/chose.txt").ignore, true);
  assert.equal(d("manifest.json").ignore, true);

  // sortie du dossier Facturation ou chemin absolu : refus
  assert.ok(d("documents/Facturation/../../evil.txt").refus);
  assert.ok(d("documents/Facturation/Factures/../../../evil.txt").refus);
  assert.ok(d("documents\\Facturation\\..\\..\\evil.txt").refus);
  assert.ok(d("/etc/passwd").refus);
  assert.ok(d("C:/Windows/evil.dll").refus);
  assert.ok(d("documents/Facturation/a\0b").refus);
});

test("une archive avec un chemin dangereux est refusee sans rien ecrire", () => {
  const { racine, userData, documents } = dossiersTemporaires();
  fs.writeFileSync(path.join(userData, "invoices.json"), "[]");
  const zipPath = path.join(racine, "piege.zip");
  archive([
    ["app-data/invoices.json", JSON.stringify([{ id: "remplace" }])],
    ["documents/Facturation/../../evil.txt", "x"],
  ]).writeZip(zipPath);

  backup.initBackup(userData, documents);
  assert.equal(backup.inspectBackup(zipPath).valid, false);
  assert.throws(() => backup.importBackup(zipPath), /refusée/);
  assert.equal(fs.existsSync(path.join(racine, "evil.txt")), false);
  assert.equal(fs.readFileSync(path.join(userData, "invoices.json"), "utf-8"), "[]", "donnees actuelles intactes");
});

test("une cle de synchronisation glissee dans l'archive n'est pas restauree", () => {
  const { racine, userData, documents } = dossiersTemporaires();
  const zipPath = path.join(racine, "cle.zip");
  archive([
    ["app-data/companies.json", JSON.stringify({ companies: [] })],
    ["app-data/drive-sync-key.json", "{\"private_key\":\"pirate\"}"],
  ]).writeZip(zipPath);

  backup.initBackup(userData, documents);
  const r = backup.importBackup(zipPath);
  assert.equal(r.nbFichiersApp, 1);
  assert.equal(fs.existsSync(path.join(userData, "drive-sync-key.json")), false);
});

test("sauvegarde puis restauration : toutes les collections et les PDF reviennent", () => {
  const src = dossiersTemporaires();
  const fichiers = backup.APP_DATA_FILES.filter((f) => f !== "settings.json");
  for (const f of fichiers) {
    const contenu =
      f === "companies.json"
        ? { companies: [{ id: "c1", updatedAt: "2020-01-01" }] }
        : f.endsWith("-overrides.json") || f === "activity-imports.json"
        ? {}
        : [{ id: f, updatedAt: "2020-01-01" }];
    fs.writeFileSync(path.join(src.userData, f), JSON.stringify(contenu));
  }
  fs.mkdirSync(path.join(src.facturation, "Factures", "TEXBANNER"), { recursive: true });
  fs.writeFileSync(path.join(src.facturation, "Factures", "TEXBANNER", "facture-1.pdf"), "pdf");
  for (const f of ["bonsLivraison.json", "stockArticles.json", "stockMouvements.json", "achats.json", "fournisseurs.json"]) {
    assert.ok(fichiers.includes(f), `${f} fait partie de la sauvegarde`);
  }

  backup.initBackup(src.userData, src.documents);
  const zipPath = path.join(src.racine, "sauvegarde.zip");
  const exp = backup.exportBackup(zipPath);
  assert.equal(exp.nbFichiersApp, fichiers.length);
  assert.equal(exp.nbFichiersDocuments, 1);

  const dst = dossiersTemporaires();
  backup.initBackup(dst.userData, dst.documents);
  const imp = backup.importBackup(zipPath);
  assert.equal(imp.nbFichiersApp, fichiers.length);
  assert.equal(fs.readFileSync(path.join(dst.facturation, "Factures", "TEXBANNER", "facture-1.pdf"), "utf-8"), "pdf");
  const achats = JSON.parse(fs.readFileSync(path.join(dst.userData, "achats.json"), "utf-8"));
  assert.equal(achats[0].id, "achats.json");
  assert.ok(achats[0].updatedAt > "2026", "re-estampille pour gagner la prochaine synchronisation");
});
