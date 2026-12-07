// Polices embarquees dans l'application telephone.
//
// Les gabarits de facture/bon de livraison et l'interface demandent "Segoe UI",
// "Arial", "Georgia", "Courier New", "Consolas" : polices de Windows, absentes
// d'Android (qui les remplacerait par Roboto/Noto, aux largeurs differentes :
// retours a la ligne et nombre de lignes par page differents de ceux des PC).
// On declare donc sous CES MEMES NOMS des polices libres dessinees pour avoir
// exactement les memes largeurs de caracteres (meme mise en page) :
//   Segoe UI          -> Selawik (Microsoft, OFL) + Noto Sans Arabic pour l'arabe
//   Arial             -> Liberation Sans
//   Georgia           -> Gelasio
//   Courier New/Consolas -> Liberation Mono
// Fichiers et licences : mobile/polices/.

import selawikR from "../../polices/Selawik-Regular.woff2";
import selawikB from "../../polices/Selawik-Bold.woff2";
import arabeR from "../../polices/NotoSansArabic-Regular.woff2";
import sansR from "../../polices/LiberationSans-Regular.woff2";
import sansB from "../../polices/LiberationSans-Bold.woff2";
import sansI from "../../polices/LiberationSans-Italic.woff2";
import sansBI from "../../polices/LiberationSans-BoldItalic.woff2";
import monoR from "../../polices/LiberationMono-Regular.woff2";
import monoB from "../../polices/LiberationMono-Bold.woff2";
import gelR from "../../polices/Gelasio-400-normal.woff2";
import gelI from "../../polices/Gelasio-400-italic.woff2";
import gelB from "../../polices/Gelasio-700-normal.woff2";
import gelBI from "../../polices/Gelasio-700-italic.woff2";

const ARABE = "U+0600-06FF, U+0750-077F, U+200C-200F, U+202A-202E, U+FB50-FDFF, U+FE70-FEFF";

function face(famille, url, poids, style = "normal", plage = null) {
  return (
    `@font-face{font-family:"${famille}";src:url(${url}) format("woff2");` +
    `font-weight:${poids};font-style:${style};font-display:block;${plage ? `unicode-range:${plage};` : ""}}`
  );
}

export const CSS_POLICES = [
  face("Segoe UI", selawikR, 400),
  face("Segoe UI", selawikB, 700),
  face("Segoe UI", arabeR, "400 700", "normal", ARABE),
  face("Arial", sansR, 400),
  face("Arial", sansB, 700),
  face("Arial", sansI, 400, "italic"),
  face("Arial", sansBI, 700, "italic"),
  face("Georgia", gelR, 400),
  face("Georgia", gelB, 700),
  face("Georgia", gelI, 400, "italic"),
  face("Georgia", gelBI, 700, "italic"),
  face("Courier New", monoR, 400),
  face("Courier New", monoB, 700),
  face("Consolas", monoR, 400),
  face("Consolas", monoB, 700),
].join("\n");

// A placer en tete de chaque document imprime : polices ci-dessus, pas
// d'agrandissement automatique du texte par la WebView, et impression des
// couleurs de fond (bandeau, en-tetes de tableau) comme sur PC.
export const CSS_DOCUMENT =
  CSS_POLICES +
  "\nhtml{-webkit-text-size-adjust:100%;text-size-adjust:100%;-webkit-print-color-adjust:exact;print-color-adjust:exact}";

export function injecterDansHtml(html) {
  const bloc = `<style data-mobile-polices>${CSS_DOCUMENT}</style>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + bloc);
  return bloc + html;
}

export function installerDansPage() {
  const style = document.createElement("style");
  style.setAttribute("data-mobile-polices", "");
  style.textContent = CSS_POLICES;
  document.head.prepend(style);
}
