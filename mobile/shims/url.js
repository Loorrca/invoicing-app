export function pathToFileURL(chemin) {
  return new URL("file://" + encodeURI(String(chemin).replace(/\\/g, "/")));
}
export function fileURLToPath(url) {
  return decodeURI(new URL(String(url)).pathname);
}
const URLGlobal = globalThis.URL;
export { URLGlobal as URL };
export default { pathToFileURL, fileURLToPath, URL: URLGlobal };
