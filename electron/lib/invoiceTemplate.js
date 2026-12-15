"use strict";

const { montantEnLettresDT } = require("./numberToWords");
const { nomClient, codeClient, adresseClient, matriculeFiscalClient } = require("./clientDisplay");
const { TAUX_TVA, TAUX_FODEC } = require("./taxRates");

function escapeHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

// Detecte si une chaine contient des caracteres arabes, pour l'aligner a
// droite (les factures existantes melangent des clients en arabe et en latin).
const RE_ARABE = /[؀-ۿ]/;
function dirAuto(texte) {
  return RE_ARABE.test(texte || "") ? "rtl" : "ltr";
}

function formatMontant(n) {
  if (n === null || n === undefined || Number.isNaN(n)) return "";
  return n.toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

// Le dinar tunisien n'a pas de sous-unite en dessous du millime (3 decimales) :
// un prix unitaire ne doit donc jamais afficher ou utiliser un 4e chiffre
// apres la virgule (ex. 16 HT + FODEC ${TAUX_FODEC * 100}% + TVA 19% = 19,2304 — ce 4e chiffre
// n'existe dans aucune monnaie reelle). On arrondit au millime le plus proche
// (1-4 vers le bas, 5-9 vers le haut, comme Math.round) AVANT tout calcul ou
// affichage, et on reutilise ce prix arrondi pour le Total de la ligne : le
// P.U.HT imprime x la Qte imprimee redonne alors exactement le Total imprime,
// au lieu de deux chiffres qui ne se recoupent pas sur le papier.
// Arrondi en deux temps (corrige le 6/12/2026, voir test/calculs-facture.test.js) :
// d'abord au millionieme pour effacer le "bruit" des nombres a virgule
// flottante (2,650 x 0,19 donne 0,50349999... au lieu de 0,5035), puis au
// millime, demi-millime vers le haut. Sans la premiere etape, un montant
// tombant pile sur un demi-millime etait parfois arrondi vers le bas.
function arrondirMillime(n) {
  return Math.round(Math.round((Number(n) || 0) * 1e6) / 1000) / 1000;
}

function formatDate(d) {
  if (!d) return "";
  const date = d instanceof Date ? d : new Date(d);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Le timbre fiscal est un montant fixe saisi a la main (il varie selon les
// annees/textes), optionnel : certaines factures (marches publics, clients
// exoneres...) n'en portent pas. Ne s'ajoute qu'apres coup, sans etre soumis
// a la T.V.A ni au FODEC.
//
// IMPORTANT (revu le 4/10/2026, suite a une erreur) : le FODEC et la T.V.A
// sont appliques UNE SEULE FOIS sur le sous-total HT de la facture entiere,
// jamais ligne par ligne ni en arrondissant un prix unitaire TTC avant de le
// multiplier par la quantite — un essai precedent dans ce sens (arrondir
// 16 HT -> 19,2304 -> 19,230 par piece, puis x300) avait fausse le TOTAL
// T.T.C de plusieurs millimes a chaque facture (ex. 1 730,800 au lieu du
// 1 730,736 mathematiquement exact pour 100x6,4 + 200x4 HT) : arrondir avant
// de multiplier par une grande quantite amplifie l'erreur et peut donner un
// TTC incorrect sur un document fiscal. On arrondit donc seulement le
// resultat FINAL de chaque total (ht/fodec/tva/ttc) au millime le plus
// proche (1-4 vers le bas, 5-9 vers le haut), jamais les valeurs
// intermediaires — c'est la seule methode exacte au millime pres.
//
// `prixImposesTtc` (case "Prix TTC imposes (appel d'offres)" de la facture) :
// certains appels d'offres imposent un prix unitaire TTC deja arrondi au
// millime (leur propre formulaire ne prend pas de 4e decimale) — facturer
// au P.U.HT catalogue "propre" et taxer normalement donne alors un TOTAL
// T.T.C legerement different du prix engage dans l'appel d'offres (l'ecart
// vient de l'arrondi fait par l'appel d'offres lui-meme, pas d'une erreur
// de calcul). Quand cette case est cochee, le champ prix de chaque ligne est
// interprete comme ce P.U.TTC impose (au lieu du P.U.HT habituel) : on
// retrouve le P.U.HT implique (prix TTC / ((1+FODEC) x 1,19), SANS l'arrondir)
// pour l'inclure dans le sous-total HT, qui est ensuite taxe UNE SEULE FOIS
// comme ci-dessus. Par construction algebrique, Qte x P.U.TTC impose retombe
// alors exactement sur la part de TOTAL T.T.C de cette ligne, au millime
// pres — donc la facture correspond exactement au prix engage dans l'appel
// d'offres, quelle que soit la quantite.
// Taux de TVA (en %) d'une facture : celui enregistre sur la facture a sa
// creation (champ tauxTva, depuis le 6/12/2026 : taux reglable par
// entreprise dans l'onglet Parametres), sinon le taux historique de 19 %
// (TAUX_TVA) pour toutes les factures enregistrees avant.
function tauxTvaFacture(invoice) {
  const t = Number(invoice?.tauxTva);
  return Number.isFinite(t) && t >= 0 && t <= 100 && invoice?.tauxTva !== "" && invoice?.tauxTva !== null
    ? t
    : TAUX_TVA * 100;
}

function calculerTotaux(lignes, avecFodec, avecTimbre, timbre, prixImposesTtc, tauxTvaPct = TAUX_TVA * 100) {
  const tauxFodec = avecFodec ? TAUX_FODEC : 0;
  const tauxTva = tauxTvaPct / 100;
  let ht;
  if (prixImposesTtc) {
    const diviseurTtc = (1 + tauxFodec) * (1 + tauxTva);
    ht = lignes.reduce(
      (s, l) => s + (Number(l.quantite) || 0) * (arrondirMillime(l.prixUnitaire) / diviseurTtc),
      0
    );
  } else {
    // Le prix unitaire de chaque ligne est arrondi au millime avant d'etre
    // multiplie par la quantite (meme arrondi que celui imprime en P.U.HT,
    // voir lignesHtml plus bas) : simple coherence d'affichage, ca ne change
    // rien au calcul de la T.V.A/FODEC, qui restent appliques une seule fois
    // sur ce sous-total HT.
    ht = lignes.reduce((s, l) => s + (Number(l.quantite) || 0) * arrondirMillime(l.prixUnitaire), 0);
  }
  const fodec = avecFodec ? ht * TAUX_FODEC : 0;
  const tva = (ht + fodec) * tauxTva;
  const ttc = ht + fodec + tva;
  const timbreApplique = avecTimbre ? Number(timbre) || 0 : 0;
  const totalGeneral = ttc + timbreApplique;
  return {
    ht: arrondirMillime(ht),
    fodec: arrondirMillime(fodec),
    tva: arrondirMillime(tva),
    ttc: arrondirMillime(ttc),
    timbre: arrondirMillime(timbreApplique),
    totalGeneral: arrondirMillime(totalGeneral),
  };
}

/**
 * Produit le HTML imprimable d'une facture (letterhead + tableau + totaux
 * + montant en toutes lettres), pret a etre transforme en PDF.
 *
 * @param {object} company  { company_name, address, postal_code, tax_id, tel_fax, phone, email, rib, siege, logo_data_url, qr_data_url, invoice_template }
 *   `tel_fax` et `phone` (affiche "Mob") sont tous les deux optionnels et
 *   independants — certaines entreprises (ex. MASTERFLAG) n'ont pas de
 *   tel/fax, seulement un mobile. `siege` est le nom du siege/agence de la
 *   banque associe au RIB, affiche sous la boite "Coordonnees bancaires".
 *   `invoice_template` : "classic" (par defaut) ou "lignes" — deux gabarits
 *   visuels au choix par entreprise (meme position de logo/en-tete, memes
 *   donnees, seule la mise en forme du tableau/des totaux/des encadres
 *   change ; aucune couleur n'intervient dans la difference, tout reste
 *   imprimable a l'encre noire). Le QR code (§ ci-dessous) n'est affiche
 *   que sur le gabarit "classic".
 * @param {object} invoice  { numero, date, client, bonCommande, bonLivraison, lignes, avecFodec, avecTimbre, timbre, prixImposesTtc }
 *   `client` est soit une chaine (anciennes factures), soit un instantane
 *   { id, nom, code, adresse } venant du catalogue clients.
 *   `prixImposesTtc` : case "Prix TTC imposes (appel d'offres)" — voir le
 *   commentaire JSDoc de calculerTotaux ci-dessus pour le detail.
 */
// `options.document` : "facture" (par defaut) ou "devis" (onglet Devis,
// 14/12/2026). Un devis reprend exactement la mise en page de la facture,
// seuls changent le titre ("DEVIS"), le numero (facultatif : la ligne "N°"
// disparait s'il est vide) et la phrase "Arrete le present devis...".
function renderInvoiceHtml(company = {}, invoice = {}, options = {}) {
  const estDevis = options.document === "devis";
  // Deux gabarits au choix par entreprise (voir le commentaire JSDoc
  // ci-dessus) : "lignes" reste le seul autre cas reconnu, toute autre
  // valeur (y compris absente) retombe sur "classic" par securite.
  const variant = company.invoice_template === "lignes" ? "lignes" : "classic";
  // Le QR code (site web/boutique) n'a de sens que pour l'entreprise qui
  // l'utilise (TEXBANNER, gabarit "classic") — jamais affiche sur "lignes",
  // meme si un QR a ete enregistre par erreur sur ce profil.
  const showQr = variant === "classic" && !!company.qr_data_url;
  // Tel/fax et Mob (ex-"phone") sur la meme ligne, l'email juste en dessous
  // (voir le bloc .company .meta plus bas) : certaines entreprises n'ont pas
  // de tel/fax (ex. MASTERFLAG) donc chaque partie est omise si vide, comme
  // le reste des champs d'identite de ce bloc.
  const telMobParts = [];
  if (company.tel_fax) telMobParts.push(`Tel/fax : ${escapeHtml(company.tel_fax)}`);
  if (company.phone) telMobParts.push(`Mob : ${escapeHtml(company.phone)}`);
  const telMobLine = telMobParts.join("  ");
  const lignes = invoice.lignes || [];
  const avecFodec = invoice.avecFodec !== false;
  const avecTimbre = !!invoice.avecTimbre;
  const prixImposesTtc = !!invoice.prixImposesTtc;
  const tauxTvaPct = tauxTvaFacture(invoice);
  const { ht, fodec, tva, ttc, timbre, totalGeneral } = calculerTotaux(
    lignes,
    avecFodec,
    avecTimbre,
    invoice.timbre,
    prixImposesTtc,
    tauxTvaPct
  );
  const montantLettres = montantEnLettresDT(totalGeneral);

  const lignesHtml = lignes.map((l) => {
    const prixUnitaire = arrondirMillime(l.prixUnitaire);
    const total = (Number(l.quantite) || 0) * prixUnitaire;
    return `
      <tr>
        <td class="code">${escapeHtml(l.code || "")}</td>
        <td class="designation" dir="${dirAuto(l.designation)}">${escapeHtml(l.designation)}</td>
        <td class="num">${formatMontant(l.quantite).replace(",000", "")}</td>
        <td class="num">${formatMontant(prixUnitaire)}</td>
        <td class="num">${formatMontant(total)}</td>
      </tr>`;
  }).join("");

  // Complete la table a une hauteur minimale, comme sur le gabarit existant.
  const lignesVides = Math.max(0, 9 - lignes.length);
  const videsHtml = Array.from({ length: lignesVides }, () => `
      <tr><td class="code">&nbsp;</td><td class="designation">&nbsp;</td><td class="num">&nbsp;</td><td class="num">&nbsp;</td><td class="num">&nbsp;</td></tr>`).join("");

  // Une facture peut etre livree en plusieurs fois (chantiers etales sur
  // plusieurs semaines) : autant de bons de livraison que de livraisons.
  const bonsLivraison = (Array.isArray(invoice.bonLivraison)
    ? invoice.bonLivraison
    : invoice.bonLivraison ? [invoice.bonLivraison] : []
  ).map((v) => String(v).trim()).filter(Boolean);
  const labelBonLivraison = bonsLivraison.length > 1 ? "Bons de livraison N&deg; " : "Bon de livraison N&deg; ";

  const nom = nomClient(invoice.client);
  const code = codeClient(invoice.client);
  const adresse = adresseClient(invoice.client);
  const mfClient = matriculeFiscalClient(invoice.client);

  // Recapitulatif des totaux : inchange sur "classic" (bloc vertical, QR a
  // gauche quand il y en a un). Sur "lignes", P.T.H.T/FODEC/T.V.A/Timbre
  // passent sur une bande horizontale (espace libere par l'absence de QR
  // sur ce gabarit, voir CSS ci-dessus), TOTAL T.T.C/NET A PAYER restant
  // dans un encadre final aligne a droite.
  const totauxHtml = variant === "lignes"
    ? `<div class="totaux-lignes">
    <div class="totaux-strip">
      <div class="totaux-item"><span class="ti-label">P.T.H.T</span><span class="ti-val">${formatMontant(ht)}</span></div>
      ${avecFodec ? `<div class="totaux-item"><span class="ti-label">FODEC ${TAUX_FODEC * 100}%</span><span class="ti-val">${formatMontant(fodec)}</span></div>` : ""}
      <div class="totaux-item"><span class="ti-label">T.V.A ${String(tauxTvaPct).replace(".", ",")}%</span><span class="ti-val">${formatMontant(tva)}</span></div>
      ${timbre > 0 ? `<div class="totaux-item"><span class="ti-label">Timbre fiscal</span><span class="ti-val">${formatMontant(timbre)}</span></div>` : ""}
    </div>
    <table class="totaux-final">
      <tr class="ttc"><td class="label">TOTAL T.T.C</td><td class="val">${formatMontant(ttc)}</td></tr>
      ${timbre > 0 ? `<tr class="net"><td class="label">NET A PAYER</td><td class="val">${formatMontant(totalGeneral)}</td></tr>` : ""}
    </table>
  </div>`
    : `<div class="totaux${showQr ? " with-qr" : ""}">
    ${showQr ? `
    <div class="totaux-qr">
      <img src="${company.qr_data_url}" alt="QR code" />
      <span class="totaux-qr-label">Boutique en ligne</span>
    </div>` : ""}
    <table>
      <tr><td class="label">P.T.H.T</td><td class="val">${formatMontant(ht)}</td></tr>
      ${avecFodec ? `<tr><td class="label">FODEC ${TAUX_FODEC * 100}%</td><td class="val">${formatMontant(fodec)}</td></tr>` : ""}
      <tr><td class="label">T.V.A ${String(tauxTvaPct).replace(".", ",")}%</td><td class="val">${formatMontant(tva)}</td></tr>
      ${timbre > 0
        ? `<tr class="ttc"><td class="label">TOTAL T.T.C</td><td class="val">${formatMontant(ttc)}</td></tr>
      <tr><td class="label">Timbre fiscal</td><td class="val">${formatMontant(timbre)}</td></tr>
      <tr class="net"><td class="label">NET A PAYER</td><td class="val">${formatMontant(totalGeneral)}</td></tr>`
        : `<tr class="ttc"><td class="label">TOTAL T.T.C</td><td class="val">${formatMontant(ttc)}</td></tr>`
      }
    </table>
  </div>`;

  return `<!doctype html>
<html lang="fr">
<head>
<meta charset="utf-8" />
<title>${estDevis ? "Devis" : "Facture"} ${escapeHtml(invoice.numero || "")}</title>
<style>
  /* Marge basse de page reduite a 7mm sur le gabarit "classic" (TEXBANNER
     uniquement - demande du 3/12/2026) pour que le pied de page (bloc
     lettres/signature/"TEXBANNER") vienne finir a environ 0,7cm du bord bas
     reel de la feuille A4, au lieu des 14mm habituels. "lignes" (MASTERFLAG)
     garde sa marge basse 14mm d'origine, inchangee. Voir aussi
     .variant-classic plus bas, dont la hauteur minimale est calculee a
     partir de cette meme marge. */
  @page { size: A4; margin: 14mm 12mm ${variant === "classic" ? "7mm" : "14mm"} 12mm; }
  * {
    box-sizing: border-box;
    /* Sans cette ligne, certains pilotes d'imprimante (notamment sous
       Windows) economisent l'encre en attenuant ou en supprimant les
       aplats de couleur CSS (ex. l'en-tete noir du tableau d'articles) a
       l'impression native — alors que l'export PDF (printToPDF) n'a jamais
       ce probleme, lui, car il ne passe par aucun pilote. Cette propriete
       force le moteur de rendu a garder la couleur exacte, sur toutes les
       plateformes. */
    print-color-adjust: exact;
    -webkit-print-color-adjust: exact;
  }
  body {
    font-family: "Segoe UI", Tahoma, Arial, sans-serif;
    color: #1a1a1a;
    font-size: 11.5pt;
    margin: 0;
  }
  .letterhead {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    border-bottom: 2px solid #1a1a1a;
    padding-bottom: 7mm;
    margin-bottom: 6mm;
  }
  .company { display: flex; gap: 4mm; align-items: flex-start; }
  .company img { max-height: 22mm; max-width: 45mm; object-fit: contain; }
  .company .name { font-size: 15pt; font-weight: 700; margin: 0 0 1mm; }
  .company .meta { font-size: 9pt; color: #333; font-weight: 500; line-height: 1.5; margin: 0; }
  .invoice-meta { text-align: right; }
  .invoice-meta .title {
    font-size: 16pt; font-weight: 700; letter-spacing: 0.5px;
    margin: 0 0 1mm;
  }
  .invoice-meta .numero {
    font-size: 13pt; font-weight: 700; letter-spacing: 0.3px;
    margin: 0 0 2mm;
  }
  .invoice-meta .line { font-size: 10.5pt; margin: 0.5mm 0; }
  .client-block {
    display: flex; flex-wrap: wrap; justify-content: space-between; margin-bottom: 6mm; gap: 6mm;
  }
  .client-block .box {
    flex: 0 1 80mm; min-width: 65mm; max-width: 80mm;
    border: 1.5px solid #999; border-radius: 2mm; padding: 3mm 4mm;
    overflow-wrap: break-word; word-break: break-word;
  }
  /* Petite marge de securite pour que la bordure droite de la deuxieme boite
     (References) ne se retrouve jamais exactement sur le bord imprimable. */
  .client-block .box + .box {
    margin-right: 2mm;
  }
  .client-block .box .label {
    font-size: 8.5pt; text-transform: uppercase; color: #555; font-weight: 700; letter-spacing: 0.5px;
    margin: 0 0 1mm;
  }
  .client-block .box .value { font-size: 12pt; font-weight: 600; margin: 0; }
  .client-block .box .sub { font-size: 9.5pt; color: #444; font-weight: 500; margin: 1.5mm 0 0; }
  .refs { font-size: 9.5pt; color: #444; font-weight: 500; margin-top: 0; }
  table.lignes { width: 100%; border-collapse: collapse; margin-bottom: 6mm; table-layout: fixed; }
  table.lignes th {
    background: #1a1a1a; color: #fff; font-size: 9.5pt; text-transform: uppercase;
    padding: 2.5mm 3mm; text-align: left; letter-spacing: 0.3px;
  }
  table.lignes th.num, table.lignes td.num { text-align: right; }
  table.lignes td {
    padding: 1.6mm 3mm; border-bottom: 1px solid #aaa; font-size: 10.5pt;
    overflow-wrap: break-word;
  }
  td.code, th.code { font-size: 9.5pt; color: #444; }
  .totaux { display: flex; justify-content: flex-end; margin-bottom: 4mm; }
  /* Quand un QR code est renseigne (onglet Entreprise), on l'affiche dans
     l'espace laisse vide sous le tableau d'articles, a gauche du recapitulatif
     des taxes/totaux (qui lui reste colle au bord droit). */
  .totaux.with-qr { justify-content: space-between; align-items: flex-end; }
  .totaux-qr { display: flex; flex-direction: column; align-items: center; gap: 1mm; }
  .totaux-qr img { width: 22mm; height: 22mm; object-fit: contain; }
  .totaux-qr .totaux-qr-label {
    font-size: 7.5pt; color: #555; font-weight: 600; text-align: center; max-width: 26mm;
  }
  .totaux table { border-collapse: collapse; min-width: 70mm; }
  .totaux td { padding: 1.5mm 3mm; font-size: 10.5pt; }
  .totaux td.label { color: #444; font-weight: 500; }
  .totaux td.val { text-align: right; font-variant-numeric: tabular-nums; }
  .totaux tr.ttc td { border-top: 1.5px solid #1a1a1a; font-weight: 700; font-size: 12pt; }
  .totaux tr.net td { border-top: 1.5px solid #1a1a1a; font-weight: 700; font-size: 12pt; }
  .lettres {
    border: 1.5px solid #999; border-radius: 2mm; padding: 2.5mm 4mm;
    font-size: 10pt; font-weight: 500; font-style: italic; color: #222; margin-bottom: 6mm; margin-right: 3mm;
    break-inside: avoid; page-break-inside: avoid;
  }
  .signature-row {
    display: flex; justify-content: space-between; gap: 10mm; margin-bottom: 7mm;
    margin-right: 3mm;
    break-inside: avoid; page-break-inside: avoid;
  }
  .signature-box {
    flex: 1 1 0;
    min-height: 24mm;
    border: 1.5px solid #999; border-radius: 2mm;
    padding: 2mm 4mm;
    break-inside: avoid; page-break-inside: avoid;
  }
  .signature-label {
    font-size: 8.5pt; text-transform: uppercase; color: #555; font-weight: 700; letter-spacing: 0.5px;
    margin: 0;
  }
  .signature-content {
    font-size: 10pt; font-weight: 500; margin: 2mm 0 0;
  }
  .footer {
    font-size: 8.5pt; color: #555; font-weight: 500; text-align: center; border-top: 1px solid #aaa; padding-top: 3mm;
    break-inside: avoid; page-break-inside: avoid;
  }
  .bottom-block { break-inside: avoid; page-break-inside: avoid; }
  table.lignes tr { break-inside: avoid; page-break-inside: avoid; }
  /* Gabarit "classic" (TEXBANNER uniquement) : logo plus grand (nouveau logo
     complet icone+texte+accroche, format plus large qu'avant - cf. demande
     du 3/12/2026), deux couleurs de la charte (rouge/marine, reprises du
     logo) en touches limitees (en-tete du tableau, encadre TOTAL/NET A
     PAYER, "FACTURE"/N°), et ancrage du bloc du bas (lettres/signature/pied
     de page) au bas exact de la page imprimable, meme quand le tableau
     d'articles ne la remplit pas entierement (voir .variant-classic en
     flex/margin-top:auto plus bas) - ne concerne QUE ce gabarit, "lignes"
     (MASTERFLAG) reste strictement inchange, toujours sans couleur. */
  .variant-classic .company img {
    /* Nouveau logo complet (icone + TEXBANNER + accroche), ratio ~2,2:1 -
       boite proportionnee a ce ratio (contrairement a l'ancienne 45/22,
       trop etroite) pour l'afficher nettement plus grand sans le deformer.
       Ramene a 54x25mm pour laisser la place a l'encadre "FACTURE" a droite
       sans faire passer l'adresse de l'entreprise sur deux lignes. */
    max-height: 25mm;
    max-width: 54mm;
  }
  .variant-classic table.lignes th {
    background: #0c1d40;
  }
  /* Trait sous l'en-tete (entre l'en-tete et les encadres client/references)
     en rouge de la charte au lieu du noir (demande du 3/12/2026). */
  .variant-classic .letterhead {
    border-bottom-color: #d20a14;
    gap: 3mm;
  }
  .variant-classic .company .meta {
    white-space: nowrap;
  }
  /* Encadre "FACTURE" en haut a droite, mis en avant (option "bandeau"
     choisie le 3/12/2026) : cadre marine arrondi, bandeau marine plein avec
     FACTURE en blanc, puis N° (noir) et date en dessous. Decale de 3mm du
     bord droit de la zone imprimable (comme "Arretee la presente
     facture..." et les encadres banque/signature) pour que le bandeau ne
     touche jamais la marge droite non imprimable de l'imprimante. */
  .variant-classic .invoice-meta {
    flex: 0 0 auto;
    margin-right: 3mm;
    border: 1.8px solid #0c1d40;
    border-radius: 2.5mm;
    overflow: hidden;
    padding: 0 0 2.5mm;
    text-align: center;
  }
  .variant-classic .invoice-meta p {
    white-space: nowrap;
  }
  .variant-classic .invoice-meta .title {
    font-size: 16pt;
    background: #0c1d40;
    color: #fff;
    padding: 1.5mm 3.5mm;
    margin: 0 0 2mm;
    letter-spacing: 1.5px;
  }
  .variant-classic .invoice-meta .numero {
    color: #000;
    font-size: 15pt;
    margin: 0 3.5mm 1mm;
  }
  .variant-classic .invoice-meta .line {
    font-size: 11.5pt;
    font-weight: 600;
    margin: 0 3.5mm;
  }
  .variant-classic .totaux tr.ttc td,
  .variant-classic .totaux tr.net td {
    border-top: 2px solid #d20a14;
    color: #0c1d40;
  }
  /* Encadres "Coordonnees bancaires"/"Cachet et signature" agrandis (demande
     du 3/12/2026 : "make the stamp and signature both longer to the
     bottom") - les deux gardent la meme hauteur l'un que l'autre (ligne flex
     en stretch, voir .signature-row), seul le minimum commun change. */
  .variant-classic .signature-box {
    min-height: 42mm;
  }
  /* Plus de pied de page (trait + nom de l'entreprise) sur ce gabarit
     (demande du 3/12/2026) : les encadres prennent sa place et descendent
     jusqu'en bas de la zone imprimable, sans marge sous eux. */
  .variant-classic .signature-row {
    margin-bottom: 0;
  }
  /* Ancre le bloc du bas (lettres/signature/pied de page) au bas exact de la
     page imprimable d'une facture TEXBANNER, meme quand le tableau
     d'articles (meme complete par main.js, voir remplirEspaceRestant) ne
     remplit pas tout a fait la page : le corps devient une colonne flex
     dont la hauteur minimale est (volontairement un peu moins que) la
     hauteur imprimable d'une page A4 (297mm - 14mm en haut - 7mm en bas,
     @page ci-dessus : marge basse volontairement reduite a 7mm sur ce
     gabarit, demande du 3/12/2026, pour que le pied de page ne finisse qu'a
     environ 0,7cm du bord bas reel de la feuille), et .bottom-block se
     pousse tout seul en bas via margin-top:auto - l'espace restant se
     retrouve ainsi toujours AU-DESSUS du bloc du bas (invisible, entre les
     totaux et "Arretee la presente facture..."), jamais en dessous. 275mm
     plutot que les 276mm imprimables pile : une marge de securite de 1mm
     est necessaire, sinon le moindre arrondi de rendu fait deborder une
     facture par ailleurs tenant sur une page sur une 2e page quasi vide
     (meme probleme deja rencontre et corrige avec l'ancienne marge basse de
     14mm, voir historique). Sans effet si le contenu deborde deja sur une
     2e page pour une vraie raison (facture a beaucoup de lignes), cas deja
     gere ailleurs, inchange ici. */
  .variant-classic {
    display: flex;
    flex-direction: column;
    min-height: 275mm;
  }
  .variant-classic .bottom-block {
    margin-top: auto;
  }
  /* Gabarit "lignes" (deuxieme entreprise) : meme en-tete/logo, memes
     donnees, mais une presentation en grille/lignes pleines plutot que les
     aplats du gabarit "classic" — coins carres au lieu d'arrondis, tableau
     entierement quadrille (bordures verticales en plus des horizontales),
     en-tete du tableau a double filet au lieu d'un fond noir plein, une
     police differente (serif, plus "officielle") pour accentuer encore la
     distinction avec le gabarit "classic", et un recapitulatif des totaux
     en deux temps : P.T.H.T/FODEC/T.V.A/Timbre sur une bande horizontale
     (pour utiliser l'espace laisse libre par l'absence de QR code sur ce
     gabarit) puis TOTAL T.T.C/NET A PAYER dans un encadre en dessous.
     Aucune couleur n'intervient : uniquement du noir sur blanc, a l'encre
     noire. Les regles qui suivent ne s'appliquent que lorsque la classe
     variant-lignes est posee sur la balise body (gabarit "lignes" uniquement). */
  body.variant-lignes {
    font-family: Georgia, "Times New Roman", Times, serif;
    /* Marge de securite supplementaire a droite : ce gabarit utilise toute
       la largeur imprimable (tableau quadrille, bande de totaux) jusqu'au
       bord, contrairement au gabarit "classic" ou le bloc de totaux reste
       plus en retrait. Decale tous les encadres/tableaux vers la gauche
       pour eviter qu'ils ne soient rognes par la zone non imprimable du
       cote droit de l'imprimante (signale sur MASTERFLAG uniquement). */
    padding-right: 6mm;
  }
  .variant-lignes .client-block .box,
  .variant-lignes .lettres,
  .variant-lignes .signature-box {
    border-radius: 0;
  }
  .variant-lignes table.lignes {
    border-top: 1px solid #1a1a1a;
    border-left: 1px solid #1a1a1a;
  }
  .variant-lignes table.lignes th {
    background: transparent;
    color: #1a1a1a;
    border-bottom: 2px solid #1a1a1a;
    border-right: 1px solid #1a1a1a;
  }
  .variant-lignes table.lignes td {
    border-right: 1px solid #1a1a1a;
    border-bottom: 1px solid #1a1a1a;
  }
  /* Bande horizontale P.T.H.T / FODEC / T.V.A / Timbre : utilise la largeur
     disponible sous le tableau au lieu d'empiler ces lignes verticalement. */
  .variant-lignes .totaux-strip {
    display: flex;
    gap: 3mm;
    margin-bottom: 3mm;
  }
  .variant-lignes .totaux-item {
    flex: 1 1 0;
    border: 1px solid #1a1a1a;
    padding: 2mm 3mm;
    text-align: center;
  }
  .variant-lignes .totaux-item .ti-label {
    display: block;
    font-size: 8.5pt;
    text-transform: uppercase;
    color: #444;
    font-weight: 700;
    letter-spacing: 0.3px;
    margin-bottom: 1mm;
  }
  .variant-lignes .totaux-item .ti-val {
    display: block;
    font-size: 11pt;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  /* Encadre final (TOTAL T.T.C / NET A PAYER), aligne a droite comme sur le
     gabarit "classic", sous la bande horizontale. */
  .variant-lignes table.totaux-final {
    margin-left: auto;
    border-collapse: collapse;
    min-width: 70mm;
    border: 1px solid #1a1a1a;
  }
  .variant-lignes table.totaux-final td {
    padding: 1.8mm 3mm;
    font-size: 10.5pt;
  }
  .variant-lignes table.totaux-final td.label { color: #444; font-weight: 500; }
  .variant-lignes table.totaux-final td.val { text-align: right; font-variant-numeric: tabular-nums; }
  .variant-lignes table.totaux-final tr.ttc td {
    border-top: 1.5px solid #1a1a1a;
    font-weight: 700;
    font-size: 12pt;
  }
  .variant-lignes table.totaux-final tr.net td {
    border-top: 3px double #1a1a1a;
    font-weight: 700;
    font-size: 12pt;
  }
</style>
</head>
<body class="${variant === "lignes" ? "variant-lignes" : "variant-classic"}">
  <div class="letterhead">
    <div class="company">
      ${company.logo_data_url
        ? `<img src="${company.logo_data_url}" alt="logo" />`
        : ""}
      <div>
        <p class="name">${escapeHtml(company.company_name)}</p>
        <p class="meta">
          ${company.address ? escapeHtml(company.address) + "<br/>" : ""}
          ${company.postal_code ? escapeHtml(company.postal_code) + "<br/>" : ""}
          ${company.tax_id ? "Matricule Fiscal : " + escapeHtml(company.tax_id) + "<br/>" : ""}
          ${telMobLine ? telMobLine + "<br/>" : ""}
          ${company.email ? escapeHtml(company.email) : ""}
        </p>
      </div>
    </div>
    <div class="invoice-meta">
      <p class="title">${estDevis ? "DEVIS" : "FACTURE"}</p>
      ${estDevis && !String(invoice.numero || "").trim() ? "" : `<p class="numero">N&deg; ${escapeHtml(invoice.numero || "")}</p>`}
      <p class="line">Tunis, le ${formatDate(invoice.date)}</p>
    </div>
  </div>

  <div class="client-block">
    <div class="box">
      <p class="label">Client</p>
      <p class="value" dir="${dirAuto(nom)}">${escapeHtml(nom)}</p>
      ${code ? `<p class="sub">Code client : ${escapeHtml(code)}</p>` : ""}
      ${mfClient ? `<p class="sub">MF : ${escapeHtml(mfClient)}</p>` : ""}
      ${adresse ? `<p class="sub" dir="${dirAuto(adresse)}">${escapeHtml(adresse)}</p>` : ""}
    </div>
    ${(invoice.bonCommande || bonsLivraison.length) ? `
    <div class="box">
      <p class="label">R&eacute;f&eacute;rences</p>
      <p class="refs">
        ${invoice.bonCommande ? "Bon de commande N&deg; " + escapeHtml(invoice.bonCommande) + "<br/>" : ""}
        ${bonsLivraison.length ? labelBonLivraison + bonsLivraison.map(escapeHtml).join(", ") : ""}
      </p>
    </div>` : ""}
  </div>

  <table class="lignes">
    <thead>
      <tr>
        <th class="code" style="width:12%">Code</th>
        <th>Designation</th>
        <th class="num" style="width:10%">Qte</th>
        <th class="num" style="width:17%">${prixImposesTtc ? "P.U.TTC" : "P.U.HT"}</th>
        <th class="num" style="width:17%">Total</th>
      </tr>
    </thead>
    <tbody>
      ${lignesHtml}
      ${videsHtml}
    </tbody>
  </table>

  ${totauxHtml}

  <div class="bottom-block">
    <div class="lettres">
      ${estDevis ? "Arr&ecirc;t&eacute; le pr&eacute;sent devis" : "Arr&ecirc;t&eacute;e la pr&eacute;sente facture"} &agrave; la somme de : ${montantLettres}.
    </div>

    <div class="signature-row">
      <div class="signature-box">
        <p class="signature-label">Coordonn&eacute;es bancaires</p>
        ${company.rib ? `<p class="signature-content">RIB : ${escapeHtml(company.rib)}</p>` : ""}
        ${company.siege ? `<p class="signature-content">Si&egrave;ge : ${escapeHtml(company.siege)}</p>` : ""}
      </div>
      <div class="signature-box">
        <p class="signature-label">Cachet et signature</p>
      </div>
    </div>

    ${variant === "lignes" ? `
    <div class="footer">
      ${escapeHtml(company.company_name)}
    </div>` : ""}
  </div>
</body>
</html>`;
}

module.exports = { renderInvoiceHtml, calculerTotaux, tauxTvaFacture };
