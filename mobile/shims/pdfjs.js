// pdfjs-dist (lecture des releves bancaires PDF, voir electron/lib/statements.js)
// dans la WebView : le "worker" est un fichier separe copie a cote de
// l'application (voir scripts/build.mjs).
import * as pdfjs from "pdfjs-dist/build/pdf.mjs";

pdfjs.GlobalWorkerOptions.workerSrc = "./pdf.worker.min.mjs";

export * from "pdfjs-dist/build/pdf.mjs";
