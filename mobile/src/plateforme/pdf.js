// Fenetres "hors ecran" de generation de PDF (BrowserWindow d'Electron) sur le
// telephone.
//
// electron/main.js genere chaque PDF ainsi : charger le HTML du gabarit dans
// une fenetre invisible large de la zone imprimable, y executer le script qui
// ajoute les lignes vides jusqu'en bas de page (remplirEspaceRestant), puis
// imprimer cette fenetre en PDF A4. On reproduit exactement ces etapes :
//   - la fenetre invisible est une <iframe> cachee de la meme largeur ;
//   - le script s'y execute tel quel ;
//   - l'impression en PDF est faite par le moteur d'impression d'Android (le
//     meme moteur Chromium que sur PC) a partir du HTML final de l'iframe.

import { Capacitor } from "@capacitor/core";
import { PdfGenerator } from "@capgo/capacitor-pdf-generator";
import { injecterDansHtml } from "./polices.js";
import { base64VersOctets } from "./stockage.js";

function decoderUrlHtml(url) {
  const s = String(url);
  const virgule = s.indexOf(",");
  if (!s.startsWith("data:") || virgule < 0) throw new Error(`URL non prise en charge : ${s.slice(0, 40)}`);
  const entete = s.slice(5, virgule);
  const corps = s.slice(virgule + 1);
  if (/;base64/i.test(entete)) return new TextDecoder().decode(base64VersOctets(corps));
  return decodeURIComponent(corps);
}

export class FenetreDocument {
  constructor({ width = 800, height = 1200 } = {}) {
    this.iframe = document.createElement("iframe");
    this.iframe.setAttribute("aria-hidden", "true");
    this.iframe.tabIndex = -1;
    Object.assign(this.iframe.style, {
      position: "fixed",
      left: "-20000px",
      top: "0",
      width: `${width}px`,
      height: `${height}px`,
      border: "0",
      visibility: "hidden",
      pointerEvents: "none",
    });
    document.body.append(this.iframe);
  }

  async charger(url) {
    const html = injecterDansHtml(decoderUrlHtml(url));
    await new Promise((resolve, reject) => {
      this.iframe.addEventListener("load", resolve, { once: true });
      this.iframe.addEventListener("error", reject, { once: true });
      this.iframe.srcdoc = html;
    });
    const doc = this.iframe.contentDocument;
    // Les polices embarquees se chargent de maniere asynchrone : la mise en
    // page (et donc la mesure des lignes) n'est juste qu'une fois pretes.
    if (doc.fonts) {
      await doc.fonts.ready;
      await Promise.all([...doc.fonts].map((f) => f.load().catch(() => null)));
      await doc.fonts.ready;
    }
    await Promise.all(
      [...doc.images].map((img) =>
        img.complete
          ? null
          : new Promise((r) => {
              img.addEventListener("load", r, { once: true });
              img.addEventListener("error", r, { once: true });
            })
      )
    );
  }

  executer(code) {
    return Promise.resolve(this.iframe.contentWindow.eval(code));
  }

  htmlFinal() {
    const doc = this.iframe.contentDocument;
    return "<!DOCTYPE html>\n" + doc.documentElement.outerHTML;
  }

  async imprimerEnPdf() {
    return genererPdf(this.htmlFinal());
  }

  detruire() {
    this.iframe.remove();
  }
}

// HTML complet -> octets du PDF A4.
export async function genererPdf(html) {
  if (!Capacitor.isNativePlatform()) {
    // Navigateur de test : voir mobile/test/ (impression Chromium de Playwright).
    if (typeof window.__genererPdfTest === "function") return base64VersOctets(await window.__genererPdfTest(html));
    throw new Error("Generation de PDF disponible uniquement sur le telephone.");
  }
  const resultat = await PdfGenerator.fromData({ data: html, documentSize: "A4", orientation: "portrait", type: "base64" });
  if (!resultat || resultat.type !== "base64" || !resultat.base64) throw new Error("Le telephone n'a pas pu creer le PDF.");
  return base64VersOctets(resultat.base64);
}
