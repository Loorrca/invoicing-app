"use strict";

const path = require("node:path");
const fs = require("node:fs");
const crypto = require("node:crypto");

// Stockage simple en JSON (pas de module natif a compiler). Une entreprise =
// un profil complet ; l'application travaille toujours "dans" l'entreprise
// active, que l'on change depuis le selecteur en haut de la barre laterale.

const COMPANY_DEFAULTS = {
  company_name: "",
  address: "",
  // Code postal + ville (ex. "1029 Tunis"), separe de `address` (demande du
  // 3/12/2026) pour que la facture/le bon de livraison l'affichent sur sa
  // propre ligne au lieu de le coller a la suite de l'adresse. Voir la
  // migration migrerAdressePostale plus bas pour les entreprises deja
  // enregistrees dont l'adresse contenait deja ce decoupage via un saut de
  // ligne.
  postal_code: "",
  rne: "",
  tax_id: "",
  tel_fax: "",
  phone: "",
  email: "",
  rib: "",
  siege: "",
  logo_data_url: "",
  qr_data_url: "",
  // Variante noir et blanc du logo (voir Settings.jsx, "Bon de livraison" et
  // electron/lib/bonLivraisonTemplate.js) : utilisee en priorite sur les bons
  // de livraison, qui restent volontairement imprimables a l'encre noire
  // meme sur une imprimante non couleur. A defaut (pas encore renseignee),
  // le gabarit retombe sur logo_data_url.
  logo_bw_data_url: "",
  // Gabarit de facture ("classic" ou "lignes" — voir invoiceTemplate.js) :
  // "classic" par defaut pour toute nouvelle entreprise.
  invoice_template: "classic",
  // Gabarit de bon de livraison ("texbanner" ou "masterflag" — voir
  // electron/lib/bonLivraisonTemplate.js). Demande explicite de
  // l'utilisateur : TEXBANNER et MASTERFLAG doivent avoir des bons de
  // livraison visuellement tres differents, pour qu'un tiers ne devine pas
  // qu'il s'agit du meme groupe. "texbanner" par defaut pour toute nouvelle
  // entreprise (voir aussi devinerGabaritParNom dans bonLivraisonTemplate.js
  // pour les entreprises deja existantes pas encore migrees).
  bon_livraison_template: "texbanner",
  // Courte description de l'activite, affichee en accroche sous le nom de
  // l'entreprise sur le bon de livraison (voir bonLivraisonTemplate.js).
  activite: "",
  // Taux de TVA (en %) applique aux NOUVELLES factures de l'entreprise
  // (onglet Parametres, demande du 6/12/2026). Chaque facture enregistre
  // le taux utilise a sa creation (champ tauxTva), pour qu'un changement
  // ulterieur ici ne modifie jamais une facture deja emise.
  taux_tva: 19,
};

let filePath = null;
let legacyFilePath = null; // ancien fichier "settings.json" (une seule entreprise)
let store = null; // { companies: [...], active_company_id: string }

// placeholderAuto : marque une entreprise creee automatiquement en
// secours (poste tout juste installe/reinitialise, companies.json absent
// ou vide), PAS une entreprise ajoutee volontairement par l'utilisateur
// (voir addCompany) ni une recuperee depuis l'ancien format (elle contient
// deja de vraies donnees). Ce marqueur permet a syncOrchestrator.js de la
// reconnaitre et de l'ecarter une fois que la vraie entreprise arrive par
// la synchronisation, au lieu de la garder comme un deuxieme profil
// fantome "(Sans nom)" a cote de la bonne (voir retirerPlaceholdersVides).
// Il est retire des la premiere sauvegarde reelle sur cette entreprise
// (voir saveActiveCompany) : passe ce point, ce n'est plus un brouillon
// jetable mais une saisie de l'utilisateur, a conserver meme en cas de
// doublon.
function newCompany(fields = {}, { placeholderAuto = false } = {}) {
  const maintenant = new Date().toISOString();
  const company = { id: crypto.randomUUID(), ...COMPANY_DEFAULTS, createdAt: maintenant, updatedAt: maintenant, ...fields };
  if (placeholderAuto) company.estPlaceholderAuto = true;
  return company;
}

// Migration ponctuelle (demande explicite de l'utilisateur) : MASTERFLAG
// doit avoir un gabarit de facture different de TEXBANNER, sans que ce
// dernier ne change. Les entreprises deja enregistrees n'ont pas encore le
// champ `invoice_template` (ajoute apres coup) ; on l'assigne une seule
// fois ici, par nom (insensible a la casse/espaces), sans toucher aux
// entreprises deja migrees ni a celles qui ne s'appellent pas MASTERFLAG
// (qui restent "classic" par defaut, via l'affichage cote invoiceTemplate.js).
function migrateInvoiceTemplates(companies) {
  return companies.map((c) => {
    if (c.invoice_template) return c;
    if ((c.company_name || "").trim().toUpperCase() === "MASTERFLAG") {
      return { ...c, invoice_template: "lignes" };
    }
    return c;
  });
}

// Migration ponctuelle (demande explicite de l'utilisateur, redesign du bon
// de livraison) : assigne un gabarit "texbanner"/"masterflag" et une
// accroche d'activite par defaut aux deux entreprises existantes, une seule
// fois (meme logique que migrateInvoiceTemplates ci-dessus). N'ecrase jamais
// une valeur deja presente (saisie utilisateur ou migration anterieure) ;
// les entreprises qui ne s'appellent ni TEXBANNER ni MASTERFLAG retombent
// sur la valeur par defaut de COMPANY_DEFAULTS ("texbanner" + accroche
// vide), deja geree par newCompany/COMPANY_DEFAULTS pour toute entreprise
// n'ayant jamais ete sauvegardee.
function migrateBonLivraisonTemplates(companies) {
  return companies.map((c) => {
    if (c.bon_livraison_template && c.activite !== undefined && c.activite !== "") return c;
    const nom = (c.company_name || "").trim().toUpperCase();
    if (nom === "TEXBANNER") {
      return {
        ...c,
        bon_livraison_template: c.bon_livraison_template || "texbanner",
        activite: c.activite || "Fabrication de drapeaux, banderoles et articles publicitaires sur mesure",
      };
    }
    if (nom === "MASTERFLAG") {
      return {
        ...c,
        bon_livraison_template: c.bon_livraison_template || "masterflag",
        activite: c.activite || "Fabrication · Drapeaux · Banderoles · Winflag · Articles Publicitaires",
      };
    }
    return c.bon_livraison_template ? c : { ...c, bon_livraison_template: "texbanner" };
  });
}

// Migration ponctuelle (demande explicite de l'utilisateur, 3/12/2026) :
// l'adresse etait un seul champ ("address"), ou le code postal/ville etait
// parfois saisi a la suite sur une 2e ligne (separee par un vrai saut de
// ligne, par ex. TEXBANNER : "38 Rue ... Bab Saadoun\n1029 Tunis") - un saut
// de ligne a l'interieur d'un <p>/<span> HTML ne cree pas de retour a la
// ligne a l'affichage (juste un espace), ce qui collait les deux sur une
// seule ligne. Desormais un champ separe `postal_code` (voir
// COMPANY_DEFAULTS) permet a la facture de l'afficher sur sa propre ligne
// (electron/lib/invoiceTemplate.js). Idempotente (verifie `postal_code`
// deja present, meme vide, pour ne jamais rejouer) : pour une entreprise
// dont l'adresse contenait deja ce saut de ligne, on le decoupe une seule
// fois (dernier saut de ligne = frontiere adresse/code postal) ; sinon
// l'adresse reste telle quelle et `postal_code` demarre vide — a l'utilisateur
// de le renseigner depuis l'onglet Entreprise.
function migrerAdressePostale(companies) {
  return companies.map((c) => {
    if (c.postal_code !== undefined) return c;
    const adresse = c.address || "";
    const idx = adresse.lastIndexOf("\n");
    if (idx === -1) return { ...c, postal_code: "" };
    return {
      ...c,
      address: adresse.slice(0, idx).trim(),
      postal_code: adresse.slice(idx + 1).trim(),
    };
  });
}

function load() {
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    raw = null;
  }

  // Reprise du tout premier format (un seul profil, fichier "settings.json")
  // si companies.json n'existe pas encore : on ne perd pas ce qui a deja ete
  // saisi avant l'ajout du multi-entreprises.
  if (!raw && legacyFilePath) {
    try {
      const legacy = JSON.parse(fs.readFileSync(legacyFilePath, "utf-8"));
      if (legacy && legacy.company_name !== undefined) raw = legacy;
    } catch {
      // pas de fichier legacy, rien a reprendre
    }
  }

  if (!raw) {
    const company = newCompany({}, { placeholderAuto: true });
    return { companies: [company], active_company_id: company.id };
  }

  // Migration : les tout premiers profils (une seule entreprise) etaient
  // stockes a plat, sans tableau "companies". On les convertit une fois.
  if (!Array.isArray(raw.companies)) {
    const migrated = newCompany(raw);
    return { companies: [migrated], active_company_id: migrated.id };
  }

  if (raw.companies.length === 0) {
    const company = newCompany({}, { placeholderAuto: true });
    return { companies: [company], active_company_id: company.id };
  }

  const activeExists = raw.companies.some((c) => c.id === raw.active_company_id);
  return {
    companies: migrerAdressePostale(migrateBonLivraisonTemplates(migrateInvoiceTemplates(raw.companies))),
    active_company_id: activeExists ? raw.active_company_id : raw.companies[0].id,
  };
}

function persist() {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2), "utf-8");
  fs.renameSync(tmp, filePath);
}

function initDb(userDataDir) {
  fs.mkdirSync(userDataDir, { recursive: true });
  filePath = path.join(userDataDir, "companies.json");
  legacyFilePath = path.join(userDataDir, "settings.json");
  store = load();
  persist();
}

function listCompanies() {
  return store.companies.map(({ id, company_name, logo_data_url }) => ({ id, company_name, logo_data_url }));
}

function getActiveCompany() {
  return store.companies.find((c) => c.id === store.active_company_id) || store.companies[0];
}

function getCompanyById(id) {
  return store.companies.find((c) => c.id === id) || null;
}

function setActiveCompany(id) {
  if (store.companies.some((c) => c.id === id)) {
    store.active_company_id = id;
    persist();
  }
  return getActiveCompany();
}

function saveActiveCompany(fields) {
  const idx = store.companies.findIndex((c) => c.id === store.active_company_id);
  if (idx === -1) return getActiveCompany();
  // Une fois sauvegardee par l'utilisateur, ce n'est plus un brouillon
  // jetable (voir newCompany) meme si elle a ete creee automatiquement :
  // on retire le marqueur pour qu'elle ne soit plus jamais ecartee par
  // retirerPlaceholdersVides (syncOrchestrator.js).
  const { estPlaceholderAuto, ...sansMarqueur } = store.companies[idx];
  store.companies[idx] = {
    ...sansMarqueur,
    ...fields,
    id: store.companies[idx].id,
    updatedAt: new Date().toISOString(),
  };
  persist();
  return store.companies[idx];
}

// Version brute (toutes les entreprises) : reservee a la synchronisation
// entre postes (voir electron/lib/syncOrchestrator.js). Pas de suppression
// douce ici contrairement aux autres collections : l'app n'offre aucune
// fonctionnalite de suppression d'entreprise, donc pas de tombstone a
// propager.
function listAllForSync() {
  return store.companies;
}

// Remplace l'ensemble des profils entreprise par une liste deja fusionnee
// avec le distant (voir syncOrchestrator.js). L'entreprise active reste
// celle deja selectionnee sur ce poste si elle existe toujours dans la liste
// fusionnee, sinon on retombe sur la premiere (meme logique que load() au
// tout premier demarrage de l'app).
function remplacerCompanies(nouvelles) {
  store.companies = nouvelles;
  const activeExists = store.companies.some((c) => c.id === store.active_company_id);
  if (!activeExists) store.active_company_id = store.companies[0] ? store.companies[0].id : null;
  persist();
}

function addCompany(fields = {}) {
  const company = newCompany(fields);
  store.companies.push(company);
  store.active_company_id = company.id;
  persist();
  return company;
}

module.exports = {
  initDb,
  listCompanies,
  listAllForSync,
  getActiveCompany,
  getCompanyById,
  setActiveCompany,
  saveActiveCompany,
  addCompany,
  remplacerCompanies,
};
