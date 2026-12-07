// Remplace "node:crypto" sur le telephone : uniquement ce dont l'application
// a besoin (identifiants, sel aleatoire, PBKDF2 du verrouillage par mot de
// passe - voir electron/lib/appLock.js).

import { Buffer } from "buffer";
import { pbkdf2 } from "@noble/hashes/pbkdf2.js";
import { sha512, sha256 } from "@noble/hashes/sha2.js";

const ALGOS = { sha512, sha256 };

function octets(valeur) {
  if (typeof valeur === "string") return new TextEncoder().encode(valeur);
  return new Uint8Array(valeur.buffer ? valeur.buffer.slice(valeur.byteOffset, valeur.byteOffset + valeur.byteLength) : valeur);
}

export function randomUUID() {
  return globalThis.crypto.randomUUID();
}

export function randomBytes(n) {
  const b = new Uint8Array(n);
  globalThis.crypto.getRandomValues(b);
  return Buffer.from(b);
}

export function randomFillSync(tampon) {
  globalThis.crypto.getRandomValues(tampon);
  return tampon;
}

export function pbkdf2Sync(motDePasse, sel, iterations, longueur, digest) {
  const algo = ALGOS[String(digest).toLowerCase()];
  if (!algo) throw new Error(`Digest non supporte : ${digest}`);
  return Buffer.from(pbkdf2(algo, octets(motDePasse), octets(sel), { c: iterations, dkLen: longueur }));
}

export function timingSafeEqual(a, b) {
  if (a.length !== b.length) throw new RangeError("Input buffers must have the same byte length");
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export function createHash(nom) {
  const algo = ALGOS[String(nom).toLowerCase()];
  const morceaux = [];
  return {
    update(d) {
      morceaux.push(octets(d));
      return this;
    },
    digest(enc) {
      const total = morceaux.reduce((n, m) => n + m.length, 0);
      const tout = new Uint8Array(total);
      let p = 0;
      for (const m of morceaux) {
        tout.set(m, p);
        p += m.length;
      }
      const b = Buffer.from(algo(tout));
      return enc ? b.toString(enc) : b;
    },
  };
}

export default { randomUUID, randomBytes, randomFillSync, pbkdf2Sync, timingSafeEqual, createHash };
