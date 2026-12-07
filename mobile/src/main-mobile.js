// Point d'entree de l'application sur telephone (Android).
//
// Ordre de demarrage :
//   1. polices embarquees (memes largeurs de texte que sur PC) ;
//   2. chargement des donnees depuis le stockage du telephone ;
//   3. electron/main.js (toute la logique de l'application, inchangee) ;
//   4. electron/preload.js (cree window.api, inchange) ;
//   5. l'interface React de src/ (inchangee), avec la coque du telephone
//      (menu en tiroir, bouton retour...).

import "../../src/styles.css";
import "./mobile.css";
import { StatusBar, Style } from "@capacitor/status-bar";
import { Capacitor } from "@capacitor/core";
import * as stockage from "./plateforme/stockage.js";
import { adaptateurDisque } from "./plateforme/adaptateurDisque.js";
import { installerDansPage } from "./plateforme/polices.js";
import { installerCoque } from "./plateforme/coque.js";
import { app } from "../shims/electron.js";

function afficherErreurDemarrage(err) {
  console.error(err);
  const div = document.createElement("div");
  div.className = "mobile-erreur-demarrage";
  div.innerHTML = "<h2>L'application n'a pas pu demarrer</h2><pre></pre><button type='button'>Reessayer</button>";
  div.querySelector("pre").textContent = String(err && (err.stack || err.message) ? err.stack || err.message : err);
  div.querySelector("button").onclick = () => window.location.reload();
  document.body.append(div);
}

async function demarrer() {
  installerDansPage();
  if (Capacitor.isNativePlatform()) {
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    StatusBar.setBackgroundColor({ color: "#0f1f4b" }).catch(() => {});
  }
  await stockage.initialiser(adaptateurDisque);
  await import("../../electron/main.js");
  await app.__demarrer();
  // laisse s'executer le "app.whenReady().then(...)" de main.js (lecture des
  // fichiers de donnees, demarrage de la synchronisation)
  await new Promise((r) => setTimeout(r, 0));
  await import("../../electron/preload.js");
  installerCoque();
  await import("../../src/main.jsx");
}

demarrer().catch(afficherErreurDemarrage);
