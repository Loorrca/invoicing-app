// Remplace "zlib" pour adm-zip (archives de sauvegarde) : compression
// "deflate raw" synchrone, via fflate.
import { Buffer } from "buffer";
import { deflateSync, inflateSync } from "fflate";

export function deflateRawSync(donnees, options = {}) {
  return Buffer.from(deflateSync(new Uint8Array(donnees), { level: options.level ?? 6 }));
}

export function inflateRawSync(donnees) {
  return Buffer.from(inflateSync(new Uint8Array(donnees)));
}

export const constants = {};
export default { deflateRawSync, inflateRawSync, constants };
