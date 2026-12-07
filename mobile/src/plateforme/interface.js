// Petits elements d'interface propres au telephone, a la place des fenetres
// natives d'Electron : boite de message (dialog.showMessageBox), choix d'un
// fichier (dialog.showOpenDialog), indicateur "patientez...". Construits en
// DOM simple (hors de l'application React) avec les memes classes CSS que les
// fenetres de l'application (.modal-overlay, .modal, .btn).

function el(tag, attrs = {}, ...enfants) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v);
  }
  for (const e of enfants) if (e != null) n.append(e);
  return n;
}

// Equivalent de dialog.showMessageBox : renvoie { response: index du bouton }.
export function boiteMessage({ title, message, detail, buttons = ["OK"], defaultId = 0, cancelId } = {}) {
  return new Promise((resolve) => {
    const annuler = typeof cancelId === "number" ? cancelId : buttons.length > 1 ? 0 : 0;
    const fermer = (index) => {
      overlay.remove();
      document.removeEventListener("facturation:retour", surRetour);
      resolve({ response: index, checkboxChecked: false });
    };
    const surRetour = (e) => {
      e.preventDefault();
      fermer(annuler);
    };
    const actions = el("div", { class: "actions mobile-dialog-actions" });
    // Bouton mis en avant : celui par defaut, sinon le dernier qui n'est pas
    // "Annuler" (ex. "Restaurer et redemarrer").
    let principal = defaultId !== annuler ? defaultId : -1;
    if (principal < 0 && buttons.length > 1) principal = buttons.length - 1 === annuler ? 0 : buttons.length - 1;
    buttons.forEach((libelle, i) => {
      const estDefaut = i === principal;
      actions.append(
        el("button", { class: `btn ${estDefaut || buttons.length === 1 ? "primary" : "secondary"}`, type: "button", onclick: () => fermer(i) }, libelle)
      );
    });
    const overlay = el(
      "div",
      { class: "modal-overlay mobile-dialog" },
      el(
        "div",
        { class: "modal", role: "dialog", "aria-modal": "true" },
        title ? el("h3", { class: "section-title" }, title) : null,
        message ? el("p", { class: "mobile-dialog-message" }, message) : null,
        detail ? el("p", { class: "mobile-dialog-detail" }, detail) : null,
        actions
      )
    );
    document.addEventListener("facturation:retour", surRetour);
    document.body.append(overlay);
  });
}

// Indicateur d'attente plein ecran (generation de PDF, sauvegarde...).
let compteurAttente = 0;
let voile = null;
export async function avecAttente(texte, fn) {
  compteurAttente++;
  if (!voile) {
    voile = el("div", { class: "mobile-attente" }, el("div", { class: "mobile-attente-boite" }, el("span", { class: "mobile-spinner" }), el("span", { class: "mobile-attente-texte" })));
    document.body.append(voile);
  }
  voile.querySelector(".mobile-attente-texte").textContent = texte;
  try {
    return await fn();
  } finally {
    compteurAttente--;
    if (compteurAttente === 0 && voile) {
      voile.remove();
      voile = null;
    }
  }
}

// Message bref en bas de l'ecran.
export function annonce(texte, duree = 3500) {
  const t = el("div", { class: "mobile-toast", role: "status" }, texte);
  document.body.append(t);
  setTimeout(() => t.classList.add("visible"), 10);
  setTimeout(() => {
    t.classList.remove("visible");
    setTimeout(() => t.remove(), 400);
  }, duree);
}

// Choix d'un ou plusieurs fichiers sur le telephone (selecteur Android).
// Renvoie une liste de File (vide si l'utilisateur annule). `extensions` ne
// sert qu'a verifier apres coup : filtrer dans le selecteur Android griserait
// parfois a tort des fichiers valides (types MIME mal reconnus).
export function choisirFichiers({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = el("input", { type: "file", style: "position:fixed;left:-9999px;top:0;opacity:0" });
    if (multiple) input.multiple = true;
    let fini = false;
    const terminer = (liste) => {
      if (fini) return;
      fini = true;
      window.removeEventListener("focus", surRetourFocus);
      document.body.classList.remove("mobile-choix-en-cours");
      input.remove();
      resolve(liste);
    };
    // Annulation : evenement "cancel" (WebView recente), ou retour dans
    // l'application sans fichier choisi (WebView plus ancienne).
    const surRetourFocus = () => setTimeout(() => terminer(input.files ? [...input.files] : []), 1200);
    document.body.classList.add("mobile-choix-en-cours");
    input.addEventListener("change", () => terminer([...input.files]));
    input.addEventListener("cancel", () => terminer([]));
    document.body.append(input);
    setTimeout(() => window.addEventListener("focus", surRetourFocus, { once: true }), 500);
    input.click();
  });
}
