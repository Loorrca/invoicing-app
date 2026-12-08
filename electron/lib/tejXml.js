"use strict";

// Generation du fichier XML des certificats de retenue a la source pour la
// plateforme TEJ (tej.finances.gov.tn), a partir des achats d'une entreprise
// sur un mois donne. Demande du 4/12/2026.
//
// Format : "Cahier des charges techniques relatif au depot de fichier des
// certificats de retenue a la source", Ministere des Finances (version de
// septembre 2026, schema VersionSchema="1.0"). Points notables :
//   - un fichier par declarant (entreprise) et par mois de PAIEMENT ; ici la
//     date de paiement = la date de l'achat (choix de l'utilisateur) ;
//   - un certificat (<Certificat>) par achat soumis a retenue, avec une
//     seule <Operation> ;
//   - tous les montants en MILLIMES, entiers, sans separateur ;
//   - MontantTTC = MontantHT + MontantTVA (hors timbre fiscal),
//     MontantRS = MontantTTC x TauxRS, MontantNetServi = TTC - RS ;
//   - nom du fichier : <MatriculeFiscal>-<AAAA>-<MM>-<acte>.xml, acte 0 =
//     declaration initiale, 1 = rectificative (depuis le 7/12/2026 : une
//     fois un mois marque comme depose, voir lib/tejDepots.js, le fichier
//     suivant de ce mois ne contient plus que les differences, dans
//     AjouterCertificats / ModifierCertificats / AnnulerCertificats) ;
//   - caracteres interdits par la plateforme : accents, & ; * -- /* &# et
//     les sequences 'OR / 'AND, ainsi que les commentaires XML.
// Balise de contact du beneficiaire : "InfosContact" (avec un s). Le cahier
// des charges ecrit "InfoContact" dans son schema et "InfosContact" dans ses
// exemples ; TEJ a refuse "InfoContact" lors du premier depot reel
// (8/12/2026 : "One of '{Activite, InfosContact}' is expected").

const { montantsAchat, retenueAchat } = require("./retenueAchats");

const ACTE_INITIAL = "0";
const ACTE_RECTIFICATIF = "1";

// "1086786/Z/A/M/000", "1086786Z", "1086786 Z" ... -> "1086786Z" (7 chiffres
// + lettre cle, format exige par TEJ). null si non reconnaissable.
function normaliserMatriculeFiscal(valeur) {
  const s = String(valeur || "").toUpperCase().replace(/\s+/g, "");
  const m = s.match(/^(\d{1,7})[\/\-.]?([A-Z])/);
  if (!m) return null;
  return m[1].padStart(7, "0") + m[2];
}

// Categorie (PM/PP) d'apres le code categorie du matricule fiscal complet
// (4e partie : M = personne morale, P/C/N = personne physique). null si le
// matricule est donne sous forme courte (sans cette partie).
function categorieDepuisMatricule(valeur) {
  const parties = String(valeur || "").toUpperCase().replace(/\s+/g, "").split("/");
  const code = parties[3] || "";
  if (code === "M") return "PM";
  if (["P", "C", "N"].includes(code)) return "PP";
  return null;
}

// Retire tout ce que la plateforme TEJ refuse dans le fichier (voir en-tete)
// ainsi que les caracteres XML speciaux, pour ne jamais avoir besoin
// d'entites (&amp; etc., interdites puisque & l'est).
function nettoyerTexte(valeur) {
  return String(valeur || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&/g, " et ")
    .replace(/[;*<>"`’'‘“”]/g, " ")
    .replace(/-{2,}/g, "-")
    .replace(/\/\*/g, "/")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function dateTej(iso) {
  const m = String(iso || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

function dateFr(iso) {
  return dateTej(iso);
}

function formatTaux(taux) {
  return Number(taux).toFixed(2);
}

function formatDT(millimes) {
  return (millimes / 1000).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Reference du certificat chez le declarant : stable pour un achat donne
// (meme valeur a chaque export), pour pouvoir le retrouver en cas de
// declaration rectificative plus tard.
function referenceCertificat(achat) {
  return "ACH-" + String(achat.id || "").replace(/-/g, "").slice(0, 8).toUpperCase();
}

function libelleAchat(achat) {
  return `Achat du ${dateFr(achat.date)} (${formatDT(montantsAchat(achat).totalM)} DT)`;
}

// Problemes bloquants pour un fournisseur (champs exiges par TEJ).
function problemesFournisseur(f) {
  const p = [];
  if (f.typeIdentifiant === "CIN") {
    if (!/^\d{8}$/.test(String(f.identifiant || "").trim())) p.push("CIN invalide (8 chiffres)");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(f.dateNaissance || ""))) p.push("date de naissance manquante");
  } else if (!normaliserMatriculeFiscal(f.identifiant)) {
    p.push("matricule fiscal manquant ou invalide");
  }
  if (!nettoyerTexte(f.nom)) p.push("nom manquant");
  if (!nettoyerTexte(f.adresse)) p.push("adresse manquante");
  if (!EMAIL_RE.test(String(f.email || "").trim())) p.push("e-mail manquant ou invalide");
  if (!nettoyerTexte(f.telephone)) p.push("téléphone manquant");
  return p;
}

function balise(nom, valeur, indent) {
  return `${indent}<${nom}>${valeur}</${nom}>`;
}

function construireBeneficiaire(f, i) {
  const i1 = i + "  ";
  const i2 = i1 + "  ";
  const i3 = i2 + "  ";
  let id;
  if (f.typeIdentifiant === "CIN") {
    id = [
      `${i2}<CIN>`,
      balise("TypeIdentifiant", "2", i3),
      balise("Identifiant", String(f.identifiant).trim(), i3),
      balise("DateNaissance", dateTej(f.dateNaissance), i3),
      balise("CategorieContribuable", "PP", i3),
      `${i2}</CIN>`,
    ];
  } else {
    const categorie = f.categorie === "PP" || f.categorie === "PM"
      ? f.categorie
      : categorieDepuisMatricule(f.identifiant) || "PM";
    id = [
      `${i2}<MatriculeFiscal>`,
      balise("TypeIdentifiant", "1", i3),
      balise("Identifiant", normaliserMatriculeFiscal(f.identifiant), i3),
      balise("CategorieContribuable", categorie, i3),
      `${i2}</MatriculeFiscal>`,
    ];
  }
  return [
    `${i}<Beneficiaire>`,
    `${i1}<IdTaxpayer>`,
    ...id,
    `${i1}</IdTaxpayer>`,
    balise("Resident", "1", i1),
    balise("NometprenonOuRaisonsociale", nettoyerTexte(f.nom), i1),
    balise("Adresse", nettoyerTexte(f.adresse), i1),
    `${i1}<InfosContact>`,
    balise("AdresseMail", String(f.email).trim(), i2),
    balise("NumTel", nettoyerTexte(f.telephone), i2),
    `${i1}</InfosContact>`,
    `${i}</Beneficiaire>`,
  ].join("\n");
}

function construireCertificat(c, i) {
  const i1 = i + "  ";
  const i2 = i1 + "  ";
  const i3 = i2 + "  ";
  return [
    `${i}<Certificat>`,
    construireBeneficiaire(c.fournisseur, i1),
    balise("DatePayement", dateTej(c.achat.date), i1),
    balise("Ref_certif_chez_declarant", c.reference, i1),
    `${i1}<ListeOperations>`,
    `${i2}<Operation IdTypeOperation="${c.code}">`,
    balise("AnneeFacturation", c.achat.date.slice(0, 4), i3),
    balise("CNPC", "0", i3),
    balise("P_Charge", "0", i3),
    balise("MontantHT", String(c.htM), i3),
    balise("TauxRS", formatTaux(c.taux), i3),
    balise("TauxTVA", formatTaux(c.tauxTVA), i3),
    balise("MontantTVA", String(c.tvaM), i3),
    balise("MontantTTC", String(c.ttcM), i3),
    balise("MontantRS", String(c.montantRSM), i3),
    balise("MontantNetServi", String(c.netM), i3),
    `${i2}</Operation>`,
    `${i1}</ListeOperations>`,
    `${i1}<TotalPayement>`,
    balise("TotalMontantHT", String(c.htM), i2),
    balise("TotalMontantTVA", String(c.tvaM), i2),
    balise("TotalMontantTTC", String(c.ttcM), i2),
    balise("TotalMontantRS", String(c.montantRSM), i2),
    balise("TotalMontantNetServi", String(c.netM), i2),
    `${i1}</TotalPayement>`,
    `${i}</Certificat>`,
  ].join("\n");
}

// Donnees d'un certificat telles qu'elles partent dans le fichier : gardees
// lors d'un depot (voir lib/tejDepots.js) pour reperer ensuite un certificat
// modifie (n'importe quel champ different) et l'afficher.
function contenuCertificat(c) {
  const f = c.fournisseur;
  const parCin = f.typeIdentifiant === "CIN";
  return {
    date: c.achat.date,
    code: c.code,
    taux: c.taux,
    tauxTVA: c.tauxTVA,
    htM: c.htM,
    tvaM: c.tvaM,
    ttcM: c.ttcM,
    montantRSM: c.montantRSM,
    netM: c.netM,
    beneficiaire: {
      type: parCin ? "CIN" : "MF",
      identifiant: parCin ? String(f.identifiant || "").trim() : normaliserMatriculeFiscal(f.identifiant),
      dateNaissance: parCin ? f.dateNaissance || "" : "",
      categorie: parCin ? "PP" : f.categorie === "PP" || f.categorie === "PM" ? f.categorie : categorieDepuisMatricule(f.identifiant) || "PM",
      nom: nettoyerTexte(f.nom),
      adresse: nettoyerTexte(f.adresse),
      email: String(f.email || "").trim(),
      telephone: nettoyerTexte(f.telephone),
    },
  };
}

function resumeContenu(reference, contenu) {
  return {
    reference,
    date: contenu.date,
    fournisseur: contenu.beneficiaire?.nom || "",
    taux: contenu.taux,
    ttc: contenu.ttcM / 1000,
    montantRS: contenu.montantRSM / 1000,
  };
}

// Prepare (et, si tout est complet, genere) la declaration TEJ d'une
// entreprise pour un mois. Renvoie toujours la liste des certificats et des
// problemes, pour que l'ecran puisse les afficher AVANT de creer le fichier.
//   achats : achats NON supprimes (toutes entreprises confondues)
//   getFournisseur : id -> fournisseur (supprimes compris)
//   annee : "2026", mois : "11"
//   deposes : certificats deja deposes sur TEJ pour ce mois ({ reference:
//             contenu }, voir lib/tejDepots.js), ou null si rien n'a encore
//             ete depose -> declaration initiale ; sinon rectificative ne
//             contenant que les differences.
function preparerDeclarationTej({ company, achats, getFournisseur, annee, mois, deposes = null }) {
  const erreurs = [];
  const avertissements = [];
  const prefixe = `${annee}-${mois}`;

  const mfDeclarant = normaliserMatriculeFiscal(company?.tax_id);
  if (!mfDeclarant) {
    erreurs.push(
      `Matricule fiscal de l'entreprise ${company?.company_name || ""} manquant ou invalide (onglet Entreprise).`
    );
  }
  const categorieDeclarant = categorieDepuisMatricule(company?.tax_id) || "PM";

  const duMois = achats.filter((a) => String(a.date || "").startsWith(prefixe));
  const sansEntreprise = duMois.filter((a) => !a.entrepriseId);
  if (sansEntreprise.length) {
    avertissements.push(
      `${sansEntreprise.length} achat(s) de ce mois n'ont pas d'entreprise (TEXBANNER/MASTERFLAG) : ` +
        "ils ne sont pas pris en compte. Ouvrez-les avec « Modifier » pour choisir l'entreprise."
    );
  }

  const certificats = [];
  for (const achat of duMois.filter((a) => a.entrepriseId === company?.id)) {
    const fournisseur = achat.fournisseurId ? getFournisseur(achat.fournisseurId) : null;
    const rs = retenueAchat(achat, fournisseur);
    if (!rs.applique) continue;
    if (rs.probleme) {
      erreurs.push(`${libelleAchat(achat)} : ${rs.probleme}.`);
      continue;
    }
    if (!fournisseur) {
      erreurs.push(`${libelleAchat(achat)} : fournisseur à choisir.`);
      continue;
    }
    const pbs = problemesFournisseur(fournisseur);
    if (pbs.length) {
      erreurs.push(`Fournisseur ${fournisseur.nom || "(sans nom)"} : ${pbs.join(", ")}.`);
    }
    if (!rs.code) {
      erreurs.push(`${libelleAchat(achat)} : taux de retenue ${rs.taux} % sans code TEJ.`);
      continue;
    }
    const m = montantsAchat(achat);
    certificats.push({
      achat,
      fournisseur,
      reference: referenceCertificat(achat),
      code: rs.code,
      taux: rs.taux,
      tauxTVA: m.tauxTVA,
      htM: m.htM,
      tvaM: m.tvaM,
      ttcM: m.ttcM,
      montantRSM: rs.montantRSM,
      netM: rs.netM,
    });
  }

  // Un meme fournisseur incomplet ne doit etre signale qu'une fois.
  const erreursUniques = [...new Set(erreurs)];

  // Etat complet de ce mois tel qu'il serait connu de TEJ apres ce depot.
  const etat = {};
  for (const c of certificats) etat[c.reference] = contenuCertificat(c);

  // Rectificative : seulement les differences avec ce qui a deja ete depose.
  const rectificatif = !!deposes;
  let aAjouter = certificats;
  let aModifier = [];
  let aAnnuler = [];
  if (rectificatif) {
    aAjouter = certificats.filter((c) => !deposes[c.reference]);
    aModifier = certificats.filter(
      (c) => deposes[c.reference] && JSON.stringify(deposes[c.reference]) !== JSON.stringify(etat[c.reference])
    );
    aAnnuler = Object.keys(deposes)
      .filter((ref) => !etat[ref])
      .map((ref) => ({ reference: ref, contenu: deposes[ref] }));
  }
  const nbChangements = aAjouter.length + aModifier.length + aAnnuler.length;
  const mode = !rectificatif ? "initial" : nbChangements ? "rectificatif" : "aucun-changement";
  const acte = rectificatif ? ACTE_RECTIFICATIF : ACTE_INITIAL;

  if (mode === "initial" && certificats.length === 0 && erreursUniques.length === 0) {
    avertissements.push("Aucun achat soumis à retenue pour cette entreprise sur ce mois : pas de fichier à déposer.");
  }
  if (mode === "aucun-changement" && erreursUniques.length === 0) {
    avertissements.push("Rien n'a changé depuis le dernier dépôt de ce mois : pas de fichier rectificatif à déposer.");
  }

  const nomFichier = mfDeclarant ? `${mfDeclarant}-${annee}-${mois}-${acte}.xml` : "";

  const blocs = [];
  if (aAjouter.length) {
    blocs.push("  <AjouterCertificats>", ...aAjouter.map((c) => construireCertificat(c, "    ")), "  </AjouterCertificats>");
  }
  if (aModifier.length) {
    blocs.push("  <ModifierCertificats>", ...aModifier.map((c) => construireCertificat(c, "    ")), "  </ModifierCertificats>");
  }
  if (aAnnuler.length) {
    // Le cahier des charges identifie un certificat a annuler par sa seule
    // reference (exemple de la section 7.5).
    blocs.push(
      "  <AnnulerCertificats>",
      ...aAnnuler.map((a) =>
        ["    <Certificat>", balise("Ref_certif_chez_declarant", a.reference, "      "), "    </Certificat>"].join("\n")
      ),
      "  </AnnulerCertificats>"
    );
  }

  let xml = null;
  if (erreursUniques.length === 0 && nbChangements > 0) {
    xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<DeclarationsRS VersionSchema="1.0">',
      "  <Declarant>",
      balise("TypeIdentifiant", "1", "    "),
      balise("Identifiant", mfDeclarant, "    "),
      balise("CategorieContribuable", categorieDeclarant, "    "),
      "  </Declarant>",
      "  <ReferenceDeclaration>",
      balise("ActeDepot", acte, "    "),
      balise("AnneeDepot", annee, "    "),
      balise("MoisDepot", mois, "    "),
      "  </ReferenceDeclaration>",
      ...blocs,
      "</DeclarationsRS>",
      "",
    ].join("\n");
  }

  return {
    mode,
    acte,
    nomFichier,
    xml,
    etat,
    ajouts: rectificatif ? aAjouter.map((c) => resumeContenu(c.reference, etat[c.reference])) : [],
    modifications: aModifier.map((c) => ({
      ...resumeContenu(c.reference, etat[c.reference]),
      avant: resumeContenu(c.reference, deposes[c.reference]),
    })),
    annulations: aAnnuler.map((a) => resumeContenu(a.reference, a.contenu)),
    erreurs: erreursUniques,
    avertissements,
    certificats: certificats.map((c) => ({
      achatId: c.achat.id,
      date: c.achat.date,
      reference: c.reference,
      fournisseur: c.fournisseur.nom,
      code: c.code,
      taux: c.taux,
      ttc: c.ttcM / 1000,
      montantRS: c.montantRSM / 1000,
      net: c.netM / 1000,
    })),
    totalRS: certificats.reduce((s, c) => s + c.montantRSM, 0) / 1000,
  };
}

module.exports = {
  preparerDeclarationTej,
  normaliserMatriculeFiscal,
  categorieDepuisMatricule,
  nettoyerTexte,
};
