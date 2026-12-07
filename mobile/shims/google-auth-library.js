// Remplace google-auth-library (voir electron/lib/driveSync.js) sur le
// telephone : seule la classe JWT (compte de service) est utilisee. Le jeton
// d'acces est obtenu en signant un JWT RS256 avec la cle privee du fichier
// drive-sync-key.json (WebCrypto), puis en l'echangeant aupres de Google.

import { fetch } from "./fetch.js";

function base64Url(octets) {
  let bin = "";
  for (const o of octets) bin += String.fromCharCode(o);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function texteBase64Url(texte) {
  return base64Url(new TextEncoder().encode(texte));
}

async function importerCle(pem) {
  const corps = String(pem)
    .replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "")
    .replace(/\\n/g, "")
    .replace(/\s+/g, "");
  const der = Uint8Array.from(atob(corps), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
}

export class JWT {
  constructor({ email, key, scopes }) {
    this.email = email;
    this.key = key;
    this.scopes = Array.isArray(scopes) ? scopes.join(" ") : String(scopes || "");
    this._jeton = null;
    this._expire = 0;
    this._cle = null;
  }

  async getAccessToken() {
    const maintenant = Math.floor(Date.now() / 1000);
    if (this._jeton && maintenant < this._expire - 60) return { token: this._jeton };
    if (!this._cle) this._cle = await importerCle(this.key);
    const entete = texteBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const charge = texteBase64Url(
      JSON.stringify({
        iss: this.email,
        scope: this.scopes,
        aud: "https://oauth2.googleapis.com/token",
        iat: maintenant,
        exp: maintenant + 3600,
      })
    );
    const signature = new Uint8Array(
      await crypto.subtle.sign("RSASSA-PKCS1-v1_5", this._cle, new TextEncoder().encode(`${entete}.${charge}`))
    );
    const assertion = `${entete}.${charge}.${base64Url(signature)}`;
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${assertion}`,
    });
    const texte = await res.text();
    if (!res.ok) throw new Error(`Jeton Google refuse (${res.status}) : ${texte.slice(0, 300)}`);
    const data = JSON.parse(texte);
    this._jeton = data.access_token;
    this._expire = maintenant + (Number(data.expires_in) || 3600);
    return { token: this._jeton };
  }
}

export default { JWT };
