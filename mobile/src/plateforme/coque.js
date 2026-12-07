// "Coque" du telephone autour de l'application React (qui reste identique a
// celle du PC) :
//   - bouton menu (trois traits) qui ouvre la barre laterale en tiroir ;
//   - bouton "..." : synchronisation Drive (cle du compte de service), et les
//     entrees du menu de la version PC (Mise a jour, A propos) ;
//   - bouton retour d'Android (ferme la fenetre ouverte, puis le tiroir, puis
//     met l'application en arriere-plan).
// Rien de tout cela n'est visible sur grand ecran (tablette en paysage) : la
// barre laterale y reste affichee comme sur PC (voir mobile.css).

import { Capacitor } from "@capacitor/core";
import { App as AppNative } from "@capacitor/app";
import * as stockage from "./stockage.js";
import { boiteMessage, choisirFichiers, annonce } from "./interface.js";
import { __menuApplication } from "../../shims/electron.js";

const CHEMIN_CLE_DRIVE = "/userData/drive-sync-key.json";

function el(tag, attrs = {}, ...enfants) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const e of enfants) if (e != null) n.append(e);
  return n;
}

const ICONE_MENU =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>';
const ICONE_PLUS =
  '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';

function tiroirOuvert() {
  return document.body.classList.contains("mobile-tiroir-ouvert");
}

function ouvrirTiroir(ouvrir) {
  document.body.classList.toggle("mobile-tiroir-ouvert", ouvrir);
}

// ---------------------------------------------------------------------------
// Cle de synchronisation Drive
// ---------------------------------------------------------------------------

async function gererCleDrive() {
  const presente = stockage.existe(CHEMIN_CLE_DRIVE);
  const { response } = await boiteMessage({
    title: "Synchronisation Drive",
    message: presente
      ? "Ce telephone est synchronise avec les PC (meme dossier Google Drive)."
      : "Ce telephone n'est pas encore synchronise avec les PC.",
    detail: presente
      ? "Les factures, clients, achats... sont echanges avec Drive au demarrage puis toutes les 5 minutes, comme sur les PC."
      : "Choisissez le fichier drive-sync-key.json (le meme que sur les PC, envoye sur ce telephone) : toutes les donnees des PC arriveront ici automatiquement. Activez ensuite le mot de passe de l'application (Parametres) : ce fichier donne acces au dossier Drive de l'entreprise.",
    buttons: presente ? ["Fermer", "Retirer la cle de ce telephone"] : ["Annuler", "Choisir le fichier de cle"],
    defaultId: 1,
    cancelId: 0,
  });
  if (response !== 1) return;

  if (presente) {
    const conf = await boiteMessage({
      title: "Retirer la cle",
      message: "Ce telephone ne se synchronisera plus avec les PC. Les donnees deja presentes restent sur le telephone.",
      buttons: ["Annuler", "Retirer"],
      defaultId: 1,
      cancelId: 0,
    });
    if (conf.response !== 1) return;
    stockage.supprimer(CHEMIN_CLE_DRIVE);
    await stockage.vider();
    window.location.reload();
    return;
  }

  const [fichier] = await choisirFichiers();
  if (!fichier) return;
  let cle;
  try {
    cle = JSON.parse(await fichier.text());
  } catch {
    cle = null;
  }
  if (!cle || !cle.client_email || !cle.private_key) {
    await boiteMessage({
      title: "Fichier non reconnu",
      message: "Ce fichier n'est pas une cle de compte de service Google (drive-sync-key.json).",
    });
    return;
  }
  stockage.ecrire(CHEMIN_CLE_DRIVE, JSON.stringify(cle, null, 2));
  await stockage.vider();
  annonce("Cle enregistree : synchronisation en cours...");
  setTimeout(() => window.location.reload(), 800);
}

// ---------------------------------------------------------------------------
// Menu "..."
// ---------------------------------------------------------------------------

// Entrees cliquables du menu de la version PC (electron/main.js, buildMenu) :
// "Mise a jour" et "A propos" ; les entrees d'edition/affichage (copier,
// zoom...) n'ont pas de sens sur telephone.
function entreesMenuPc() {
  const entrees = [];
  const parcourir = (items) => {
    for (const item of items || []) {
      if (typeof item.click === "function" && item.label) entrees.push({ label: item.label, click: item.click });
      if (Array.isArray(item.submenu)) parcourir(item.submenu);
    }
  };
  parcourir(__menuApplication());
  return entrees;
}

function fermerMenuPlus() {
  document.querySelector(".mobile-menu-plus")?.remove();
}

function ouvrirMenuPlus() {
  if (document.querySelector(".mobile-menu-plus")) {
    fermerMenuPlus();
    return;
  }
  const items = [
    { label: "Synchronisation Drive", click: gererCleDrive },
    ...entreesMenuPc(),
    { label: "Recharger l'application", click: async () => (await stockage.vider(), window.location.reload()) },
  ];
  const liste = el("ul", { class: "company-picker-menu mobile-menu-plus", role: "menu" });
  for (const item of items) {
    liste.append(
      el(
        "li",
        {},
        el(
          "button",
          {
            type: "button",
            role: "menuitem",
            class: "company-picker-item",
            onclick: () => {
              fermerMenuPlus();
              item.click();
            },
          },
          el("span", {}, item.label)
        )
      )
    );
  }
  document.body.append(liste);
  setTimeout(() => document.addEventListener("click", fermerMenuPlus, { once: true }), 0);
}

// ---------------------------------------------------------------------------
// Installation
// ---------------------------------------------------------------------------

export function installerCoque() {
  document.body.classList.add("mobile");

  const boutonMenu = el("button", {
    type: "button",
    class: "mobile-bouton-menu",
    "aria-label": "Menu",
    html: ICONE_MENU,
    onclick: () => ouvrirTiroir(!tiroirOuvert()),
  });
  const boutonPlus = el("button", {
    type: "button",
    class: "mobile-bouton-plus",
    "aria-label": "Plus d'options",
    html: ICONE_PLUS,
    onclick: (e) => {
      e.stopPropagation();
      ouvrirMenuPlus();
    },
  });
  const voile = el("div", { class: "mobile-voile-tiroir", onclick: () => ouvrirTiroir(false) });
  document.body.append(voile, boutonMenu, boutonPlus);

  // Choisir un onglet dans le tiroir le referme.
  document.addEventListener("click", (e) => {
    if (tiroirOuvert() && e.target.closest(".sidebar .nav-item")) setTimeout(() => ouvrirTiroir(false), 0);
  });

  if (Capacitor.isNativePlatform()) {
    AppNative.addListener("backButton", () => {
      const evt = new Event("facturation:retour", { cancelable: true });
      document.dispatchEvent(evt);
      if (evt.defaultPrevented) return; // une boite de message s'est fermee
      if (document.querySelector(".mobile-menu-plus")) return fermerMenuPlus();
      if (tiroirOuvert()) return ouvrirTiroir(false);
      const fenetres = document.querySelectorAll(".modal-overlay");
      if (fenetres.length) {
        fenetres[fenetres.length - 1].dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return;
      }
      const ouvert = document.querySelector(".company-picker-menu");
      if (ouvert) {
        document.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
        return;
      }
      AppNative.minimizeApp();
    });
    // Ecrit sur le disque ce qui serait encore en attente avant que
    // l'application passe en arriere-plan.
    AppNative.addListener("pause", () => stockage.vider());
  }
}
