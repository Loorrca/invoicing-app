"use strict";

const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, Menu } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");
const {
  initDb,
  listCompanies,
  getActiveCompany,
  getCompanyById,
  setActiveCompany,
  saveActiveCompany,
  addCompany,
} = require("./db");
const { initArticles, listArticles, addArticle, updateArticle, deleteArticle } = require("./articles");
const { initClients, listClients, addClient, updateClient, deleteClient } = require("./lib/clients");
const {
  initInvoices,
  listInvoices,
  getInvoice,
  nextNumero,
  addInvoice,
  updateInvoice,
  deleteInvoice,
  setComptable: setComptableFacture,
} = require("./invoices");
const { renderInvoiceHtml, calculerTotaux, tauxTvaFacture } = require("./lib/invoiceTemplate");
const {
  initBonsLivraison,
  listBonsLivraison,
  getBonLivraison,
  nextNumero: nextNumeroBonLivraison,
  addBonLivraison,
  updateBonLivraison,
  deleteBonLivraison,
  marquerFactures: marquerBonsLivraisonFactures,
  delierFacture: delierBonsLivraisonDeFacture,
} = require("./bonsLivraison");
const { renderBonLivraisonHtml } = require("./lib/bonLivraisonTemplate");
const {
  initStock,
  listArticlesSuivis,
  toutesLesQuantites,
  suivreArticle,
  lierCode,
  delierCode,
  retirerSuivi,
  ajusterManuellement,
  appliquerMouvementsPourLignes,
  annulerMouvementsPourSource,
} = require("./stock");
const {
  initAchats,
  listAchats,
  addAchat,
  updateAchat,
  deleteAchat,
  setComptable: setComptableAchat,
} = require("./achats");
const exportComptable = require("./lib/exportComptable");
const { montantsAchat, retenueAchat } = require("./lib/retenueAchats");
const devisStore = require("./devis");
const {
  initFournisseurs,
  listFournisseurs,
  addFournisseur,
  updateFournisseur,
  deleteFournisseur,
  getFournisseurParId,
} = require("./lib/fournisseurs");
const tejDepots = require("./lib/tejDepots");
const { preparerDeclarationTej } = require("./lib/tejXml");
const { initPayments, releveDirFor, scanPayments, verifyPayment, importActivityFile, manualMatch } = require("./payments");
const { initBackup, exportBackup, importBackup, getLastBackupInfo } = require("./backup");
const { initLock, hasPassword, verifyPassword, setPassword } = require("./lib/appLock");
const driveSync = require("./lib/driveSync");
const {
  initSyncOrchestrator,
  executerCycleDeSync,
  synchroniserFacturesAvantNumerotation,
  synchroniserBonsLivraisonAvantNumerotation,
  synchroniserAchats,
  synchroniserTejDepots,
  synchroniserPaiements,
  synchroniserDevisAvantNumerotation,
} = require("./lib/syncOrchestrator");

// Optionnel : si le module n'est pas installe (npm install manquant), on se
// contente de ne pas numeroter les pages plutot que de planter l'appli.
let PDFLib = null;
try {
  PDFLib = require("pdf-lib");
} catch {
  // voir ajouterNumerosDePage ci-dessous
}

// Idem pour electron-updater : tant que "npm install" n'a pas ete relance
// pour recuperer cette nouvelle dependance, le bouton "Mise a jour" affiche
// un message clair plutot que de faire planter l'appli au demarrage.
let autoUpdater = null;
try {
  ({ autoUpdater } = require("electron-updater"));
} catch {
  // voir checkForUpdates ci-dessous
}

// --------------------------------------------------------------------------
// Synchronisation entre postes (voir electron/lib/driveSync.js et
// syncMerge.js) : chemin fixe du fichier de cles du compte de service, et id
// du dossier Drive partage. Le chemin suit app.getPath("userData"), le meme
// dossier que companies.json/clients.json/invoices.json/articles.json —
// c'est-a-dire %APPDATA%\invoicing-app\drive-sync-key.json sous Windows (les
// deux postes de production) et ~/.config/invoicing-app/drive-sync-key.json
// sous Linux (ce poste de dev/test). Le fichier n'est JAMAIS dans le depot ni
// le build (voir .gitignore) : il est depose a la main, une fois par poste.
const DRIVE_SYNC_FOLDER_ID = "1RnP93zlOBc0RHA31HpbAQVXvHuoLC4Lq";

function driveSyncKeyFilePath() {
  return path.join(app.getPath("userData"), "drive-sync-key.json");
}

// N'initialise le transport que si le fichier de cles existe deja sur ce
// poste : sur un poste pas encore configure, c'est un no-op silencieux (voir
// driveSync.estConfigure()) — aucun changement de comportement pour l'instant,
// le cycle telecharger/fusionner/renvoyer reste a construire une fois ce
// transport verifie avec de vraies cles.
function configurerSynchronisationDrive() {
  const keyFilePath = driveSyncKeyFilePath();
  if (!fs.existsSync(keyFilePath)) return;
  try {
    driveSync.initDriveSync({ keyFilePath, folderId: DRIVE_SYNC_FOLDER_ID });
    console.log(`Sync Drive : cle trouvee, transport initialise (${keyFilePath})`);
  } catch (err) {
    console.error("Sync Drive : initialisation echouee", err);
  }
}

const isDev = !app.isPackaged;

// Force la locale de Chromium en francais : c'est ce qui controle le format
// (jj/mm/aaaa) et la langue du selecteur natif <input type="date"> (le seul
// attribut HTML "lang" sur l'input ne suffit pas, Chromium se base sur la
// locale de l'appli). Doit etre fait avant app.whenReady().
app.commandLine.appendSwitch("lang", "fr");

let mainWindow = null;

// Le build de production (Vite) charge des modules ES ("type=module"), que
// Chromium refuse d'executer depuis une URL file:// (erreur CORS). On sert
// donc le dossier dist/ via un protocole prive "app://", qui se comporte
// comme http:// et n'a pas cette restriction.
const DIST_DIR = path.join(__dirname, "..", "dist");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

function registerAppProtocol() {
  protocol.handle("app", (request) => {
    const url = new URL(request.url);
    let filePath = path.join(DIST_DIR, decodeURIComponent(url.pathname));
    if (url.pathname === "/" || url.pathname === "") {
      filePath = path.join(DIST_DIR, "index.html");
    }
    return net.fetch(pathToFileURL(filePath).toString());
  });
}

// Barre de menu (menu natif de la fenetre : Fichier / Edition / Affichage /
// Aide). Sans ceci, Electron affiche son menu par defaut en anglais ; on le
// remplace ici pour qu'il soit dans la langue de l'app et pour y ajouter
// l'entree "A propos" (credit/copyright).
function buildMenu() {
  const isMac = process.platform === "darwin";

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: "about" },
              { type: "separator" },
              { role: "services" },
              { type: "separator" },
              { role: "hide" },
              { role: "hideOthers" },
              { role: "unhide" },
              { type: "separator" },
              { role: "quit" },
            ],
          },
        ]
      : []),
    {
      label: "Fichier",
      submenu: [isMac ? { role: "close" } : { role: "quit", label: "Quitter" }],
    },
    {
      label: "Edition",
      submenu: [
        { role: "undo", label: "Annuler" },
        { role: "redo", label: "Retablir" },
        { type: "separator" },
        { role: "cut", label: "Couper" },
        { role: "copy", label: "Copier" },
        { role: "paste", label: "Coller" },
        { role: "selectAll", label: "Tout selectionner" },
      ],
    },
    {
      label: "Affichage",
      submenu: [
        { role: "reload", label: "Recharger" },
        { role: "forceReload", label: "Recharger (forcer)" },
        { role: "toggleDevTools", label: "Outils de developpement" },
        { type: "separator" },
        { role: "resetZoom", label: "Zoom normal" },
        { role: "zoomIn", label: "Zoom avant" },
        { role: "zoomOut", label: "Zoom arriere" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Plein ecran" },
      ],
    },
    {
      label: "Mise a jour",
      click: () => checkForUpdates(),
    },
    {
      label: "Aide",
      submenu: [
        {
          label: "A propos de Facturation",
          click: () => {
            dialog.showMessageBox(mainWindow, {
              type: "info",
              title: "A propos de Facturation",
              message: "Facturation",
              detail:
                "Application de facturation et de suivi des paiements.\n\n" +
                "© Mohamed Bouzidi 2026\nTous droits reserves.",
              buttons: ["Fermer"],
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// --------------------------------------------------------------------------
// Mise a jour (bouton "Mise a jour" dans la barre de menu, a cote de
// "Aide") : va chercher la derniere Release GitHub du depot, telecharge le
// nouvel installeur si une version plus recente existe, puis demande a
// l'utilisateur s'il veut redemarrer maintenant pour l'installer. Remplace
// le desinstaller/reinstaller l'exe a la main depuis GitHub. Repose sur
// electron-updater + la config "publish" (provider github) dans
// package.json ; le workflow CI (.github/workflows/build-windows.yml)
// publie l'installeur ET le fichier latest.yml necessaire a la detection
// de version sur chaque tag vX.Y.Z.
// --------------------------------------------------------------------------

let updateCheckEnCours = false;

function configurerAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;

  autoUpdater.on("update-available", (info) => {
    dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Mise a jour",
      message: `Nouvelle version disponible : ${info.version}`,
      detail: "Telechargement en cours ; vous serez prevenu une fois prete a installer.",
      buttons: ["OK"],
    });
  });

  autoUpdater.on("update-not-available", () => {
    updateCheckEnCours = false;
    dialog.showMessageBox(mainWindow, {
      type: "info",
      title: "Mise a jour",
      message: "Vous avez deja la derniere version de Facturation.",
      buttons: ["OK"],
    });
  });

  autoUpdater.on("error", (err) => {
    updateCheckEnCours = false;
    dialog.showMessageBox(mainWindow, {
      type: "error",
      title: "Mise a jour",
      message: "Impossible de verifier ou de telecharger la mise a jour.",
      detail: String(err?.message || err),
      buttons: ["OK"],
    });
  });

  autoUpdater.on("update-downloaded", (info) => {
    updateCheckEnCours = false;
    dialog
      .showMessageBox(mainWindow, {
        type: "question",
        title: "Mise a jour prete",
        message: `La version ${info.version} est prete a etre installee.`,
        detail: "L'application va redemarrer pour terminer l'installation.",
        buttons: ["Redemarrer maintenant", "Plus tard"],
        defaultId: 0,
        cancelId: 1,
      })
      .then(({ response }) => {
        if (response === 0) autoUpdater.quitAndInstall();
      });
  });
}

// --------------------------------------------------------------------------
// Cycle de synchronisation periodique (voir electron/lib/syncOrchestrator.js)
// : un premier cycle peu apres le demarrage (le temps que l'appli finisse de
// charger), puis un cycle toutes les 5 minutes. Ne fait rien de visible tant
// que la cle n'est pas configuree sur ce poste (voir executerCycleDeSync) —
// le minuteur tourne alors "dans le vide", ce qui est le comportement voulu
// avant que l'utilisateur n'ait place le fichier de cles ici.
// --------------------------------------------------------------------------

const SYNC_PERIODIQUE_MS = 5 * 60 * 1000;

function demarrerSyncPeriodique() {
  setTimeout(() => {
    executerCycleDeSync().catch((err) => console.error("Sync Drive : echec du cycle initial", err));
  }, 5000);

  setInterval(() => {
    executerCycleDeSync().catch((err) => console.error("Sync Drive : echec du cycle periodique", err));
  }, SYNC_PERIODIQUE_MS);
}

function checkForUpdates() {
  if (!autoUpdater) {
    dialog.showMessageBox(mainWindow, {
      type: "error",
      title: "Mise a jour",
      message: "Le module de mise a jour n'est pas installe dans cette version de l'application.",
      buttons: ["OK"],
    });
    return;
  }
  if (updateCheckEnCours) return;
  updateCheckEnCours = true;
  autoUpdater.checkForUpdates().catch(() => {
    // l'evenement "error" ci-dessus affiche deja le message a l'utilisateur
    updateCheckEnCours = false;
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 900,
    minHeight: 640,
    // Fenetre cachee le temps du premier affichage, puis ouverte agrandie
    // (plein ecran, barre des taches et barre de titre conservees) : demande
    // du 6/12/2026. width/height ci-dessus restent la taille utilisee si
    // l'utilisateur la "restaure" ensuite.
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.maximize();
    mainWindow.show();
  });

  if (isDev) {
    mainWindow.loadURL("http://localhost:5173");
    // Outils de developpement disponibles a la demande (Ctrl+Shift+I), plus
    // ouverts automatiquement a chaque lancement.
  } else {
    mainWindow.loadURL("app://bundle/index.html");
  }
}

app.whenReady().then(() => {
  registerAppProtocol();
  initDb(app.getPath("userData"));
  initArticles(app.getPath("userData"), listCompanies().map((c) => c.id));
  initClients(app.getPath("userData"));
  initInvoices(app.getPath("userData"));
  initBonsLivraison(app.getPath("userData"));
  devisStore.initDevis(app.getPath("userData"));
  initStock(app.getPath("userData"));
  initAchats(app.getPath("userData"));
  initFournisseurs(app.getPath("userData"));
  tejDepots.initTejDepots(app.getPath("userData"));
  initSyncOrchestrator(app.getPath("userData"));
  initPayments(app.getPath("userData"), dossierFacturationBase());
  initBackup(app.getPath("userData"), dossierFacturationBase());
  initLock(app.getPath("userData"));
  configurerSynchronisationDrive();
  demarrerSyncPeriodique();
  configurerAutoUpdater();
  buildMenu();
  createWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

// --------------------------------------------------------------------------
// IPC : entreprises (profil + selecteur actif)
// --------------------------------------------------------------------------

ipcMain.handle("companies:list", () => listCompanies());

ipcMain.handle("companies:getActive", () => getActiveCompany());

ipcMain.handle("companies:setActive", (_event, id) => setActiveCompany(id));

ipcMain.handle("companies:saveActive", (_event, fields) => saveActiveCompany(fields));

ipcMain.handle("companies:add", (_event, fields) => addCompany(fields));

// --------------------------------------------------------------------------
// IPC : verrouillage de l'application (voir electron/lib/appLock.js) - ecran
// de mot de passe au demarrage, configure depuis Settings.jsx. Local a ce
// poste, jamais synchronise entre postes.
// --------------------------------------------------------------------------

ipcMain.handle("lock:status", () => ({ hasPassword: hasPassword() }));

ipcMain.handle("lock:unlock", (_event, password) => ({ ok: verifyPassword(password) }));

ipcMain.handle("lock:setPassword", (_event, password) => setPassword(password));

// --------------------------------------------------------------------------
// IPC : catalogue d'articles
// --------------------------------------------------------------------------

ipcMain.handle("articles:list", () => listArticles(getActiveCompany().id));

ipcMain.handle("articles:add", (_event, fields) => addArticle(getActiveCompany().id, fields));

ipcMain.handle("articles:update", (_event, { id, fields }) => updateArticle(id, fields));

ipcMain.handle("articles:delete", (_event, id) => deleteArticle(id));

// --------------------------------------------------------------------------
// IPC : suivi de stock (voir electron/stock.js) - commun aux deux
// entreprises, un article suivi pouvant regrouper plusieurs codes
// equivalents (un par catalogue d'entreprise portant la meme reference).
// --------------------------------------------------------------------------

// Liste des articles suivis + leur quantite actuelle (somme des mouvements
// de tous leurs codes equivalents), pour l'affichage de l'onglet Stock.
ipcMain.handle("stock:list", () => {
  const quantites = toutesLesQuantites();
  return listArticlesSuivis().map((a) => ({ ...a, quantite: quantites.get(a.id) || 0 }));
});

// Catalogue fusionne (deduplique par code) des articles des DEUX
// entreprises, pour les selecteurs "Suivre un article"/"Lier un code" - un
// meme code peut exister dans les deux catalogues, on ne le propose qu'une
// fois.
ipcMain.handle("stock:catalogueArticles", () => {
  const vu = new Map();
  for (const company of listCompanies()) {
    for (const article of listArticles(company.id)) {
      const code = String(article.code || "").trim();
      if (!code || vu.has(code)) continue;
      vu.set(code, { code, designation: article.designation || "" });
    }
  }
  return [...vu.values()].sort((a, b) => a.code.localeCompare(b.code, "fr", { numeric: true }));
});

// `fields.codes` : un ou plusieurs codes equivalents choisis d'emblee (ex.
// le code TEXBANNER et celui de MASTERFLAG pour la meme reference) - voir
// stock.js, suivreArticle.
ipcMain.handle("stock:suivreArticle", (_event, fields) => suivreArticle(fields));

// Rattache un code equivalent supplementaire a un article deja suivi,
// decouvert apres coup (voir stock.js, lierCode).
ipcMain.handle("stock:lierCode", (_event, { articleId, code }) => lierCode(articleId, code));

ipcMain.handle("stock:delierCode", (_event, { articleId, code }) => delierCode(articleId, code));

ipcMain.handle("stock:retirerSuivi", (_event, articleId) => retirerSuivi(articleId));

ipcMain.handle("stock:ajusterManuellement", (_event, { articleId, nouvelleQuantite }) =>
  ajusterManuellement(articleId, nouvelleQuantite)
);

// --------------------------------------------------------------------------
// IPC : achats (factures fournisseurs, voir electron/achats.js)
//
// Depuis le 6/12/2026, chaque achat est saisi a la main dans l'onglet Achats
// (fournisseur, entreprise, montant, TVA, retenue), l'ancien flux photo
// (page mobile + depot sur Drive + lecture du montant par OCR) ayant ete
// retire : trop peu d'informations exploitables pour l'export TEJ. Seul
// subsiste l'affichage de la photo des achats enregistres avant (champ
// photoFileId, voir achats:ouvrirPhoto).
// --------------------------------------------------------------------------

function mimeDepuisNomFichier(nom) {
  const ext = String(nom || "").split(".").pop().toLowerCase();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "heic" || ext === "heif") return "image/heic";
  return "image/jpeg";
}

async function telechargerPhotoEnDataUrl(fileId, nom) {
  const buffer = await driveSync.telechargerFichierBinaire(fileId);
  return `data:${mimeDepuisNomFichier(nom)};base64,${buffer.toString("base64")}`;
}

ipcMain.handle("achats:list", () => listAchats());

ipcMain.handle("achats:ouvrirPhoto", (_event, { fileId, nom }) => telechargerPhotoEnDataUrl(fileId, nom));

ipcMain.handle("achats:enregistrer", async (_event, fields) => {
  const achat = addAchat(fields || {});
  await synchroniserAchats();
  return achat;
});

// Complete/corrige un achat deja enregistre (entreprise, fournisseur, TVA,
// timbre, retenue - voir updateAchat dans electron/achats.js).
ipcMain.handle("achats:mettreAJour", async (_event, { id, fields }) => {
  const achat = updateAchat(id, fields || {});
  await synchroniserAchats();
  return achat;
});

ipcMain.handle("achats:supprimer", async (_event, id) => {
  deleteAchat(id);
  await synchroniserAchats();
});

// --------------------------------------------------------------------------
// IPC : fournisseurs et export des certificats de retenue a la source vers
// la plateforme TEJ (voir electron/lib/fournisseurs.js, lib/retenueAchats.js et
// lib/tejXml.js). Demande du 4/12/2026.
// --------------------------------------------------------------------------

ipcMain.handle("fournisseurs:list", () => listFournisseurs());

ipcMain.handle("fournisseurs:add", (_event, fields) => addFournisseur(fields));

ipcMain.handle("fournisseurs:update", (_event, { id, fields }) => updateFournisseur(id, fields));

ipcMain.handle("fournisseurs:delete", (_event, id) => deleteFournisseur(id));

// Fichiers XML TEJ ranges comme les factures : Facturation/TEJ/<Entreprise>/.
function tejDirFor(company) {
  const dir = path.join(dossierFacturationBase(), "Facturation", "TEJ", sanitizeForPath(company.company_name));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function preparerTej({ entrepriseId, annee, mois }) {
  const company = getCompanyById(entrepriseId);
  if (!company) throw new Error("Entreprise introuvable");
  if (!/^\d{4}$/.test(String(annee)) || !/^(0[1-9]|1[0-2])$/.test(String(mois))) {
    throw new Error("Mois invalide");
  }
  // Ce qui a deja ete depose sur TEJ pour ce mois (voir lib/tejDepots.js) :
  // s'il y en a, le fichier suivant sera une declaration rectificative.
  const depot = tejDepots.getDepot(company.id, String(annee), String(mois));
  return {
    company,
    depot,
    declaration: preparerDeclarationTej({
      company,
      achats: listAchats(),
      getFournisseur: getFournisseurParId,
      annee: String(annee),
      mois: String(mois),
      deposes: depot?.certificats || null,
    }),
  };
}

// Resume du suivi des depots d'un mois, pour l'ecran.
function resumeDepot(depot) {
  if (!depot) return { historique: [], enAttente: null };
  return {
    historique: (depot.depots || []).map(({ deposeLe, acte, nomFichier, nombre }) => ({ deposeLe, acte, nomFichier, nombre })),
    enAttente: depot.enAttente
      ? {
          creeLe: depot.enAttente.creeLe,
          acte: depot.enAttente.acte,
          nomFichier: depot.enAttente.nomFichier,
          nombre: Object.keys(depot.enAttente.certificats || {}).length,
        }
      : null,
  };
}

// Apercu avant creation du fichier : certificats retenus + problemes a
// corriger (sans le contenu XML lui-meme, inutile a l'ecran).
ipcMain.handle("tej:apercu", (_event, params) => {
  const { depot, declaration } = preparerTej(params || {});
  const { xml, etat, ...apercu } = declaration;
  return { ...apercu, pret: !!xml, suivi: resumeDepot(depot) };
});

ipcMain.handle("tej:exporter", (_event, params) => {
  const { company, declaration } = preparerTej(params || {});
  if (!declaration.xml) {
    throw new Error(declaration.erreurs[0] || declaration.avertissements[0] || "Rien a exporter pour ce mois.");
  }
  const chemin = path.join(tejDirFor(company), declaration.nomFichier);
  fs.writeFileSync(chemin, declaration.xml, "utf-8");
  // Retenu "en attente" jusqu'a ce que l'utilisateur confirme l'avoir depose
  // sur TEJ (tej:marquerDepose) : c'est alors l'etat de reference du mois.
  tejDepots.enregistrerFichierCree(company.id, String(params.annee), String(params.mois), {
    acte: declaration.acte,
    nomFichier: declaration.nomFichier,
    certificats: declaration.etat,
  });
  return {
    chemin,
    nomFichier: declaration.nomFichier,
    acte: declaration.acte,
    nombre:
      declaration.mode === "rectificatif"
        ? declaration.ajouts.length + declaration.modifications.length + declaration.annulations.length
        : declaration.certificats.length,
  };
});

ipcMain.handle("tej:marquerDepose", async (_event, { entrepriseId, annee, mois }) => {
  tejDepots.marquerDepose(entrepriseId, String(annee), String(mois));
  await synchroniserTejDepots();
});

ipcMain.handle("tej:annulerDernierDepot", async (_event, { entrepriseId, annee, mois }) => {
  tejDepots.annulerDernierDepot(entrepriseId, String(annee), String(mois));
  await synchroniserTejDepots();
});

ipcMain.handle("tej:afficherFichier", (_event, chemin) => {
  shell.showItemInFolder(chemin);
});

// --------------------------------------------------------------------------
// IPC : export mensuel pour le comptable (demande du 22/12/2026, voir
// electron/lib/exportComptable.js). L'utilisateur coche les factures de vente
// (onglet Factures) et d'achat (onglet Achats) a envoyer ; les cases restent
// cochees d'un onglet a l'autre et d'un poste a l'autre (champ `comptable`
// des enregistrements, synchronise avec invoices.json / achats.json). Un seul
// bouton cree l'archive ZIP pour l'entreprise active, puis note la date
// d'envoi sur chaque document exporte.
// --------------------------------------------------------------------------

function comptableDirFor(company) {
  const dir = path.join(dossierFacturationBase(), "Facturation", "Comptable", sanitizeForPath(company.company_name));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function facturesCocheesComptable(company) {
  return listInvoices(company.id).filter((f) => f.comptable?.aEnvoyer);
}

function achatsCochesComptable() {
  return listAchats().filter((a) => a.comptable?.aEnvoyer);
}

function resumeComptable() {
  const company = getActiveCompany();
  const achats = achatsCochesComptable();
  return {
    ventes: facturesCocheesComptable(company).length,
    achats: achats.filter((a) => a.entrepriseId === company.id).length,
    // Achats coches mais rattaches a une autre entreprise (ou a aucune) :
    // ils ne partent pas avec cette entreprise.
    achatsAutres: achats.filter((a) => a.entrepriseId !== company.id).length,
  };
}

// Envoi Drive groupe : cocher plusieurs cases a la suite ne declenche qu'une
// synchronisation, quelques secondes apres la derniere.
let minuteurSyncComptable = null;
const collectionsComptableAEnvoyer = new Set();
function synchroniserComptablePlusTard(type) {
  collectionsComptableAEnvoyer.add(type);
  clearTimeout(minuteurSyncComptable);
  minuteurSyncComptable = setTimeout(() => {
    const types = [...collectionsComptableAEnvoyer];
    collectionsComptableAEnvoyer.clear();
    if (types.includes("vente")) synchroniserFacturesAvantNumerotation().catch(() => {});
    if (types.includes("achat")) synchroniserAchats().catch(() => {});
  }, 4000);
}

function setComptableDocument(type, id, patch) {
  return type === "achat" ? setComptableAchat(id, patch) : setComptableFacture(id, patch);
}

ipcMain.handle("comptable:resume", () => resumeComptable());

// { type: "vente" | "achat", ids: [...], aEnvoyer: bool }
ipcMain.handle("comptable:cocher", (_event, { type, ids, aEnvoyer } = {}) => {
  const genre = type === "achat" ? "achat" : "vente";
  for (const id of Array.isArray(ids) ? ids : []) setComptableDocument(genre, id, { aEnvoyer: !!aEnvoyer });
  synchroniserComptablePlusTard(genre);
  return resumeComptable();
});

// PDF d'une facture enregistree, regenere s'il manque (meme logique que
// invoice:openPdf).
async function pdfFacturePourExport(record) {
  if (record.filePath && fs.existsSync(record.filePath)) return record.filePath;
  const company = companySnapshotPourRegeneration(record);
  const filePath = invoiceFilePath(company, record.numero);
  await writePdfToFile(renderInvoiceHtml(company, record), filePath);
  updateInvoice(record.id, { filePath });
  return filePath;
}

function cheminLibre(dossier, base, extension) {
  let chemin = path.join(dossier, `${base}${extension}`);
  for (let n = 2; fs.existsSync(chemin); n++) chemin = path.join(dossier, `${base} (${n})${extension}`);
  return chemin;
}

ipcMain.handle("comptable:exporter", async () => {
  const company = getActiveCompany();
  const factures = facturesCocheesComptable(company);
  const achats = achatsCochesComptable().filter((a) => a.entrepriseId === company.id);
  if (factures.length === 0 && achats.length === 0) {
    throw new Error("Aucune facture ni aucun achat coché pour cette entreprise.");
  }
  const avertissements = [];

  const fichiersVentes = [];
  const nomsPdf = new Map();
  for (const f of factures) {
    try {
      const chemin = await pdfFacturePourExport(f);
      const nom = path.basename(invoiceFilePath(company, f.numero));
      nomsPdf.set(f.id, nom);
      fichiersVentes.push({ nom, contenu: fs.readFileSync(chemin) });
    } catch (err) {
      avertissements.push(`PDF de la facture ${f.numero || "(sans numéro)"} introuvable : ${err?.message || err}`);
    }
  }

  // Anciennes photos d'achats (saisis avant le 6/12/2026), stockees sur Drive.
  const fichiersAchats = [];
  const nomsPhotos = new Map();
  for (const a of achats) {
    if (!a.photoFileId) continue;
    const nom = `photo-${sanitizeForPath(a.date || "")}-${sanitizeForPath(a.numeroFacture || a.id.slice(0, 8))}${path.extname(a.photoNom || "") || ".jpg"}`;
    try {
      fichiersAchats.push({ nom, contenu: await driveSync.telechargerFichierBinaire(a.photoFileId) });
      nomsPhotos.set(a.id, nom);
    } catch (err) {
      avertissements.push(`Photo de l'achat du ${a.date} non téléchargée : ${err?.message || err}`);
    }
  }

  const lignesVentes = exportComptable.lignesJournalVentes(factures, {
    // Totaux enregistres avec la facture (ceux de la liste Factures ; pour les
    // anciennes factures importees, ceux du document d'origine), recalcules
    // seulement s'ils manquent.
    totauxDe: (f) =>
      Number.isFinite(Number(f.totaux?.ttc)) && f.totaux?.ttc !== null
        ? f.totaux
        : calculerTotaux(f.lignes || [], f.avecFodec !== false, !!f.avecTimbre, f.timbre, !!f.prixImposesTtc, tauxTvaFacture(f)),
    tauxDe: (f) => tauxTvaFacture(f),
    nomFichierDe: (f) => nomsPdf.get(f.id) || "",
  });
  const lignesAchats = exportComptable.lignesJournalAchats(achats, {
    getFournisseur: getFournisseurParId,
    montantsAchat,
    retenueAchat,
    nomPhotoDe: (a) => nomsPhotos.get(a.id) || "",
  });
  const contenu = exportComptable.construireZip({
    AdmZip: require("adm-zip"),
    XLSX: require("xlsx"),
    lignesVentes,
    lignesAchats,
    fichiersVentes,
    fichiersAchats,
  });

  const mois = exportComptable.moisReference([...factures, ...achats]);
  const chemin = cheminLibre(comptableDirFor(company), `Comptable ${sanitizeForPath(company.company_name)} ${mois}`, ".zip");
  fs.writeFileSync(chemin, contenu);

  // Date d'envoi notee, cases decochees ; l'etat precedent est renvoye a
  // l'ecran pour pouvoir annuler (comptable:annulerEnvoi).
  const aujourdhui = new Date().toISOString().slice(0, 10);
  const precedents = [];
  for (const [type, liste] of [["vente", factures], ["achat", achats]]) {
    for (const d of liste) {
      precedents.push({ type, id: d.id, comptable: { aEnvoyer: true, envoyeLe: d.comptable?.envoyeLe || "" } });
      setComptableDocument(type, d.id, { aEnvoyer: false, envoyeLe: aujourdhui });
    }
  }
  if (factures.length) synchroniserComptablePlusTard("vente");
  if (achats.length) synchroniserComptablePlusTard("achat");

  return {
    chemin,
    nomFichier: path.basename(chemin),
    ventes: factures.length,
    achats: achats.length,
    avertissements,
    precedents,
  };
});

ipcMain.handle("comptable:annulerEnvoi", (_event, precedents) => {
  for (const p of Array.isArray(precedents) ? precedents : []) {
    const type = p.type === "achat" ? "achat" : "vente";
    setComptableDocument(type, p.id, { aEnvoyer: !!p.comptable?.aEnvoyer, envoyeLe: p.comptable?.envoyeLe || "" });
    synchroniserComptablePlusTard(type);
  }
  return resumeComptable();
});

ipcMain.handle("comptable:afficherFichier", (_event, chemin) => {
  shell.showItemInFolder(chemin);
});

// --------------------------------------------------------------------------
// IPC : catalogue de clients
// --------------------------------------------------------------------------

ipcMain.handle("clients:list", () => listClients());

ipcMain.handle("clients:add", (_event, fields) => addClient(fields));

ipcMain.handle("clients:update", (_event, { id, fields }) => updateClient(id, fields));

ipcMain.handle("clients:delete", (_event, id) => deleteClient(id));

// --------------------------------------------------------------------------
// IPC : historique des factures
// --------------------------------------------------------------------------

ipcMain.handle("invoices:list", () => listInvoices(getActiveCompany().id));

ipcMain.handle("invoices:get", (_event, id) => getInvoice(id));

// Avant de proposer un numero, on tente une synchro rapide des factures
// (voir synchroniserFacturesAvantNumerotation) : si l'autre poste a emis des
// factures depuis le dernier cycle periodique, on en tient compte plutot que
// de risquer un numero deja pris. Echoue silencieusement si Drive n'est pas
// joignable a cet instant (pas de cle configuree, reseau coupe, etc.).
//
// Cette synchro est un aller-retour reseau (quelques secondes), ce qui rend
// l'onglet "Nouvelle facture" perceptiblement lent a l'ouverture si on
// attend systematiquement dessus avant d'afficher quoi que ce soit (voir
// invoices:nextNumeroLocal juste en dessous, qui repond instantanement avec
// les donnees locales pour un premier affichage, pendant que celle-ci tourne
// en arriere-plan et vient corriger le champ si besoin une fois revenue).
ipcMain.handle("invoices:nextNumero", async () => {
  await synchroniserFacturesAvantNumerotation();
  return nextNumero(getActiveCompany().id);
});

// Meme calcul que ci-dessus, mais sans la synchro Drive prealable : lit
// uniquement l'etat local deja en memoire, repond donc immediatement. Sert
// au premier affichage du numero propose (ouverture de l'onglet "Nouvelle
// facture", ou juste apres l'enregistrement d'une facture) pour que le champ
// ne reste jamais plusieurs secondes sur son texte d'exemple (le placeholder
// "2026001" de l'input, qui n'est qu'un indice de format et pas une vraie
// proposition) — invoices:nextNumero (avec sa synchro) reste appele juste
// derriere pour corriger silencieusement le champ si une autre machine a
// emis une facture entretemps. Ca ne protege que la PROPOSITION affichee :
// invoice:generatePdf (l'enregistrement reel) n'appelle aucune des deux, il
// prend tel quel le numero present dans le champ au moment du clic et se
// contente de refuser un doublon deja present localement. Mieux vaut donc
// enregistrer peu de temps apres l'ouverture de l'onglet qu'apres l'avoir
// laisse ouvert longtemps.
ipcMain.handle("invoices:nextNumeroLocal", () => nextNumero(getActiveCompany().id));

ipcMain.handle("invoices:delete", (_event, id) => {
  const record = getInvoice(id);
  if (record?.filePath) {
    try {
      fs.unlinkSync(record.filePath);
    } catch {
      // fichier deja absent ou deplace : on retire quand meme l'entree
    }
  }
  // Delie les bons de livraison a l'origine de cette facture (voir
  // "Creer la facture" dans BonsLivraison.jsx) : supprimer la facture doit
  // rendre ces bons de nouveau selectionnables pour une nouvelle facture,
  // plutot que de les laisser marques "facturés" vers une facture qui
  // n'existe plus.
  delierBonsLivraisonDeFacture(id);
  // Si cette facture avait deduit du stock directement (voir
  // invoice:generatePdf : seules les factures SANS bon de livraison
  // d'origine deduisent) ne touche a rien pour une facture issue de bons de
  // livraison, deja deduite a leur niveau.
  annulerMouvementsPourSource("invoice", id);
  deleteInvoice(id);
  return true;
});

// --------------------------------------------------------------------------
// IPC : historique des bons de livraison (voir electron/bonsLivraison.js) -
// memes principes que les factures ci-dessus (numerotation separee, synchro
// avant numerotation, proposition locale instantanee puis correction), mais
// sans aucun prix/total : un bon de livraison n'est qu'une preuve de
// livraison, jamais un document fiscal.
// --------------------------------------------------------------------------

ipcMain.handle("bonsLivraison:list", () => listBonsLivraison(getActiveCompany().id));

ipcMain.handle("bonsLivraison:get", (_event, id) => getBonLivraison(id));

ipcMain.handle("bonsLivraison:nextNumero", async () => {
  await synchroniserBonsLivraisonAvantNumerotation();
  return nextNumeroBonLivraison(getActiveCompany().id);
});

ipcMain.handle("bonsLivraison:nextNumeroLocal", () => nextNumeroBonLivraison(getActiveCompany().id));

ipcMain.handle("bonsLivraison:delete", (_event, id) => {
  const record = getBonLivraison(id);
  if (record?.filePath) {
    try {
      fs.unlinkSync(record.filePath);
    } catch {
      // fichier deja absent ou deplace : on retire quand meme l'entree
    }
  }
  // Un bon de livraison deduit TOUJOURS le stock a sa creation (voir
  // bonLivraison:generatePdf) : sa suppression reaccredite systematiquement
  // ce qui avait ete deduit.
  annulerMouvementsPourSource("bonLivraison", id);
  deleteBonLivraison(id);
  return true;
});

// Marque un ou plusieurs bons de livraison comme factures (voir
// NewInvoice.jsx : "Creer la facture" depuis l'onglet Bons de livraison).
// Purement declaratif cote donnees (n'affecte ni le PDF deja genere du bon de
// livraison, ni son numero) : sert seulement a afficher "Facture" en face de
// ces bons de livraison et a empecher de les refacturer une deuxieme fois
// par erreur.
ipcMain.handle("bonsLivraison:marquerFactures", (_event, { ids, factureId, factureNumero }) =>
  marquerBonsLivraisonFactures(ids, factureId, factureNumero)
);

// --------------------------------------------------------------------------
// IPC : generation de facture PDF
// --------------------------------------------------------------------------

// Les factures sont rangees automatiquement dans Facturation/Factures/
// <Entreprise>/, un sous-dossier par entreprise (pas de boite de dialogue
// "Enregistrer sous" a chaque fois : le nom de fichier suit le numero). Le
// dossier Facturation lui-meme vit sous le Bureau sur Windows, et sous
// Documents sur macOS/Linux (voir dossierFacturationBase ci-dessous).
function sanitizeForPath(name) {
  return (
    String(name || "")
      .trim()
      .replace(/[\\/:*?"<>|]+/g, "_")
      .slice(0, 80) || "Sans-nom"
  );
}

// Emplacement de base du dossier Facturation (PDF de factures, releves BIAT,
// sauvegardes) : Bureau sur Windows, Documents ailleurs (macOS/Linux).
function dossierFacturationBase() {
  return process.platform === "win32" ? app.getPath("desktop") : app.getPath("documents");
}

function invoicesDirFor(company) {
  const dir = path.join(dossierFacturationBase(), "Facturation", "Factures", sanitizeForPath(company.company_name));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function invoiceFilePath(company, numero) {
  return path.join(invoicesDirFor(company), `facture-${sanitizeForPath(numero || "brouillon")}.pdf`);
}

// Meme rangement que les factures ci-dessus, dans un sous-dossier separe
// ("Bons de livraison" plutot que "Factures") pour ne jamais les melanger.
function bonsLivraisonDirFor(company) {
  const dir = path.join(
    dossierFacturationBase(),
    "Facturation",
    "Bons de livraison",
    sanitizeForPath(company.company_name)
  );
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function bonLivraisonFilePath(company, numero) {
  return path.join(bonsLivraisonDirFor(company), `bon-livraison-${sanitizeForPath(numero || "brouillon")}.pdf`);
}

// Largeur de la zone imprimable en px CSS (A4 210mm - marges gauche/droite
// 12mm+12mm = 186mm, a 96px/pouce). On donne cette largeur a la fenetre hors
// ecran pour que la mise en page mesurée avant impression corresponde a celle
// de la page finale (memes retours a la ligne dans les designations).
const LARGEUR_ZONE_IMPRIMABLE_PX = Math.round((210 - 12 - 12) * (96 / 25.4));

// Ajoute des lignes vides en bas du tableau jusqu'a occuper (presque) toute la
// hauteur imprimable de la page, quel que soit le nombre de lignes reelles de
// la facture, pour ne pas laisser un grand vide en bas d'une facture courte.
// S'arrete des qu'ajouter une ligne de plus depasserait la hauteur disponible
// (avec une marge de securite), donc ne provoque jamais de 2e page.
async function remplirEspaceRestant(win) {
  try {
    await win.webContents.executeJavaScript(`
      (function () {
        var MM_EN_PX = 96 / 25.4;
        // Facture TEXBANNER (gabarit "classic") : marge basse @page de 7mm
        // seulement et plus de pied de page (demande du 3/12/2026), les
        // encadres banque/signature descendent jusqu'en bas -> on remplit
        // jusqu'a 297 - 14 - 7 = 276mm, moins 1mm de securite (meme marge que
        // le min-height 275mm de .variant-classic dans invoiceTemplate.js).
        var estClassic = document.body.classList.contains("variant-classic");
        var margeBasVoulueMm = estClassic ? 8 : 15; // espace blanc voulu en bas de page, pas plus
        var hauteurImprimablePx = (297 - 14 - margeBasVoulueMm) * MM_EN_PX; // A4 - marge haut (14mm) - marge bas voulue
        var margeSecuritePx = 0;
        var tbody = document.querySelector("table.lignes tbody");
        if (!tbody) return { ajoutees: 0 };
        // Le gabarit "classic" force une hauteur minimale d'une page entiere
        // (ancrage du bloc du bas, voir invoiceTemplate.js) : scrollHeight
        // vaudrait toujours au moins cette hauteur, la boucle ci-dessous
        // retirerait alors toutes les lignes vides sans jamais en rajouter.
        // On neutralise ce minimum le temps de mesurer le contenu reel, puis
        // on le retablit a la fin (l'eventuel reste, plus petit qu'une
        // ligne, se loge au-dessus du bloc du bas).
        if (estClassic) document.body.style.minHeight = "0px";
        function estLigneVide(tr) {
          var desig = tr.querySelector(".designation");
          return !!desig && desig.textContent.replace(/\\u00a0/g, "").trim() === "";
        }
        // Le gabarit ajoute toujours un minimum de lignes vides (voir
        // invoiceTemplate.js), mais avec le bloc client/references, le
        // timbre, etc. ce minimum peut a lui seul deja depasser la page :
        // le bloc du bas (lettres/signature/pied de page), qui ne doit
        // jamais etre coupe, se retrouve alors rejete en bloc sur une 2e
        // page en laissant un grand vide sur la 1ere. On retire d'abord
        // les lignes vides superflues pour faire de la place.
        while (document.body.scrollHeight > hauteurImprimablePx - margeSecuritePx) {
          var lignes = tbody.querySelectorAll("tr");
          var derniereVide = null;
          for (var k = lignes.length - 1; k >= 0; k--) {
            if (estLigneVide(lignes[k])) { derniereVide = lignes[k]; break; }
          }
          if (!derniereVide) break; // plus de ligne vide a retirer : on laisse deborder sur une 2e page
          tbody.removeChild(derniereVide);
        }
        // Construit la ligne vide a partir des colonnes REELLES du tableau
        // (entete <thead><th>...</th></thead>), plutot que de supposer les 5
        // colonnes de la facture (code/designation/qte/p.u./total) : un bon
        // de livraison n'a que 3 colonnes (code/designation/quantite), donc
        // une ligne vide a 5 <td> y cassait l'alignement des colonnes
        // (table-layout:fixed deduit les largeurs de la premiere ligne
        // venue, vide ou pas) et rendait le tableau visiblement asymetrique.
        var thsEntete = document.querySelectorAll("table.lignes thead th");
        var ligneVideHtml =
          "<tr>" +
          Array.prototype.map
            .call(thsEntete, function (th) {
              return '<td class="' + (th.className || "") + '">&nbsp;</td>';
            })
            .join("") +
          "</tr>";
        var ajoutees = 0;
        for (var i = 0; i < 60; i++) {
          tbody.insertAdjacentHTML("beforeend", ligneVideHtml);
          if (document.body.scrollHeight > hauteurImprimablePx - margeSecuritePx) {
            tbody.removeChild(tbody.lastElementChild);
            break;
          }
          ajoutees++;
        }
        if (estClassic) document.body.style.minHeight = "";
        return { ajoutees: ajoutees };
      })();
    `);
  } catch {
    // Au pire, la facture garde son remplissage par defaut (voir invoiceTemplate.js)
  }
}

// Ajoute "Page X/N" en bas a droite de chaque page, uniquement quand la
// facture en compte plus d'une (une facture tenant sur une page garde son
// pied de page tel quel). Chrome ne sait pas numeroter les pages a
// l'impression (pas de support des marges @page CSS), donc ca se fait apres
// coup sur le PDF deja genere, une fois qu'on connait le nombre reel de pages.
async function ajouterNumerosDePage(pdfBuffer) {
  if (!PDFLib) return pdfBuffer; // pdf-lib pas installe : on garde le PDF tel quel
  try {
    const { PDFDocument, StandardFonts, rgb } = PDFLib;
    const pdfDoc = await PDFDocument.load(pdfBuffer);
    const pages = pdfDoc.getPages();
    const total = pages.length;
    if (total <= 1) return pdfBuffer;
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const taillePolice = 8.5;
    const margeDroitePt = 34; // ~12mm, aligne avec la marge imprimable de la facture
    const margeBasPt = 22; // ~7.8mm du bas, dans la marge basse de la facture
    pages.forEach((page, index) => {
      const { width } = page.getSize();
      const texte = `Page ${index + 1}/${total}`;
      const largeurTexte = font.widthOfTextAtSize(texte, taillePolice);
      page.drawText(texte, {
        x: width - largeurTexte - margeDroitePt,
        y: margeBasPt,
        size: taillePolice,
        font,
        color: rgb(0.33, 0.33, 0.33), // meme gris que le reste du pied de page (#555)
      });
    });
    return Buffer.from(await pdfDoc.save());
  } catch (e) {
    console.error("Erreur ajout numeros de page:", e);
    return pdfBuffer; // au pire, la facture garde son PDF non numerote
  }
}

async function writePdfToFile(html, filePath) {
  const pdfWindow = new BrowserWindow({
    show: false,
    width: LARGEUR_ZONE_IMPRIMABLE_PX,
    height: 1200,
    webPreferences: { offscreen: true },
  });
  try {
    await pdfWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    await remplirEspaceRestant(pdfWindow);
    let pdfBuffer = await pdfWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { marginType: "none" },
    });
    pdfBuffer = await ajouterNumerosDePage(pdfBuffer);
    fs.writeFileSync(filePath, pdfBuffer);
  } finally {
    pdfWindow.destroy();
  }
}

ipcMain.handle("invoice:generatePdf", async (_event, invoice) => {
  const company = getActiveCompany();
  const numero = String(invoice.numero || "").trim();

  // Evite d'ecraser silencieusement le fichier d'une autre facture si le
  // numero saisi existe deja pour cette entreprise (on redirige plutot vers
  // la modification de cette facture-la, depuis l'onglet Factures).
  const duplicate = listInvoices(company.id).find((f) => (f.numero || "").trim() === numero);
  if (duplicate) {
    return {
      canceled: true,
      error: `Le numero ${numero || "(vide)"} existe deja pour cette entreprise. Modifiez cette facture depuis l'onglet Factures, ou choisissez un autre numero.`,
    };
  }

  const html = renderInvoiceHtml(company, invoice);
  const filePath = invoiceFilePath(company, invoice.numero);
  await writePdfToFile(html, filePath);

  const totaux = calculerTotaux(
    invoice.lignes || [],
    invoice.avecFodec !== false,
    !!invoice.avecTimbre,
    invoice.timbre,
    !!invoice.prixImposesTtc,
    tauxTvaFacture(invoice)
  );
  const record = addInvoice({
    companyId: company.id,
    numero: invoice.numero,
    date: invoice.date,
    client: invoice.client,
    bonCommande: invoice.bonCommande,
    bonLivraison: invoice.bonLivraison,
    avecFodec: invoice.avecFodec,
    avecTimbre: invoice.avecTimbre,
    timbre: invoice.timbre,
    prixImposesTtc: invoice.prixImposesTtc,
    tauxTva: tauxTvaFacture(invoice),
    lignes: invoice.lignes,
    totaux,
    company,
    filePath,
  });

  // Deduit le stock directement a la facture UNIQUEMENT si elle n'a pas ete
  // creee a partir de bon(s) de livraison deja selectionnes (voir
  // BonsLivraison.jsx "Creer la facture" / NewInvoice.jsx
  // bonsLivraisonSourceIds) - dans ce cas la deduction a deja eu lieu au
  // moment de la generation de ces bons, et la refaire ici compterait la
  // meme sortie de stock deux fois. Une facture "libre" (sans bon de
  // livraison d'origine) est le seul cas ou rien n'a encore ete deduit.
  if (!invoice.bonsLivraisonSourceIds || invoice.bonsLivraisonSourceIds.length === 0) {
    appliquerMouvementsPourLignes(invoice.lignes, {
      source: "invoice",
      sourceId: record.id,
      sourceNumero: record.numero,
    });
  }

  return { canceled: false, filePath, id: record.id };
});

// Modifie une facture existante : regenere son PDF (avec le profil actuel de
// l'entreprise) et remplace l'ancien fichier par le nouveau.
ipcMain.handle("invoice:updateAndSave", async (_event, { id, invoice }) => {
  const existing = getInvoice(id);
  if (!existing) return { canceled: true, error: "Facture introuvable" };

  const company = getActiveCompany();
  const numero = String(invoice.numero || "").trim();

  const duplicate = listInvoices(company.id).find((f) => f.id !== id && (f.numero || "").trim() === numero);
  if (duplicate) {
    return { canceled: true, error: `Le numero ${numero || "(vide)"} est deja utilise par une autre facture.` };
  }

  const html = renderInvoiceHtml(company, invoice);
  const newFilePath = invoiceFilePath(company, invoice.numero);
  await writePdfToFile(html, newFilePath);

  // Le numero (donc le nom de fichier) a pu changer : on retire l'ancien
  // fichier s'il ne correspond plus au nouveau chemin.
  if (existing.filePath && existing.filePath !== newFilePath) {
    try {
      fs.unlinkSync(existing.filePath);
    } catch {
      // ancien fichier deja absent : rien a faire
    }
  }

  const totaux = calculerTotaux(
    invoice.lignes || [],
    invoice.avecFodec !== false,
    !!invoice.avecTimbre,
    invoice.timbre,
    !!invoice.prixImposesTtc,
    tauxTvaFacture(invoice)
  );
  const record = updateInvoice(id, {
    companyId: company.id,
    numero: invoice.numero,
    date: invoice.date,
    client: invoice.client,
    bonCommande: invoice.bonCommande,
    bonLivraison: invoice.bonLivraison,
    avecFodec: invoice.avecFodec,
    avecTimbre: invoice.avecTimbre,
    timbre: invoice.timbre,
    prixImposesTtc: invoice.prixImposesTtc,
    tauxTva: tauxTvaFacture(invoice),
    lignes: invoice.lignes,
    totaux,
    company,
    filePath: newFilePath,
  });

  // Reconcilie le stock avec les nouvelles lignes : annule d'abord tout ce
  // qui avait ete deduit pour CETTE facture (solde net, voir
  // annulerMouvementsPourSource), puis ne reapplique une deduction que si
  // cette annulation a trouve quelque chose a annuler - une facture issue de
  // bons de livraison n'a jamais rien deduit elle-meme (annulerMouvementsPourSource
  // renvoie false sans rien faire) et doit le rester meme apres modification.
  const avaitDeduit = annulerMouvementsPourSource("invoice", id);
  if (avaitDeduit) {
    appliquerMouvementsPourLignes(invoice.lignes, {
      source: "invoice",
      sourceId: id,
      sourceNumero: invoice.numero,
    });
  }

  return { canceled: false, filePath: newFilePath, id: record.id };
});

// Reconstruit le profil entreprise a utiliser pour regenerer le PDF d'une
// facture deja enregistree (impression, ou "Voir le PDF" si le fichier a
// disparu du disque) : part de l'instantane fige sur la facture au moment de
// son emission, mais comble logo/QR/gabarit et les champs d'identite
// manquants avec le profil ACTUEL de l'entreprise plutot que de laisser un
// encart vide (vieille facture migree d'un autre poste, import sans les
// PDF, instantane incomplet, etc.).
function companySnapshotPourRegeneration(record) {
  const companyActuelle = getCompanyById(record.companyId);
  const logoActuel = companyActuelle?.logo_data_url || "";
  const qrActuel = companyActuelle?.qr_data_url || "";
  const CHAMPS_IDENTITE = ["company_name", "address", "postal_code", "rne", "tax_id", "tel_fax", "phone", "email", "rib", "siege"];
  const company = { ...(record.company || {}) };
  for (const champ of CHAMPS_IDENTITE) {
    if (!company[champ] && companyActuelle?.[champ]) company[champ] = companyActuelle[champ];
  }
  company.logo_data_url = record.company?.logo_data_url || logoActuel;
  company.qr_data_url = record.company?.qr_data_url || qrActuel;
  company.invoice_template = record.company?.invoice_template || companyActuelle?.invoice_template || "classic";
  return company;
}

// Ouvre le PDF d'une facture avec la visionneuse par defaut du systeme. Si le
// fichier n'est plus sur ce poste (import d'une sauvegarde/du JSON sans les
// PDF, fichier deplace/supprime a la main, poste different...), on le
// regenere d'abord a la volee a partir des donnees de la facture, exactement
// comme pour l'impression, puis on l'ouvre normalement : plus besoin de
// passer par "Modifier" > "Enregistrer" pour faire reapparaitre un PDF
// manquant, et plus besoin de trimballer le dossier Facturation complet avec
// les PDF a chaque sauvegarde/restauration.
ipcMain.handle("invoice:openPdf", async (_event, id) => {
  const record = getInvoice(id);
  if (!record) return { opened: false, error: "Facture introuvable." };

  let filePath = record.filePath;
  if (!filePath || !fs.existsSync(filePath)) {
    try {
      const company = companySnapshotPourRegeneration(record);
      const html = renderInvoiceHtml(company, record);
      filePath = invoiceFilePath(company, record.numero);
      await writePdfToFile(html, filePath);
      updateInvoice(id, { filePath });
    } catch (err) {
      return { opened: false, error: `Impossible de regenerer le PDF : ${err?.message || err}` };
    }
  }

  const result = await shell.openPath(filePath);
  if (result) return { opened: false, error: result };
  return { opened: true };
});

// Apercu HTML (pour l'affichage dans l'app avant export, si besoin plus tard)
ipcMain.handle("invoice:renderHtml", (_event, invoice) => {
  const company = getActiveCompany();
  return renderInvoiceHtml(company, invoice);
});

// Imprime une facture deja enregistree (depuis l'onglet Factures) : meme
// mise en page que le PDF, logo compris (impression couleur directe,
// l'entreprise n'utilise plus de papier a en-tete preimprime).
// On utilise l'instantane `company` garde sur la facture au moment de son
// emission (pas le profil actuel), comme pour le reste de l'affichage.
//
// Si au moins une imprimante est detectee sur la machine, on ouvre la boite
// d'impression native du systeme (l'utilisateur choisit l'imprimante/le bac
// papier et confirme). Sinon, on retombe sur une boite "Enregistrer sous"
// pour exporter le PDF a l'emplacement de son choix.
function printWindowAndWait(win, options) {
  return new Promise((resolve) => {
    win.webContents.print(options, (success, failureReason) => {
      resolve({ success, failureReason });
    });
  });
}

ipcMain.handle("invoice:print", async (_event, id) => {
  const record = getInvoice(id);
  if (!record) return { ok: false, error: "Facture introuvable." };

  // L'instantane `company` de la facture ne garde plus le logo ni le QR code
  // (voir invoices.js) : on retombe ici sur la version actuelle de
  // l'entreprise de la facture pour les deux, qui doivent tous les deux
  // rester bien visibles a l'impression.
  // Le gabarit (`invoice_template`) suit la meme logique que le logo/QR : une
  // ancienne facture (snapshot enregistre avant l'ajout de ce champ) retombe
  // sur le gabarit actuel de l'entreprise plutot que de rester figee sur
  // "classic" par defaut — c'est un choix de presentation, pas une donnee
  // metier a geler comme le nom/l'adresse/le RIB.
  //
  // Meme logique de secours pour le reste des champs d'identite de
  // l'entreprise (nom, adresse, RNE, matricule fiscal, tel/fax, mobile,
  // email, RIB, siege) :
  // une facture normalement enregistree via l'app garde son propre
  // instantane figé (voulu, pour rester fidele a ce qui etait vrai au
  // moment de l'emission). Mais une facture dont l'instantane est absent ou
  // incomplet (import de donnees sans ce champ, ou migration vers un autre
  // poste) retombe sur le profil actuel plutot que d'afficher un encart
  // entreprise vide a l'impression. (voir companySnapshotPourRegeneration
  // ci-dessus, partagee avec invoice:openPdf)
  const company = companySnapshotPourRegeneration(record);
  const html = renderInvoiceHtml(company, record);

  const printWindow = new BrowserWindow({
    show: false,
    width: LARGEUR_ZONE_IMPRIMABLE_PX,
    height: 1200,
  });

  try {
    await printWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    await remplirEspaceRestant(printWindow);

    const printers = await printWindow.webContents.getPrintersAsync();
    if (printers.length > 0) {
      const { success, failureReason } = await printWindowAndWait(printWindow, {
        silent: false,
        printBackground: true,
        pageSize: "A4",
        margins: { marginType: "none" },
      });
      if (!success) {
        // L'utilisateur a pu simplement annuler la boite d'impression : ce
        // n'est pas une erreur a afficher en rouge.
        if (failureReason === "cancelled" || failureReason === "canceled") {
          return { ok: false, canceled: true };
        }
        return { ok: false, error: failureReason || "Echec de l'impression." };
      }
      return { ok: true, printed: true };
    }

    // Aucune imprimante detectee : on propose d'enregistrer un PDF a la place.
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Aucune imprimante detectee — enregistrer en PDF",
      defaultPath: `facture-${sanitizeForPath(record.numero || "brouillon")}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };

    let pdfBuffer = await printWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { marginType: "none" },
    });
    pdfBuffer = await ajouterNumerosDePage(pdfBuffer);
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { ok: true, saved: true, filePath: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    printWindow.destroy();
  }
});

// --------------------------------------------------------------------------
// IPC : generation de bon de livraison PDF (voir electron/bonsLivraison.js et
// electron/lib/bonLivraisonTemplate.js) - meme mecanique que les factures
// ci-dessus (writePdfToFile/ajouterNumerosDePage/remplirEspaceRestant sont
// deja generiques, reutilises tels quels), simplement sans prix ni total.
// --------------------------------------------------------------------------

ipcMain.handle("bonLivraison:generatePdf", async (_event, bonLivraison) => {
  const company = getActiveCompany();
  const numero = String(bonLivraison.numero || "").trim();

  const duplicate = listBonsLivraison(company.id).find((b) => (b.numero || "").trim() === numero);
  if (duplicate) {
    return {
      canceled: true,
      error: `Le numero ${numero || "(vide)"} existe deja pour cette entreprise. Modifiez ce bon de livraison depuis l'onglet Bons de livraison, ou choisissez un autre numero.`,
    };
  }

  const html = renderBonLivraisonHtml(company, bonLivraison);
  const filePath = bonLivraisonFilePath(company, bonLivraison.numero);
  await writePdfToFile(html, filePath);

  const record = addBonLivraison({
    companyId: company.id,
    numero: bonLivraison.numero,
    date: bonLivraison.date,
    client: bonLivraison.client,
    bonCommande: bonLivraison.bonCommande,
    lignes: bonLivraison.lignes,
    company,
    filePath,
  });

  // Un bon de livraison represente la sortie physique reelle de
  // marchandise : il deduit TOUJOURS le stock des codes suivis, sans
  // condition (contrairement a la facture, qui ne deduit que si elle n'a pas
  // deja ete deduite via un bon de livraison).
  appliquerMouvementsPourLignes(bonLivraison.lignes, {
    source: "bonLivraison",
    sourceId: record.id,
    sourceNumero: record.numero,
  });

  return { canceled: false, filePath, id: record.id };
});

ipcMain.handle("bonLivraison:updateAndSave", async (_event, { id, bonLivraison }) => {
  const existing = getBonLivraison(id);
  if (!existing) return { canceled: true, error: "Bon de livraison introuvable" };

  const company = getActiveCompany();
  const numero = String(bonLivraison.numero || "").trim();

  const duplicate = listBonsLivraison(company.id).find((b) => b.id !== id && (b.numero || "").trim() === numero);
  if (duplicate) {
    return { canceled: true, error: `Le numero ${numero || "(vide)"} est deja utilise par un autre bon de livraison.` };
  }

  const html = renderBonLivraisonHtml(company, bonLivraison);
  const newFilePath = bonLivraisonFilePath(company, bonLivraison.numero);
  await writePdfToFile(html, newFilePath);

  if (existing.filePath && existing.filePath !== newFilePath) {
    try {
      fs.unlinkSync(existing.filePath);
    } catch {
      // ancien fichier deja absent : rien a faire
    }
  }

  const record = updateBonLivraison(id, {
    companyId: company.id,
    numero: bonLivraison.numero,
    date: bonLivraison.date,
    client: bonLivraison.client,
    bonCommande: bonLivraison.bonCommande,
    lignes: bonLivraison.lignes,
    company,
    filePath: newFilePath,
  });

  // Reconcilie le stock avec les nouvelles lignes : annule le solde net deja
  // deduit pour ce bon (toujours present, un bon de livraison deduit sans
  // condition a sa creation), puis rededuit avec les lignes a jour.
  annulerMouvementsPourSource("bonLivraison", id);
  appliquerMouvementsPourLignes(bonLivraison.lignes, {
    source: "bonLivraison",
    sourceId: id,
    sourceNumero: bonLivraison.numero,
  });

  return { canceled: false, filePath: newFilePath, id: record.id };
});

ipcMain.handle("bonLivraison:openPdf", async (_event, id) => {
  const record = getBonLivraison(id);
  if (!record) return { opened: false, error: "Bon de livraison introuvable." };

  let filePath = record.filePath;
  if (!filePath || !fs.existsSync(filePath)) {
    try {
      const company = companySnapshotPourRegeneration(record);
      const html = renderBonLivraisonHtml(company, record);
      filePath = bonLivraisonFilePath(company, record.numero);
      await writePdfToFile(html, filePath);
      updateBonLivraison(id, { filePath });
    } catch (err) {
      return { opened: false, error: `Impossible de regenerer le PDF : ${err?.message || err}` };
    }
  }

  const result = await shell.openPath(filePath);
  if (result) return { opened: false, error: result };
  return { opened: true };
});

ipcMain.handle("bonLivraison:renderHtml", (_event, bonLivraison) => {
  const company = getActiveCompany();
  return renderBonLivraisonHtml(company, bonLivraison);
});

ipcMain.handle("bonLivraison:print", async (_event, id) => {
  const record = getBonLivraison(id);
  if (!record) return { ok: false, error: "Bon de livraison introuvable." };

  const company = companySnapshotPourRegeneration(record);
  const html = renderBonLivraisonHtml(company, record);

  const printWindow = new BrowserWindow({
    show: false,
    width: LARGEUR_ZONE_IMPRIMABLE_PX,
    height: 1200,
  });

  try {
    await printWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    await remplirEspaceRestant(printWindow);

    const printers = await printWindow.webContents.getPrintersAsync();
    if (printers.length > 0) {
      const { success, failureReason } = await printWindowAndWait(printWindow, {
        silent: false,
        printBackground: true,
        pageSize: "A4",
        margins: { marginType: "none" },
      });
      if (!success) {
        if (failureReason === "cancelled" || failureReason === "canceled") {
          return { ok: false, canceled: true };
        }
        return { ok: false, error: failureReason || "Echec de l'impression." };
      }
      return { ok: true, printed: true };
    }

    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Aucune imprimante detectee — enregistrer en PDF",
      defaultPath: `bon-livraison-${sanitizeForPath(record.numero || "brouillon")}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };

    let pdfBuffer = await printWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { marginType: "none" },
    });
    pdfBuffer = await ajouterNumerosDePage(pdfBuffer);
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { ok: true, saved: true, filePath: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    printWindow.destroy();
  }
});

// --------------------------------------------------------------------------
// IPC : devis (onglet Devis, ajoute le 14/12/2026, voir electron/devis.js) -
// meme fonctionnement que les factures ci-dessus (PDF au gabarit de la
// facture de l'entreprise, titre "DEVIS"), sans aucun lien avec les
// factures, les bons de commande/livraison ni le stock. Numero facultatif.
// --------------------------------------------------------------------------

function devisDirFor(company) {
  const dir = path.join(dossierFacturationBase(), "Facturation", "Devis", sanitizeForPath(company.company_name));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Sans numero, le nom du fichier prend la date et un bout de l'identifiant
// du devis (deux devis sans numero ne s'ecrasent jamais).
function devisFilePath(company, devis, id) {
  const numero = String(devis.numero || "").trim();
  const nom = numero
    ? `devis-${sanitizeForPath(numero)}.pdf`
    : `devis-${sanitizeForPath(devis.date || "sans-date")}-${String(id).slice(0, 8)}.pdf`;
  return path.join(devisDirFor(company), nom);
}

function champsDevis(devis, company) {
  const totaux = calculerTotaux(
    devis.lignes || [],
    devis.avecFodec !== false,
    !!devis.avecTimbre,
    devis.timbre,
    !!devis.prixImposesTtc,
    tauxTvaFacture(devis)
  );
  return {
    companyId: company.id,
    numero: String(devis.numero || "").trim(),
    date: devis.date,
    client: devis.client,
    avecFodec: devis.avecFodec,
    avecTimbre: devis.avecTimbre,
    timbre: devis.timbre,
    prixImposesTtc: devis.prixImposesTtc,
    tauxTva: tauxTvaFacture(devis),
    lignes: devis.lignes,
    totaux,
    company,
  };
}

function numeroDevisDejaPris(companyId, numero, saufId) {
  if (!numero) return false; // plusieurs devis sans numero : autorise
  return devisStore.listDevis(companyId).some((d) => d.id !== saufId && String(d.numero || "").trim() === numero);
}

ipcMain.handle("devis:list", () => devisStore.listDevis(getActiveCompany().id));

ipcMain.handle("devis:get", (_event, id) => devisStore.getDevis(id));

ipcMain.handle("devis:nextNumero", async () => {
  await synchroniserDevisAvantNumerotation();
  return devisStore.nextNumero(getActiveCompany().id);
});

ipcMain.handle("devis:nextNumeroLocal", () => devisStore.nextNumero(getActiveCompany().id));

ipcMain.handle("devis:delete", (_event, id) => {
  const record = devisStore.getDevis(id);
  if (record?.filePath) {
    try {
      fs.unlinkSync(record.filePath);
    } catch {
      // fichier deja absent : on retire quand meme l'entree
    }
  }
  devisStore.deleteDevis(id);
  return true;
});

ipcMain.handle("devis:generatePdf", async (_event, devis) => {
  const company = getActiveCompany();
  const numero = String(devis.numero || "").trim();
  if (numeroDevisDejaPris(company.id, numero, null)) {
    return {
      canceled: true,
      error: `Le numero ${numero} existe deja pour un devis de cette entreprise. Modifiez ce devis depuis l'onglet Devis, ou choisissez un autre numero.`,
    };
  }
  const record = devisStore.addDevis(champsDevis(devis, company));
  const html = renderInvoiceHtml(company, devis, { document: "devis" });
  const filePath = devisFilePath(company, devis, record.id);
  try {
    await writePdfToFile(html, filePath);
  } catch (err) {
    devisStore.deleteDevis(record.id);
    throw err;
  }
  devisStore.updateDevis(record.id, { filePath });
  return { canceled: false, filePath, id: record.id };
});

ipcMain.handle("devis:updateAndSave", async (_event, { id, devis }) => {
  const existing = devisStore.getDevis(id);
  if (!existing) return { canceled: true, error: "Devis introuvable" };
  const company = getActiveCompany();
  const numero = String(devis.numero || "").trim();
  if (numeroDevisDejaPris(company.id, numero, id)) {
    return { canceled: true, error: `Le numero ${numero} est deja utilise par un autre devis.` };
  }
  const html = renderInvoiceHtml(company, devis, { document: "devis" });
  const newFilePath = devisFilePath(company, devis, id);
  await writePdfToFile(html, newFilePath);
  if (existing.filePath && existing.filePath !== newFilePath) {
    try {
      fs.unlinkSync(existing.filePath);
    } catch {
      // ancien fichier deja absent : rien a faire
    }
  }
  const record = devisStore.updateDevis(id, { ...champsDevis(devis, company), filePath: newFilePath });
  return { canceled: false, filePath: newFilePath, id: record.id };
});

ipcMain.handle("devis:openPdf", async (_event, id) => {
  const record = devisStore.getDevis(id);
  if (!record) return { opened: false, error: "Devis introuvable." };
  let filePath = record.filePath;
  if (!filePath || !fs.existsSync(filePath)) {
    try {
      const company = companySnapshotPourRegeneration(record);
      const html = renderInvoiceHtml(company, record, { document: "devis" });
      filePath = devisFilePath(company, record, record.id);
      await writePdfToFile(html, filePath);
      devisStore.updateDevis(id, { filePath });
    } catch (err) {
      return { opened: false, error: `Impossible de regenerer le PDF : ${err?.message || err}` };
    }
  }
  const result = await shell.openPath(filePath);
  if (result) return { opened: false, error: result };
  return { opened: true };
});

// Impression : meme deroulement que invoice:print (boite d'impression si une
// imprimante est detectee, sinon "Enregistrer sous" en PDF).
ipcMain.handle("devis:print", async (_event, id) => {
  const record = devisStore.getDevis(id);
  if (!record) return { ok: false, error: "Devis introuvable." };
  const company = companySnapshotPourRegeneration(record);
  const html = renderInvoiceHtml(company, record, { document: "devis" });
  const printWindow = new BrowserWindow({ show: false, width: LARGEUR_ZONE_IMPRIMABLE_PX, height: 1200 });
  try {
    await printWindow.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
    await remplirEspaceRestant(printWindow);
    const printers = await printWindow.webContents.getPrintersAsync();
    if (printers.length > 0) {
      const { success, failureReason } = await printWindowAndWait(printWindow, {
        silent: false,
        printBackground: true,
        pageSize: "A4",
        margins: { marginType: "none" },
      });
      if (!success) {
        if (failureReason === "cancelled" || failureReason === "canceled") return { ok: false, canceled: true };
        return { ok: false, error: failureReason || "Echec de l'impression." };
      }
      return { ok: true, printed: true };
    }
    const result = await dialog.showSaveDialog(mainWindow, {
      title: "Aucune imprimante detectee — enregistrer en PDF",
      defaultPath: path.basename(devisFilePath(company, record, record.id)),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    let pdfBuffer = await printWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      margins: { marginType: "none" },
    });
    pdfBuffer = await ajouterNumerosDePage(pdfBuffer);
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { ok: true, saved: true, filePath: result.filePath };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  } finally {
    printWindow.destroy();
  }
});

// --------------------------------------------------------------------------
// IPC : suivi des reglements (rapprochement bancaire BIAT)
// --------------------------------------------------------------------------

// Chaque entreprise a son propre dossier de relevés, cree a la demande, sur
// le meme modele que Documents/Facturation/Factures/<Entreprise>/.
ipcMain.handle("payments:scan", async () => {
  const company = getActiveCompany();
  const invoices = listInvoices(company.id);
  try {
    return { ok: true, ...(await scanPayments(company, invoices)) };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

// Verifications, associations et imports BIATNET sont envoyes tout de suite
// sur Drive (voir synchroniserPaiements) : l'autre poste et le telephone les
// recoivent sans attendre le prochain cycle de 5 minutes. Pour une
// verification ou une association, l'envoi se fait en arriere-plan (l'ecran
// n'attend pas le reseau) : la decision est deja enregistree localement.
function envoyerPaiementsEnArrierePlan() {
  synchroniserPaiements().catch((err) => console.error("Sync Drive (paiements) :", err));
}

ipcMain.handle("payments:verify", (_event, { invoiceId, operationKey, confirmer }) => {
  const company = getActiveCompany();
  verifyPayment(company.id, invoiceId, operationKey, confirmer);
  envoyerPaiementsEnArrierePlan();
  return true;
});

// Association manuelle facture <-> transaction (voir payments.js) : permet
// de lier a la main une facture et une transaction que le rapprochement
// algorithmique n'a pas proposees (ou s'est trompe), depuis l'onglet
// Factures ou l'onglet Transactions. `lier=false` retire l'association.
ipcMain.handle("payments:manualMatch", (_event, { invoiceId, operationKey, lier }) => {
  const company = getActiveCompany();
  manualMatch(company.id, invoiceId, operationKey, lier);
  envoyerPaiementsEnArrierePlan();
  return true;
});

ipcMain.handle("payments:getFolderPath", () => releveDirFor(getActiveCompany()));

// Import d'un fichier d'activite BIATNET (CSV) : une fois qu'une entreprise
// a importe au moins un fichier, scanPayments() n'utilise plus que cette
// source pour elle (voir payments.js) — plus besoin de deposer de releves
// dans son dossier.
ipcMain.handle("payments:importActivity", async () => {
  const company = getActiveCompany();
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Importer un relevé d'activité BIATNET (CSV)",
    filters: [{ name: "Fichier CSV", extensions: ["csv"] }],
    properties: ["openFile"],
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };
  try {
    const resume = importActivityFile(company.id, result.filePaths[0]);
    await synchroniserPaiements();
    return { ok: true, ...resume };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

ipcMain.handle("payments:openFolder", async () => {
  const dir = releveDirFor(getActiveCompany());
  const result = await shell.openPath(dir);
  if (result) return { opened: false, error: result };
  return { opened: true };
});

// --------------------------------------------------------------------------
// IPC : sauvegarde et restauration complete (toutes entreprises)
// --------------------------------------------------------------------------

ipcMain.handle("backup:getLastInfo", () => getLastBackupInfo());

ipcMain.handle("backup:export", async () => {
  const result = await dialog.showSaveDialog(mainWindow, {
    title: "Exporter une sauvegarde",
    defaultPath: `facturation-sauvegarde-${new Date().toISOString().slice(0, 10)}.zip`,
    filters: [{ name: "Archive ZIP", extensions: ["zip"] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    const resume = exportBackup(result.filePath);
    return { ok: true, ...resume };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});

// Restaurer ecrase toutes les donnees actuelles (toutes entreprises) par
// celles de l'archive : confirmation native bloquante avant de proceder, une
// copie de securite des fichiers actuels est prise avant ecrasement, puis
// l'application redemarre completement pour relire tout son etat depuis les
// fichiers restaures (listes en memoire, overrides de paiement, etc.).
ipcMain.handle("backup:import", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Restaurer une sauvegarde",
    filters: [{ name: "Archive ZIP", extensions: ["zip"] }],
    properties: ["openFile"],
  });
  if (result.canceled || !result.filePaths.length) return { ok: false, canceled: true };

  const confirm = await dialog.showMessageBox(mainWindow, {
    type: "warning",
    buttons: ["Annuler", "Restaurer et redemarrer"],
    defaultId: 0,
    cancelId: 0,
    title: "Restaurer une sauvegarde",
    message:
      "Cette operation va remplacer toutes les donnees actuelles (entreprises, factures, catalogue, suivi des paiements) par celles de la sauvegarde.",
    detail:
      "Les donnees actuelles seront d'abord copiees de cote par securite (dossier \"avant-restauration-...\" dans les données de l'app), au cas ou ce ne serait pas le bon fichier. L'application redemarrera ensuite automatiquement.",
  });
  if (confirm.response !== 1) return { ok: false, canceled: true };

  try {
    const resume = importBackup(result.filePaths[0]);
    app.relaunch();
    app.exit(0);
    return { ok: true, ...resume };
  } catch (err) {
    return { ok: false, error: err.message || String(err) };
  }
});
