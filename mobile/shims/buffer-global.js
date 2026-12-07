// Globaux Node (Buffer, process, global) injectes par esbuild dans tout le
// code embarque (voir scripts/build.mjs, option "inject").
import { Buffer } from "buffer";
import { process } from "./process.js";
export { Buffer, process };
export const global = globalThis;
