// Ouvrir, partager, imprimer un fichier de l'application avec les autres
// applications du telephone (lecteur PDF, WhatsApp, Gmail, Drive, impression
// Android...) : remplace shell.openPath / shell.showItemInFolder et la boite
// d'impression d'Electron.

import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";
import { FileViewer } from "@capacitor/file-viewer";
import { Printer } from "@capgo/capacitor-printer";
import * as stockage from "./stockage.js";

const TYPES = {
  pdf: "application/pdf",
  xml: "application/xml",
  zip: "application/zip",
  csv: "text/csv",
  json: "application/json",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  apk: "application/vnd.android.package-archive",
};

export function typeMime(chemin) {
  return TYPES[String(chemin).split(".").pop().toLowerCase()] || "application/octet-stream";
}

function nomFichier(chemin) {
  return String(chemin).split("/").pop();
}

// Telechargement classique, uniquement pour le navigateur de test.
function telechargerDansNavigateur(chemin) {
  const octets = stockage.enOctets(stockage.lire(chemin));
  const url = URL.createObjectURL(new Blob([octets], { type: typeMime(chemin) }));
  const a = document.createElement("a");
  a.href = url;
  a.download = nomFichier(chemin);
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Ouvre le fichier avec l'application par defaut (lecteur PDF...). Renvoie ""
// si tout va bien, sinon un message d'erreur (meme contrat que shell.openPath).
export async function ouvrirFichier(chemin) {
  try {
    if (!Capacitor.isNativePlatform()) {
      telechargerDansNavigateur(chemin);
      return "";
    }
    await ouvrirCheminNatif(await stockage.uriNative(chemin));
    return "";
  } catch (err) {
    const message = String(err?.message || err);
    if (/activity not found|no app|no application|OS-PLUG-FLVW-0004/i.test(message)) {
      return "Aucune application installee ne sait ouvrir ce type de fichier (installez un lecteur PDF).";
    }
    return message;
  }
}

// Ouvre un fichier (chemin file://... ou absolu) avec l'application par
// defaut d'Android pour son type (lecteur PDF, installeur d'APK...).
export async function ouvrirCheminNatif(uri) {
  const chemin = decodeURI(String(uri).replace(/^file:\/\//, ""));
  await FileViewer.openDocumentFromLocalPath({ path: chemin });
}

// Ouvre la feuille de partage Android (Enregistrer dans Drive, envoyer par
// WhatsApp/Gmail, Fichiers...).
export async function partagerFichier(chemin, titre) {
  if (!Capacitor.isNativePlatform()) {
    telechargerDansNavigateur(chemin);
    return;
  }
  const uri = await stockage.uriNative(chemin);
  try {
    await Share.share({ title: titre || nomFichier(chemin), files: [uri], dialogTitle: titre || "Partager" });
  } catch (err) {
    // Fermer la feuille de partage sans choisir d'application n'est pas une erreur.
    if (!/cancel/i.test(String(err?.message || err))) throw err;
  }
}

// Boite d'impression Android (imprimantes du reseau, "Enregistrer en PDF").
export async function imprimerPdf(chemin, nom) {
  if (!Capacitor.isNativePlatform()) {
    telechargerDansNavigateur(chemin);
    return;
  }
  const uri = await stockage.uriNative(chemin);
  await Printer.printPdf({ path: uri, name: nom || nomFichier(chemin) });
}
