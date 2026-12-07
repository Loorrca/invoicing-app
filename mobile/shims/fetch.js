// "fetch" utilise par le code de electron/ sur le telephone (voir
// scripts/build.mjs, option "inject"). Les appels a Google (jeton du compte
// de service, API Drive de la synchronisation) passent par la couche HTTP
// native d'Android (CapacitorHttp) : pas de restriction CORS de la WebView.
// Tout le reste (et le navigateur de test) utilise le fetch normal.

import { Capacitor, CapacitorHttp } from "@capacitor/core";

const HOTES_NATIFS = ["https://www.googleapis.com/", "https://oauth2.googleapis.com/"];

function base64VersOctets(b64) {
  const bin = atob(b64);
  const o = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) o[i] = bin.charCodeAt(i);
  return o;
}

export async function fetch(entree, options = {}) {
  const url = typeof entree === "string" ? entree : entree.url;
  if (!Capacitor.isNativePlatform() || !HOTES_NATIFS.some((h) => url.startsWith(h))) {
    return globalThis.fetch(entree, options);
  }
  let methode = String(options.method || "GET").toUpperCase();
  const entetes = { ...(options.headers || {}) };
  // HttpURLConnection (Java) ne connait pas PATCH : les API Google acceptent
  // la meme requete en POST avec cet en-tete.
  if (methode === "PATCH") {
    methode = "POST";
    entetes["X-HTTP-Method-Override"] = "PATCH";
  }
  const binaire = methode === "GET" && /[?&]alt=media/.test(url);
  let reponse;
  try {
    reponse = await CapacitorHttp.request({
      url,
      method: methode,
      headers: entetes,
      data: options.body,
      responseType: binaire ? "arraybuffer" : "text",
    });
  } catch (err) {
    // Couche native indisponible ou en erreur : on tente le fetch normal.
    console.warn("HTTP natif impossible, essai par la WebView :", err);
    return globalThis.fetch(entree, options);
  }
  let corps = reponse.data;
  if (corps != null && typeof corps === "object") corps = JSON.stringify(corps);
  else if (binaire && typeof corps === "string" && !/json/i.test(reponse.headers?.["Content-Type"] || reponse.headers?.["content-type"] || "")) {
    corps = base64VersOctets(corps);
  }
  const status = reponse.status;
  return new Response(status === 204 || status === 304 ? null : corps ?? "", {
    status,
    statusText: String(status),
    headers: reponse.headers || {},
  });
}

export default fetch;
