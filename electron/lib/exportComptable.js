"use strict";

// Export mensuel pour le comptable (demande du 22/12/2026) : les factures de
// vente et les factures d'achat COCHEES par l'utilisateur (onglets Factures
// et Achats) partent dans une seule archive ZIP :
//
//   Journal des ventes/   PDF de chaque facture + Journal des ventes.csv/.xlsx
//   Journal des achats/   Journal des achats.csv/.xlsx (+ anciennes photos)
//
// On ne prend pas "toutes les factures du mois" : une facture peut etre
// redigee sans etre encore livree, donc pas encore a declarer. C'est
// l'utilisateur qui coche ce qu'il envoie ; une fois exportee, la facture
// garde la date d'envoi (champ `comptable` des enregistrements, voir
// invoices.js / achats.js, setComptable).
//
// Ce module ne contient que des fonctions pures (lignes des journaux, CSV,
// classeur, ZIP) : la lecture des donnees et l'ecriture du fichier restent
// dans main.js. Teste par test/export-comptable.test.js.

const DOSSIER_VENTES = "Journal des ventes";
const DOSSIER_ACHATS = "Journal des achats";

// Mentions obligatoires d'une facture (art. 18 du Code de la TVA) reprises
// dans le journal des ventes : date, numero, identite et matricule fiscal du
// client, montants HT, FODEC, TVA (taux et montant), droit de timbre, TTC.
const COLONNES_VENTES = [
  { cle: "date", titre: "Date" },
  { cle: "numero", titre: "N° facture" },
  { cle: "codeClient", titre: "Code client" },
  { cle: "client", titre: "Client" },
  { cle: "mfClient", titre: "Matricule fiscal client" },
  { cle: "adresseClient", titre: "Adresse client" },
  { cle: "ht", titre: "Total HT", montant: true },
  { cle: "fodec", titre: "FODEC", montant: true },
  { cle: "baseTva", titre: "Base TVA", montant: true },
  { cle: "tauxTva", titre: "Taux TVA (%)", taux: true },
  { cle: "tva", titre: "Montant TVA", montant: true },
  { cle: "ttc", titre: "Total TTC", montant: true },
  { cle: "timbre", titre: "Droit de timbre", montant: true },
  { cle: "net", titre: "Net à payer", montant: true },
  { cle: "fichier", titre: "Fichier PDF" },
];

const COLONNES_ACHATS = [
  { cle: "date", titre: "Date" },
  { cle: "numero", titre: "N° facture fournisseur" },
  { cle: "fournisseur", titre: "Fournisseur" },
  { cle: "identifiant", titre: "Matricule fiscal / CIN" },
  { cle: "adresse", titre: "Adresse fournisseur" },
  { cle: "ht", titre: "Montant HT", montant: true },
  { cle: "tauxTva", titre: "Taux TVA (%)", taux: true },
  { cle: "tva", titre: "Montant TVA", montant: true },
  { cle: "ttc", titre: "Total TTC", montant: true },
  { cle: "timbre", titre: "Droit de timbre", montant: true },
  { cle: "total", titre: "Total facture", montant: true },
  { cle: "tauxRs", titre: "Retenue à la source (%)", taux: true },
  { cle: "retenue", titre: "Montant retenue", montant: true },
  { cle: "net", titre: "Net à payer", montant: true },
  { cle: "fichier", titre: "Photo" },
];

function arrondi3(n) {
  const v = Number(n);
  return Number.isFinite(v) ? Math.round(v * 1000) / 1000 : 0;
}

function texte(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function parDateEtNumero(a, b) {
  return (
    String(a.date || "").localeCompare(String(b.date || "")) ||
    String(a.numero || "").localeCompare(String(b.numero || ""), "fr", { numeric: true })
  );
}

// factures : enregistrements de invoices.js ; totauxDe(f) : memes totaux que
// le PDF (calculerTotaux, voir main.js) ; tauxDe(f) : taux de TVA en % ;
// nomFichierDe(f) : nom du PDF dans le dossier Journal des ventes.
function lignesJournalVentes(factures, { totauxDe, tauxDe, nomFichierDe }) {
  return [...factures].sort(parDateEtNumero).map((f) => {
    const t = totauxDe(f) || {};
    const client = f.client || {};
    const ht = arrondi3(t.ht);
    const fodec = arrondi3(t.fodec);
    return {
      date: f.date || "",
      numero: texte(f.numero),
      codeClient: texte(client.code),
      client: texte(client.nom),
      mfClient: texte(client.matriculeFiscal),
      adresseClient: texte(client.adresse),
      ht,
      fodec,
      baseTva: arrondi3(ht + fodec),
      tauxTva: Number(tauxDe(f)) || 0,
      tva: arrondi3(t.tva),
      ttc: arrondi3(t.ttc),
      timbre: arrondi3(t.timbre),
      net: arrondi3(t.totalGeneral ?? t.ttc),
      fichier: nomFichierDe ? nomFichierDe(f) : "",
    };
  });
}

// achats : enregistrements de achats.js ; montantsAchat/retenueAchat : voir
// lib/retenueAchats.js (memes calculs que l'ecran Achats et l'export TEJ).
function lignesJournalAchats(achats, { getFournisseur, montantsAchat, retenueAchat, nomPhotoDe }) {
  return [...achats]
    .map((a) => ({ ...a, numero: a.numeroFacture }))
    .sort(parDateEtNumero)
    .map((a) => {
      const f = getFournisseur(a.fournisseurId) || null;
      const m = montantsAchat(a);
      const rs = retenueAchat(a, f);
      const identifiant = f
        ? f.typeIdentifiant === "CIN"
          ? `CIN ${texte(f.identifiant)}`
          : texte(f.identifiant)
        : "";
      return {
        date: a.date || "",
        numero: texte(a.numeroFacture),
        fournisseur: texte(f?.nom),
        identifiant,
        adresse: texte(f?.adresse),
        ht: m.htM / 1000,
        tauxTva: m.tauxTVA,
        tva: m.tvaM / 1000,
        ttc: m.ttcM / 1000,
        timbre: m.timbreM / 1000,
        total: m.totalM / 1000,
        tauxRs: rs.applique && rs.taux !== null ? rs.taux : 0,
        retenue: rs.montantRSM / 1000,
        net: (m.totalM - rs.montantRSM) / 1000,
        fichier: nomPhotoDe ? nomPhotoDe(a) : "",
      };
    });
}

// Ligne "TOTAL" sous le tableau (sommes des colonnes de montants).
function ligneTotal(colonnes, lignes) {
  const total = {};
  for (const c of colonnes) {
    if (c.montant) total[c.cle] = arrondi3(lignes.reduce((s, l) => s + (Number(l[c.cle]) || 0), 0));
    else total[c.cle] = "";
  }
  total[colonnes[0].cle] = "TOTAL";
  return total;
}

function dateFr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(iso || "");
}

// CSV pour Excel en francais : separateur ";", virgule decimale, montants a
// 3 decimales (millimes), dates JJ/MM/AAAA, BOM UTF-8 pour que l'arabe
// s'affiche correctement a l'ouverture.
function versCsv(colonnes, lignes) {
  const echapper = (v) => {
    const s = String(v ?? "");
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cellule = (c, l) => {
    const v = l[c.cle];
    if (c.cle === "date") return dateFr(v);
    if (c.montant) return v === "" ? "" : Number(v || 0).toFixed(3).replace(".", ",");
    if (c.taux) return v === "" ? "" : String(v).replace(".", ",");
    return v;
  };
  const toutes = [...lignes, ligneTotal(colonnes, lignes)];
  const contenu = [
    colonnes.map((c) => echapper(c.titre)).join(";"),
    ...toutes.map((l) => colonnes.map((c) => echapper(cellule(c, l))).join(";")),
  ].join("\r\n");
  return `\uFEFF${contenu}\r\n`;
}

// Classeur Excel (une feuille) : vraies valeurs numeriques au format
// 0,000, vraies dates, ligne de total en bas.
function versXlsx(XLSX, nomFeuille, colonnes, lignes) {
  const toutes = [...lignes, ligneTotal(colonnes, lignes)];
  const aoa = [
    colonnes.map((c) => c.titre),
    ...toutes.map((l) =>
      colonnes.map((c) => {
        const v = l[c.cle];
        if (c.cle === "date" && /^\d{4}-\d{2}-\d{2}/.test(String(v || ""))) {
          // Numero de serie Excel (jours depuis le 30/12/1899) : une vraie
          // date, sans decalage de fuseau horaire.
          const [a, m, j] = String(v).slice(0, 10).split("-").map(Number);
          return { t: "n", v: (Date.UTC(a, m - 1, j) - Date.UTC(1899, 11, 30)) / 86400000, z: "dd/mm/yyyy" };
        }
        return v;
      })
    ),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const plage = XLSX.utils.decode_range(ws["!ref"]);
  for (let r = 1; r <= plage.e.r; r++) {
    colonnes.forEach((c, ci) => {
      const cell = ws[XLSX.utils.encode_cell({ r, c: ci })];
      if (!cell) return;
      if (c.montant && cell.t === "n") cell.z = "#,##0.000";
    });
  }
  ws["!cols"] = colonnes.map((c) => ({
    wch: Math.min(Math.max(c.titre.length, ...toutes.map((l) => String(l[c.cle] ?? "").length)) + 2, 50),
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, nomFeuille.slice(0, 31));
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx", compression: true });
}

// Mois le plus recent parmi les documents (pour nommer l'archive), ex.
// "2026-12" ; a defaut, le mois en cours.
function moisReference(documents) {
  const mois = documents.map((d) => String(d.date || "").slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  return mois.length ? mois[mois.length - 1] : new Date().toISOString().slice(0, 7);
}

// Assemble l'archive. fichiersVentes / fichiersAchats : [{ nom, contenu }]
// (PDF, photos) deja lus ; XLSX et AdmZip injectes (le module reste pur et
// testable sans Electron).
function construireZip({ AdmZip, XLSX, lignesVentes, lignesAchats, fichiersVentes = [], fichiersAchats = [] }) {
  const zip = new AdmZip();
  const ajouter = (dossier, nom, contenu) => zip.addFile(`${dossier}/${nom}`, Buffer.isBuffer(contenu) ? contenu : Buffer.from(contenu));
  // Dossiers toujours presents, meme vides (aucune vente ou aucun achat coche).
  zip.addFile(`${DOSSIER_VENTES}/`, Buffer.alloc(0));
  zip.addFile(`${DOSSIER_ACHATS}/`, Buffer.alloc(0));
  ajouter(DOSSIER_VENTES, `${DOSSIER_VENTES}.csv`, versCsv(COLONNES_VENTES, lignesVentes));
  ajouter(DOSSIER_VENTES, `${DOSSIER_VENTES}.xlsx`, versXlsx(XLSX, "Ventes", COLONNES_VENTES, lignesVentes));
  for (const f of fichiersVentes) ajouter(DOSSIER_VENTES, f.nom, f.contenu);
  ajouter(DOSSIER_ACHATS, `${DOSSIER_ACHATS}.csv`, versCsv(COLONNES_ACHATS, lignesAchats));
  ajouter(DOSSIER_ACHATS, `${DOSSIER_ACHATS}.xlsx`, versXlsx(XLSX, "Achats", COLONNES_ACHATS, lignesAchats));
  for (const f of fichiersAchats) ajouter(DOSSIER_ACHATS, f.nom, f.contenu);
  return zip.toBuffer();
}

module.exports = {
  DOSSIER_VENTES,
  DOSSIER_ACHATS,
  COLONNES_VENTES,
  COLONNES_ACHATS,
  lignesJournalVentes,
  lignesJournalAchats,
  versCsv,
  versXlsx,
  moisReference,
  construireZip,
};
