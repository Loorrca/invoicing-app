"use strict";

// Retenue a la source sur les ACHATS (factures fournisseurs) - a ne pas
// confondre avec electron/lib/retenue.js, qui explique la retenue subie sur
// les factures de VENTE (rapprochement des virements recus), pour l'export
// des certificats vers la plateforme TEJ (voir electron/lib/tejXml.js). Demande du
// 4/12/2026.
//
// DUPLIQUE A L'IDENTIQUE dans src/utils/retenueAchats.js (cote renderer :
// l'ecran Achats affiche le meme calcul en direct ; ici, cote main, export
// XML TEJ) — meme contrainte main/renderer
// que electron/lib/taxRates.js. Toute modification ici doit etre reportee
// la-bas, et inversement.
//
// Regle appliquee : retenue sur les acquisitions de marchandises, materiel,
// equipements et services d'un montant TTC (TVA comprise, hors timbre
// fiscal) >= 1 000 DT, au taux correspondant au regime fiscal du
// fournisseur. Codes d'operation TEJ (cahier des charges TEJ, sept. 2026) :
// RS7_000001 1,5 %, RS7_000002 1 %, RS7_000003 0,5 %, RS7_000006 0 %
// (beneficiaire exonere). A FAIRE CONFIRMER par le comptable : le libelle
// officiel des codes mentionne encore les anciens taux d'IS (15 %/10 %).

const SEUIL_RETENUE_TTC = 1000;

const REGIMES_RS = [
  { id: "1.5", taux: 1.5, libelle: "1,5 % — personne physique, ou société à l'IS 35 % / 40 %" },
  { id: "1", taux: 1, libelle: "1 % — société soumise à l'IS au taux de 20 %" },
  { id: "0.5", taux: 0.5, libelle: "0,5 % — société à l'IS 10 %, ou personne physique (déduction des 2/3)" },
  { id: "0", taux: 0, libelle: "0 % — exonéré (attestation de non-retenue)" },
  { id: "non_soumis", taux: null, libelle: "Non soumis — eau, électricité, gaz, téléphone, journaux" },
];

const CODES_PAR_TAUX = { "1.5": "RS7_000001", "1": "RS7_000002", "0.5": "RS7_000003", "0": "RS7_000006" };

const TAUX_RS_POSSIBLES = [1.5, 1, 0.5, 0];

const TAUX_TVA_ACHAT = [19, 13, 7, 0];

function codeOperationPourTaux(taux) {
  if (taux === null || taux === undefined || !Number.isFinite(Number(taux))) return null;
  return CODES_PAR_TAUX[String(Number(taux))] || null;
}

function enMillimes(montant) {
  const v = Number(montant);
  return Number.isFinite(v) ? Math.round(v * 1000) : 0;
}

// Ventilation HT/TVA d'un achat a partir de son montant total (seul montant
// saisi/devine par l'OCR), du timbre fiscal eventuel et du taux de TVA de
// la facture fournisseur. Tout en millimes (entiers), pour coller au format
// TEJ et eviter les erreurs d'arrondi.
function montantsAchat(achat) {
  const totalM = enMillimes(achat?.montant);
  const timbreM = Math.min(Math.max(enMillimes(achat?.timbre), 0), Math.max(totalM, 0));
  const tauxTVA = Number.isFinite(Number(achat?.tauxTVA)) && achat?.tauxTVA !== "" && achat?.tauxTVA !== null
    ? Number(achat.tauxTVA)
    : 19;
  const ttcM = Math.max(totalM - timbreM, 0);
  const htM = Math.round(ttcM / (1 + tauxTVA / 100));
  const tvaM = ttcM - htM;
  return { totalM, timbreM, tauxTVA, htM, tvaM, ttcM };
}

// Retenue effectivement appliquee a un achat : calcul automatique (seuil +
// regime du fournisseur), sauf si l'utilisateur l'a forcee a la main sur
// cet achat (achat.retenueManuelle = { applique, taux }).
//   -> { applique, taux (null si inconnu), code, montantRSM, netM,
//        automatique, probleme }
function retenueAchat(achat, fournisseur) {
  const { ttcM } = montantsAchat(achat);
  let applique;
  let taux;
  let automatique = true;
  let probleme = "";

  if (achat?.retenueManuelle && typeof achat.retenueManuelle === "object") {
    automatique = false;
    applique = !!achat.retenueManuelle.applique;
    taux = applique ? Number(achat.retenueManuelle.taux) : null;
    if (applique && !Number.isFinite(taux)) {
      taux = null;
      probleme = "taux de retenue à choisir";
    }
  } else {
    const regime = REGIMES_RS.find((r) => r.id === fournisseur?.regimeRS) || null;
    if (regime && regime.taux === null) {
      applique = false;
      taux = null;
    } else {
      applique = ttcM >= SEUIL_RETENUE_TTC * 1000;
      taux = regime ? regime.taux : null;
      if (applique && !fournisseur) probleme = "fournisseur à choisir";
      else if (applique && !regime) probleme = "taux de retenue du fournisseur à définir";
    }
  }

  const montantRSM = applique && taux !== null ? Math.round((ttcM * taux) / 100) : 0;
  return {
    applique,
    taux,
    code: applique ? codeOperationPourTaux(taux) : null,
    montantRSM,
    netM: ttcM - montantRSM,
    automatique,
    probleme,
  };
}

module.exports = {
  SEUIL_RETENUE_TTC,
  REGIMES_RS,
  TAUX_RS_POSSIBLES,
  TAUX_TVA_ACHAT,
  codeOperationPourTaux,
  enMillimes,
  montantsAchat,
  retenueAchat,
};
