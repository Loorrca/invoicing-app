// Acces disque reel (plugin @capacitor/filesystem) pour plateforme/stockage.js.
// Sur telephone : stockage prive de l'application (Directory.Data / Cache),
// jamais visible des autres applications sauf quand l'appli partage ou ouvre
// explicitement un fichier (voir plateforme/fichiersNatifs.js).
// Dans un navigateur (tests), le meme plugin enregistre dans IndexedDB.

import { Filesystem, Directory, Encoding } from "@capacitor/filesystem";
import { base64VersOctets, octetsVersBase64 } from "./stockage.js";

function dir(racine) {
  return racine.dossier === "CACHE" ? Directory.Cache : Directory.Data;
}

function chemin(racine, relatif) {
  return relatif ? `${racine.sousDossier}/${relatif}` : racine.sousDossier;
}

async function listerRecursif(racine, relatif, resultat) {
  let entrees;
  try {
    entrees = (await Filesystem.readdir({ directory: dir(racine), path: chemin(racine, relatif) })).files || [];
  } catch {
    return; // dossier absent (premier lancement) : rien a lister
  }
  for (const e of entrees) {
    const nom = typeof e === "string" ? e : e.name;
    const rel = relatif ? `${relatif}/${nom}` : nom;
    if (e.type === "directory") {
      resultat.push({ relatif: rel, type: "directory" });
      await listerRecursif(racine, rel, resultat);
    } else {
      resultat.push({ relatif: rel, type: "file", taille: e.size || 0, mtimeMs: Number(e.mtime) || Date.now() });
    }
  }
}

export const adaptateurDisque = {
  async lister(racine) {
    const resultat = [];
    await listerRecursif(racine, "", resultat);
    return resultat;
  },

  async lireTexte(racine, relatif) {
    const r = await Filesystem.readFile({ directory: dir(racine), path: chemin(racine, relatif), encoding: Encoding.UTF8 });
    return typeof r.data === "string" ? r.data : await r.data.text();
  },

  async lireBinaire(racine, relatif) {
    const r = await Filesystem.readFile({ directory: dir(racine), path: chemin(racine, relatif) });
    if (typeof r.data === "string") return base64VersOctets(r.data);
    return new Uint8Array(await r.data.arrayBuffer());
  },

  async ecrireTexte(racine, relatif, texte) {
    await Filesystem.writeFile({
      directory: dir(racine),
      path: chemin(racine, relatif),
      data: texte,
      encoding: Encoding.UTF8,
      recursive: true,
    });
  },

  async ecrireBinaire(racine, relatif, octets) {
    await Filesystem.writeFile({
      directory: dir(racine),
      path: chemin(racine, relatif),
      data: octetsVersBase64(octets),
      recursive: true,
    });
  },

  async supprimer(racine, relatif) {
    try {
      await Filesystem.deleteFile({ directory: dir(racine), path: chemin(racine, relatif) });
    } catch {
      // deja absent du disque (fichier temporaire jamais ecrit, par exemple)
    }
  },

  async creerDossier(racine, relatif) {
    try {
      await Filesystem.mkdir({ directory: dir(racine), path: chemin(racine, relatif), recursive: true });
    } catch {
      // existe deja
    }
  },

  async supprimerDossier(racine) {
    await Filesystem.rmdir({ directory: dir(racine), path: racine.sousDossier, recursive: true });
  },

  async uri(racine, relatif) {
    const r = await Filesystem.getUri({ directory: dir(racine), path: chemin(racine, relatif) });
    return r.uri;
  },
};
