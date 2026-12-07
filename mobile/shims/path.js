// "path" sur le telephone : path-browserify (chemins POSIX), complete d'un
// path.win32 minimal (adm-zip s'en sert pour extraire le nom des fichiers).
import posix from "path-browserify";

function basenameWin(p, ext) {
  let b = String(p).split(/[\\/]+/).filter(Boolean).pop() || "";
  if (ext && b.endsWith(ext) && b !== ext) b = b.slice(0, -ext.length);
  return b;
}

const win32 = {
  sep: "\\",
  delimiter: ";",
  basename: basenameWin,
  normalize: (p) => String(p).replace(/[\\/]+/g, "\\"),
  join: (...parties) => parties.filter(Boolean).join("\\").replace(/[\\/]+/g, "\\"),
  dirname: (p) => String(p).replace(/[\\/]+[^\\/]*$/, "") || "\\",
  extname: (p) => {
    const b = basenameWin(p);
    const i = b.lastIndexOf(".");
    return i > 0 ? b.slice(i) : "";
  },
  isAbsolute: (p) => /^([a-zA-Z]:)?[\\/]/.test(String(p)),
};

const path = { ...posix, posix, win32 };
export default path;
export const { sep, delimiter, basename, dirname, extname, join, resolve, normalize, relative, isAbsolute, parse, format } = path;
export { posix, win32 };
