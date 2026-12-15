// Recherche tolerante arabe <-> latin, pour retrouver un client quelle que
// soit la graphie tapee : "بلدية التضامن" doit ressortir en tapant "tadhamen"
// OU "tadamen", "المستشفى المحلي بقلعة سنان" en tapant "sinan", etc.
//
// Le coeur de l'algorithme (squelette consonantique : on ramene un mot a ses
// consonnes, en neutralisant voyelles/redoublements/variantes k-q-g-s-c-ch)
// est un port fidele de electron/lib/translitteration.js, deja utilise en
// production pour rapprocher les factures des libelles bancaires BIAT. Pas
// d'IA : juste de la normalisation de caracteres.
//
// Seule difference volontaire avec la version "rapprochement bancaire" :
// celle-ci exclut les mots administratifs (commune, hopital, centre...) de
// la comparaison, car ils n'aident pas a identifier UN client precis parmi
// un releve. Ici, a l'inverse, on VEUT pouvoir taper "hopital" et retrouver
// tous les clients dont le nom contient ce mot — donc aucun mot n'est traite
// comme bruit : chaque mot du nom reste cherchable.

const ARABE = {
  "ا": "a", "أ": "a", "إ": "a", "آ": "a", "ٱ": "a", "ى": "a",
  "ب": "b", "ت": "t", "ث": "t", "ج": "j", "ح": "h", "خ": "k",
  "د": "d", "ذ": "z", "ر": "r", "ز": "z", "س": "s", "ش": "s",
  "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "ع": "a", "غ": "k",
  "ف": "f", "ق": "k", "ك": "k", "ل": "l", "م": "m", "ن": "n",
  "ه": "h", "ة": "h", "و": "w", "ي": "y", "ئ": "y", "ؤ": "w",
  "ء": "", "ّ": "", "َ": "", "ُ": "", "ِ": "", "ْ": "", "ً": "",
  "ٌ": "", "ٍ": "", "ـ": "",
};

const EST_ARABE = /[؀-ۿ]/;

function arabeVersLatin(mot) {
  if (mot.startsWith("ال") && mot.length > 3) mot = mot.slice(2); // article defini
  return [...mot].map((c) => (c in ARABE ? ARABE[c] : c)).join("");
}

const DIGRAMMES = [
  ["tch", "j"], ["sch", "s"], ["kh", "k"], ["gh", "k"], ["ph", "f"],
  ["th", "t"], ["dh", "d"], ["ch", "s"], ["sh", "s"], ["dj", "j"],
  ["ou", "u"], ["qu", "k"], ["ck", "k"],
];

function latinNeutre(mot) {
  mot = mot.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  for (const [avant, apres] of DIGRAMMES) mot = mot.split(avant).join(apres);
  mot = mot.replace(/c(?=[eiy])/g, "s");
  mot = mot.replaceAll("c", "k").replaceAll("q", "k").replaceAll("g", "k");
  mot = mot.replaceAll("x", "ks");
  return mot;
}

const VOYELLES_RE = /[aeiouwy'`\-_.]/g;

/** Reduit un mot a ses consonnes, quelle que soit sa graphie d'origine.
 *
 *  Les lettres redoublees sont fusionnees AVANT de retirer les voyelles
 *  (modifie le 14/12/2026) : "sousse" -> "suse" -> "ss", comme "سوسة" ->
 *  "ss". Fusionner apres coup reduisait les deux a "s" (une seule consonne,
 *  trop peu pour etre cherchee), et "Sousse" ne se retrouvait jamais. */
export function squelette(mot) {
  if (!mot) return "";
  if (EST_ARABE.test(mot)) mot = arabeVersLatin(mot);
  mot = latinNeutre(mot);
  mot = mot.replace(/(.)\1+/g, "$1"); // redoublements (ss, mm, nn...)
  mot = mot.replace(VOYELLES_RE, "");
  if (mot.length >= 2 && mot.endsWith("h")) mot = mot.slice(0, -1); // ta marbouta / -a final
  return mot;
}

// Prefixes arabes colles au mot (article "ال", prepositions "ب" "ل" "و" "ك"
// "ف") : "بالمنستير", "لشؤون", "وال..." doivent aussi se retrouver en tapant
// "monastir", "chououn"... Le mot sans prefixe est ajoute COMME VARIANTE,
// sans remplacer la forme d'origine ("بنزرت" commence aussi par un ب).
const PREFIXES_ARABES = ["وال", "بال", "فال", "كال", "لل", "ال"];
// (pas "ك"/"ف" : trop de mots commencent par ces lettres, ex. "كلية")
const PREFIXES_SIMPLES = ["ب", "ل", "و"];

/** Toutes les formes "squelette" possibles d'un mot. En arabe : avec ou sans
 *  prefixe, et ta marbouta finale lue "h"/muette ("ولاية" -> wilaya) ou "t"
 *  (forme tunisienne devant un autre mot : "ولاية سوسة" -> wilayet Sousse,
 *  "بلدية" -> baladiyet). */
function variantesMot(mot) {
  const formes = [mot];
  if (EST_ARABE.test(mot)) {
    for (const p of PREFIXES_ARABES) {
      if (mot.startsWith(p) && mot.length - p.length >= 2) formes.push(mot.slice(p.length));
    }
    for (const p of PREFIXES_SIMPLES) {
      if (mot.startsWith(p) && mot.length >= 4) formes.push(mot.slice(1));
    }
    for (const f of [...formes]) if (f.endsWith("ة")) formes.push(f.slice(0, -1) + "ت");
  }
  const out = new Set();
  for (const f of formes) {
    const s = cle(f);
    if (s) out.add(s);
  }
  // Mot latin : aussi sa forme ecrite normalisee ("~kommune"), comparee au
  // lexique des mots administratifs (voir SYNONYMES) sur l'orthographe et
  // non sur le squelette : "monastir" et "ministere" ont le meme squelette
  // (mnstr) mais ne sont pas le meme mot.
  if (!EST_ARABE.test(mot)) out.add(LEXIQUE + latinNeutre(mot));
  return [...out];
}

const LEXIQUE = "~";

// Son de debut de mot : voyelle (a/e/i, ا, ع), "w" (o/ou/w, و), "y" (y, ي),
// ou la consonne elle-meme.
function sonInitial(mot) {
  if (EST_ARABE.test(mot)) {
    let m = mot.startsWith("ال") && mot.length > 3 ? mot.slice(2) : mot;
    const c = m[0];
    if ("اأإآعى".includes(c)) return "a";
    if ("وؤ".includes(c)) return "w";
    if ("يئ".includes(c)) return "y";
    return ARABE[c] ?? c;
  }
  const c = latinNeutre(mot)[0] || "";
  if ("aei".includes(c)) return "a";
  if ("ouw".includes(c)) return "w";
  return c;
}

/** Cle de comparaison d'un mot : son squelette, precede du son initial
 *  quand le squelette n'a qu'une consonne ("ولاية" et "wilaya" -> "w#l",
 *  mais "العالي" -> "a#l") : une seule consonne ne suffit pas a distinguer
 *  deux mots. */
function cle(mot) {
  const s = squelette(mot);
  if (s.length !== 1) return s;
  return `${sonInitial(mot)}#${s}`;
}

function sansSonInitial(c) {
  return c.includes("#") ? c.slice(c.indexOf("#") + 1) : c;
}

/** Pour chaque mot du texte, la liste de ses squelettes possibles. Aucun
 *  mot n'est exclu ici (contrairement au rapprochement bancaire) : c'est
 *  justement les mots "administratifs" qu'on veut pouvoir chercher. Les
 *  mots d'une seule consonne sont gardes ("وادي" -> d, "ولاية" -> l) mais
 *  ne se comparent qu'a l'identique (voir motCorrespond). */
function squelettesMots(texte) {
  if (!texte) return [];
  const mots = texte.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const out = [];
  for (const mot of mots) {
    if (/^\d+$/.test(mot)) continue;
    const v = variantesMot(mot);
    if (v.length) out.push(v);
  }
  return out;
}

// La translitteration seule a une limite : "hopital" et "مستشفى" sont deux
// MOTS DIFFERENTS qui veulent dire la meme chose (une traduction, pas une
// transcription du meme son) — aucun algorithme de squelette phonetique ne
// peut les rapprocher, contrairement a "Sinan"/"سنان" qui sont la meme
// prononciation ecrite dans deux alphabets. Pour couvrir ce cas, on ajoute un
// petit lexique explicite des mots administratifs les plus frequents dans
// les noms de clients institutionnels tunisiens. Toujours zero IA : une
// simple table de correspondance figee.
const SYNONYMES = [
  ["commune", "بلدية"], ["municipalite", "بلدية"],
  ["gouvernorat", "ولاية"],
  ["ministere", "وزارة"],
  ["hopital", "مستشفى"], ["hopital", "مستوصف"], ["clinique", "عيادة"],
  ["ecole", "مدرسة"], ["universite", "جامعة"], ["institut", "معهد"],
  ["faculte", "كلية"], ["lycee", "معهد"],
  ["direction", "مديرية"], ["office", "ديوان"],
  ["societe", "شركة"], ["entreprise", "شركة"],
  ["agence", "وكالة"], ["association", "جمعية"], ["etablissement", "مؤسسة"],
  ["banque", "بنك"], ["poste", "بريد"], ["douane", "ديوانة"],
  ["prison", "سجن"], ["tribunal", "محكمة"], ["caisse", "صندوق"],
  ["centre", "مركز"], ["medical", "طبي"], ["sante", "صحة"],
  ["national", "وطني"], ["regional", "جهوي"],
];

/** cle(mot arabe) -> mots latins equivalents (forme ecrite normalisee),
 *  construit une seule fois au chargement du module. */
const EQUIVALENTS = new Map();
for (const [latin, arabe] of SYNONYMES) {
  const ca = cle(arabe);
  if (!ca) continue;
  if (!EQUIVALENTS.has(ca)) EQUIVALENTS.set(ca, new Set());
  EQUIVALENTS.get(ca).add(latinNeutre(latin));
}

// Mot arabe (cle) <-> mot latin tape ou ecrit (forme "~..."), via le lexique.
// Cote requete, un debut de mot d'au moins 4 lettres suffit ("comm").
function correspondLexique(cleArabe, latin, latinEstRequete) {
  const eq = EQUIVALENTS.get(cleArabe);
  if (!eq) return false;
  for (const l of eq) {
    if (latinEstRequete ? latin.length >= 4 && l.startsWith(latin) : latin.startsWith(l)) return true;
  }
  return false;
}

// Un mot du nom (squelette c) correspond-il a un mot tape (squelette q) ?
// Plus le mot tape est court, plus la comparaison est stricte, pour ne pas
// remonter la moitie des clients a chaque lettre :
//   1 ou 2 consonnes -> identique ("wilaya" = "ولاية", "sousse" = "سوسة")
//   3 consonnes      -> debut du mot (frappe en cours)
//   4 et plus        -> n'importe ou dans le mot
// Les mots administratifs traduits (commune = بلدية...) passent par le
// lexique (correspondLexique).
function motCorrespond(c, q) {
  const cLex = c.startsWith(LEXIQUE);
  const qLex = q.startsWith(LEXIQUE);
  if (cLex || qLex) {
    if (cLex && qLex) return false; // latin contre latin : les squelettes suffisent
    return qLex ? correspondLexique(c, q.slice(1), true) : correspondLexique(q, c.slice(1), false);
  }
  if (q.includes("#") || q.length <= 2) return c === q;
  if (c.includes("#")) return false;
  if (q.length <= 3) return c.startsWith(q);
  return c.includes(q);
}

// Mots colles ou coupes differemment d'une graphie a l'autre : "wedellil"
// (un seul mot) pour "وادي الليل" (deux mots, "d" + "l"), "benarous" pour
// "Ben Arous"... On met bout a bout les squelettes des mots tapes et on
// cherche une suite de mots CONSECUTIFS du nom qui les reproduit exactement,
// mot entier par mot entier (le dernier pouvant n'etre que commence). Plus
// strict que l'ancienne recherche dans le nom entier mis bout a bout, qui
// trouvait des correspondances a cheval sur des mots sans rapport.
function correspondMotsColles(motsClient, residu) {
  // `n` : nombre de mots entiers deja reconnus. Il en faut au moins un avant
  // d'accepter un dernier mot seulement commence (sinon ce n'est plus une
  // histoire de mots colles, et la recherche mot par mot a deja repondu).
  function depuis(i, reste, n) {
    if (!reste) return n >= 2;
    if (i >= motsClient.length) return false;
    for (const variante of motsClient[i]) {
      if (variante.startsWith(LEXIQUE)) continue;
      const v = sansSonInitial(variante);
      if (v && reste.startsWith(v) && depuis(i + 1, reste.slice(v.length), n + 1)) return true;
      if (n >= 1 && reste.length >= 2 && v.startsWith(reste)) return true; // dernier mot en cours de frappe
    }
    return false;
  }
  for (let i = 0; i < motsClient.length; i++) if (depuis(i, residu, 0)) return true;
  return false;
}

/** Le nom du client correspond-il a la requete tapee (eventuellement en
 *  graphie differente, voire en traduction pour les mots administratifs
 *  courants) ? Chaque mot de la requete doit se retrouver dans au moins un
 *  mot du nom, pour un resultat qui se met a jour au fur et a mesure de la
 *  frappe, comme une recherche normale. Une requete vide correspond a tout
 *  (coherent avec le filtre existant). A defaut, essaie les mots colles ou
 *  coupes autrement (voir correspondMotsColles). */
export function correspondTranslitteration(nomClient, requete) {
  const texteRequete = (requete || "").trim();
  if (!texteRequete) return true;

  const motsRequete = squelettesMots(texteRequete);
  const motsClient = squelettesMots(nomClient);
  if (motsRequete.length === 0 || motsClient.length === 0) return false;

  if (motsRequete.every((vr) => vr.some((q) => motsClient.some((vc) => vc.some((c) => motCorrespond(c, q)))))) {
    return true;
  }

  const residu = motsRequete.map((v) => sansSonInitial(v[0])).join("");
  if (residu.length < 2) return false; // trop court pour etre specifique
  return correspondMotsColles(motsClient, residu);
}

// Un sigle comme "O.N.P.F.T" est fait de lettres isolees separees par des
// points : la recherche normale (substring) echoue car "o.n.p.f.t" ne
// contient pas "onpft", et meme la recherche translitteree ci-dessus les
// ignore (chaque lettre seule est un "mot" d'une seule consonne, trop court
// pour etre indexe). Ce n'est pas un probleme de translitteration arabe/latin
// — juste de ponctuation — donc on le traite a part : on retire toute la
// ponctuation/les espaces des deux cotes et on compare ce qui reste.
function compact(texte) {
  return (texte || "").toLowerCase().replace(/[^a-z0-9؀-ۿ]/g, "");
}

/** Variante "sigle" : ignore la ponctuation (points, espaces...) plutot que
 *  de la traiter comme un separateur de mots. Complete correspondTranslitteration
 *  ci-dessus plutot que de le remplacer. */
export function correspondSigle(nomClient, requete) {
  const r = compact(requete);
  if (!r) return true;
  return compact(nomClient).includes(r);
}
