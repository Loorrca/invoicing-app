import React, { useEffect, useMemo, useState } from "react";
import { REGIMES_RS, TAUX_RS_POSSIBLES, TAUX_TVA_ACHAT, montantsAchat, retenueAchat } from "../utils/retenueAchats.js";
import { FormulaireFournisseur } from "./Fournisseurs.jsx";

function aujourdHui() {
  return new Date().toISOString().slice(0, 10);
}

function formatMontant(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "";
  return v.toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

// "2026-11" -> "Novembre 2026", pour le regroupement mensuel ci-dessous.
function formatMois(cleAnneeMois) {
  const [annee, mois] = cleAnneeMois.split("-").map(Number);
  const libelle = new Date(annee, mois - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return libelle.charAt(0).toUpperCase() + libelle.slice(1);
}

function moisPrecedent() {
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function formatTaux(t) {
  return `${String(t).replace(".", ",")} %`;
}

// Valeur du menu "Retenue a la source" d'un achat <-> achat.retenueManuelle
// ("auto" = calcul automatique selon le seuil et le fournisseur).
function choixRetenue(retenueManuelle) {
  if (!retenueManuelle) return "auto";
  if (!retenueManuelle.applique) return "aucune";
  return String(retenueManuelle.taux);
}

function retenueDepuisChoix(choix) {
  if (choix === "auto") return null;
  if (choix === "aucune") return { applique: false, taux: null };
  return { applique: true, taux: Number(choix) };
}

function detailsVides(entrepriseId) {
  return { entrepriseId: entrepriseId || "", fournisseurId: "", numeroFacture: "", tauxTVA: 19, timbre: "", retenueManuelle: null };
}

const NOUVEAU_FOURNISSEUR = "__nouveau__";

// Champs complementaires d'un achat (entreprise, fournisseur, TVA, retenue),
// communs a la confirmation d'une nouvelle photo et a la modification d'un
// achat deja enregistre. `valeurs` contient aussi `montant` (total de la
// facture), pour afficher la ventilation et la retenue en direct.
function ChampsDetailAchat({ valeurs, maj, companies, fournisseurs, onNouveauFournisseur }) {
  const fournisseur = fournisseurs.find((f) => f.id === valeurs.fournisseurId) || null;
  const m = montantsAchat(valeurs);
  const rs = retenueAchat(valeurs, fournisseur);
  const regime = fournisseur ? REGIMES_RS.find((r) => r.id === fournisseur.regimeRS) : null;
  let libelleAuto = "Automatique";
  if (rs.automatique) {
    if (!rs.applique) libelleAuto += regime && regime.taux === null ? " (non soumis)" : " (aucune : moins de 1 000 DT)";
    else if (rs.taux === null) libelleAuto += " (taux du fournisseur à définir)";
    else libelleAuto += ` (${formatTaux(rs.taux)})`;
  }

  return (
    <>
      <label>
        Entreprise
        <select value={valeurs.entrepriseId} onChange={(e) => maj("entrepriseId", e.target.value)}>
          <option value="">Choisir...</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.company_name?.trim() || "(Sans nom)"}
            </option>
          ))}
        </select>
      </label>
      <label>
        Fournisseur
        <select
          value={valeurs.fournisseurId}
          onChange={(e) =>
            e.target.value === NOUVEAU_FOURNISSEUR ? onNouveauFournisseur() : maj("fournisseurId", e.target.value)
          }
        >
          <option value="">Choisir...</option>
          {fournisseurs.map((f) => (
            <option key={f.id} value={f.id}>
              {f.nom}
            </option>
          ))}
          <option value={NOUVEAU_FOURNISSEUR}>+ Nouveau fournisseur...</option>
        </select>
      </label>
      <label>
        N° de la facture fournisseur (optionnel)
        <input type="text" value={valeurs.numeroFacture} onChange={(e) => maj("numeroFacture", e.target.value)} />
      </label>
      <div className="achat-ligne-champs">
        <label>
          TVA
          <select value={String(valeurs.tauxTVA)} onChange={(e) => maj("tauxTVA", Number(e.target.value))}>
            {TAUX_TVA_ACHAT.map((t) => (
              <option key={t} value={t}>
                {t} %
              </option>
            ))}
          </select>
        </label>
        <label>
          Timbre fiscal
          <input
            type="number"
            step="0.001"
            min="0"
            placeholder="0,000"
            value={valeurs.timbre}
            onChange={(e) => maj("timbre", e.target.value)}
          />
        </label>
      </div>
      <label>
        Retenue à la source
        <select
          value={choixRetenue(valeurs.retenueManuelle)}
          onChange={(e) => maj("retenueManuelle", retenueDepuisChoix(e.target.value))}
        >
          <option value="auto">{libelleAuto}</option>
          <option value="aucune">Aucune retenue</option>
          {TAUX_RS_POSSIBLES.map((t) => (
            <option key={t} value={String(t)}>
              {t === 0 ? "0 % (exonéré, certificat à 0)" : formatTaux(t)}
            </option>
          ))}
        </select>
      </label>
      <p className="field-hint">
        HT {formatMontant(m.htM / 1000)} · TVA {formatMontant(m.tvaM / 1000)} · TTC {formatMontant(m.ttcM / 1000)}
        {m.timbreM ? ` (+ timbre ${formatMontant(m.timbreM / 1000)})` : ""}
        {rs.applique && rs.taux !== null
          ? ` — retenue ${formatTaux(rs.taux)} : ${formatMontant(rs.montantRSM / 1000)} DT, net à payer ${formatMontant(
              (rs.netM + m.timbreM) / 1000
            )} DT`
          : ""}
        {rs.probleme ? ` — ${rs.probleme}` : ""}
      </p>
    </>
  );
}

function formatDateHeure(iso) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleDateString("fr-FR") + " à " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

// Etat des depots TEJ du mois choisi : deja depose ou non, fichier cree en
// attente de depot (bouton pour le marquer comme depose), et annulation du
// dernier marquage en cas d'erreur.
function SuiviDepotTej({ suivi, confirmAnnuler, onMarquer, onDemanderAnnuler, onAnnuler, onGarder }) {
  const historique = suivi?.historique || [];
  const enAttente = suivi?.enAttente || null;
  return (
    <div className="tej-suivi">
      {historique.length === 0 ? (
        <p className="tej-suivi-ligne">
          <span className="badge badge-probable">Pas encore déposé</span> Aucun fichier de ce mois n&apos;a été
          marqué comme déposé sur TEJ.
        </p>
      ) : (
        <>
          {historique.map((h) => (
            <p key={h.deposeLe} className="tej-suivi-ligne">
              <span className="badge badge-payee">Déposé</span> {h.acte === "1" ? "Rectificatif" : "Initial"} —{" "}
              {h.nomFichier} ({h.nombre} certificat(s)) — marqué le {formatDateHeure(h.deposeLe)}
            </p>
          ))}
          {confirmAnnuler ? (
            <p className="tej-suivi-ligne">
              Annuler le dernier marquage « déposé » (par ex. si TEJ a refusé le fichier) ?{" "}
              <button type="button" className="btn link" onClick={onAnnuler}>
                Oui, annuler
              </button>
              <button type="button" className="btn secondary" onClick={onGarder}>
                Non
              </button>
            </p>
          ) : (
            <button type="button" className="btn link tej-suivi-annuler" onClick={onDemanderAnnuler}>
              Annuler le dernier marquage « déposé »
            </button>
          )}
        </>
      )}
      {enAttente && (
        <p className="tej-suivi-ligne tej-suivi-attente">
          Fichier {enAttente.nomFichier} créé le {formatDateHeure(enAttente.creeLe)}, pas encore marqué comme déposé.
          Une fois déposé et accepté sur TEJ :{" "}
          <button type="button" className="btn primary" onClick={onMarquer}>
            Je l&apos;ai déposé sur TEJ
          </button>
        </p>
      )}
    </div>
  );
}

function TableChangementsTej({ titre, lignes, avecAvant = false }) {
  if (!lignes || lignes.length === 0) return null;
  return (
    <div>
      <h3 className="tej-changements-titre">
        {titre} ({lignes.length})
      </h3>
      <table className="invoices-table">
        <thead>
          <tr>
            <th>Date</th>
            <th>Fournisseur</th>
            <th>Taux</th>
            <th>TTC</th>
            <th>Retenue</th>
          </tr>
        </thead>
        <tbody>
          {lignes.map((c) => (
            <tr key={c.reference}>
              <td>{new Date(c.date).toLocaleDateString("fr-FR")}</td>
              <td>{c.fournisseur}</td>
              <td>{formatTaux(c.taux)}</td>
              <td>
                {formatMontant(c.ttc)}
                {avecAvant && c.avant && c.avant.ttc !== c.ttc ? (
                  <span className="tej-avant"> (avant {formatMontant(c.avant.ttc)})</span>
                ) : null}
              </td>
              <td style={{ fontWeight: 600 }}>
                {formatMontant(c.montantRS)}
                {avecAvant && c.avant && c.avant.montantRS !== c.montantRS ? (
                  <span className="tej-avant"> (avant {formatMontant(c.avant.montantRS)})</span>
                ) : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function Achats({ companies = [], activeCompany = null }) {
  const [achats, setAchats] = useState([]);
  const [fournisseurs, setFournisseurs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState(null);
  const [confirmSuppressionId, setConfirmSuppressionId] = useState(null);

  // Photo deja enregistree, affichee en grand (voir handleVoirPhoto) :
  // { nom, dataUrl }.
  const [photoAffichee, setPhotoAffichee] = useState(null);

  // Achat en cours de saisie (nouvel achat : id null, voir startNouvelAchat)
  // ou de modification (voir startEdition).
  const [edition, setEdition] = useState(null);

  // Creation d'un fournisseur depuis la fiche d'un achat : { valeurs } - le
  // nouveau fournisseur est ensuite choisi automatiquement sur cet achat.
  const [nouveauFournisseur, setNouveauFournisseur] = useState(null);

  // Export TEJ : { entrepriseId, mois: "AAAA-MM", apercu, resultat, erreur }
  const [tej, setTej] = useState(null);

  async function refresh() {
    setLoading(true);
    const [listeAchats, listeFournisseurs] = await Promise.all([
      window.api.listAchats(),
      window.api.listFournisseurs(),
    ]);
    setAchats(listeAchats);
    setFournisseurs(listeFournisseurs);
    setLoading(false);
  }

  useEffect(() => {
    refresh();
  }, []);

  const total = useMemo(() => achats.reduce((s, a) => s + (Number(a.montant) || 0), 0), [achats]);

  // Regroupement par mois (ex. "Novembre 2026 : 1 240,500 DT") pour suivre
  // l'evolution des depenses de matieres premieres dans le temps, plutot
  // qu'un seul total cumule. Les achats sans date exploitable tombent dans
  // un groupe "Sans date" place en dernier.
  const parMois = useMemo(() => {
    const totauxParCle = new Map();
    for (const a of achats) {
      const cle = /^\d{4}-\d{2}/.test(a.date || "") ? a.date.slice(0, 7) : "Sans date";
      totauxParCle.set(cle, (totauxParCle.get(cle) || 0) + (Number(a.montant) || 0));
    }
    return [...totauxParCle.entries()]
      .sort(([cleA], [cleB]) => {
        if (cleA === "Sans date") return 1;
        if (cleB === "Sans date") return -1;
        return cleB.localeCompare(cleA);
      })
      .map(([cle, montant]) => ({ cle, label: cle === "Sans date" ? cle : formatMois(cle), montant }));
  }, [achats]);

  async function handleVoirPhoto(achat) {
    setStatus(null);
    setPhotoAffichee({ nom: achat.photoNom, dataUrl: "" });
    try {
      const dataUrl = await window.api.ouvrirPhotoAchat(achat.photoFileId, achat.photoNom);
      setPhotoAffichee({ nom: achat.photoNom, dataUrl });
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
      setPhotoAffichee(null);
    }
  }

  function startNouvelAchat() {
    setStatus(null);
    setEdition({ id: null, date: aujourdHui(), montant: "", ...detailsVides(activeCompany?.id) });
  }

  function startEdition(achat) {
    setStatus(null);
    setEdition({
      id: achat.id,
      date: achat.date || "",
      montant: achat.montant ?? "",
      entrepriseId: achat.entrepriseId || "",
      fournisseurId: achat.fournisseurId || "",
      numeroFacture: achat.numeroFacture || "",
      tauxTVA: achat.tauxTVA ?? 19,
      timbre: achat.timbre ? String(achat.timbre) : "",
      retenueManuelle: achat.retenueManuelle || null,
    });
  }

  // Enregistre un nouvel achat (saisie manuelle depuis la facture papier,
  // demande du 6/12/2026 - plus de photo/OCR) ou les modifications d'un achat
  // existant. Fournisseur et entreprise obligatoires : sans eux, l'achat ne
  // peut pas figurer dans l'export TEJ.
  async function handleEnregistrerEdition(e) {
    e.preventDefault();
    if (!edition) return;
    const { id, erreur, ...champs } = edition;
    if (!champs.fournisseurId || !champs.entrepriseId) {
      setEdition((v) => ({ ...v, erreur: "Choisissez l'entreprise et le fournisseur (ou créez-le)." }));
      return;
    }
    if (!(Number(champs.montant) > 0)) {
      setEdition((v) => ({ ...v, erreur: "Indiquez le montant total de la facture." }));
      return;
    }
    const donnees = { ...champs, montant: Number(champs.montant), timbre: Number(champs.timbre) || 0 };
    try {
      if (id) await window.api.mettreAJourAchat(id, donnees);
      else await window.api.enregistrerAchat(donnees);
      setEdition(null);
      await refresh();
    } catch (err) {
      setEdition((v) => ({ ...v, erreur: String(err?.message || err) }));
    }
  }

  async function handleCreerFournisseur(e) {
    e.preventDefault();
    if (!nouveauFournisseur) return;
    try {
      const cree = await window.api.addFournisseur(nouveauFournisseur.valeurs);
      setFournisseurs(await window.api.listFournisseurs());
      setEdition((v) => (v ? { ...v, fournisseurId: cree.id, erreur: "" } : v));
      setNouveauFournisseur(null);
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
    }
  }

  function ouvrirNouveauFournisseur() {
    setNouveauFournisseur({
      valeurs: {
        nom: "",
        typeIdentifiant: "MF",
        identifiant: "",
        dateNaissance: "",
        categorie: "PM",
        adresse: "",
        email: "",
        telephone: "",
        regimeRS: "",
      },
    });
  }

  async function chargerApercuTej(entrepriseId, mois) {
    setTej((t) => ({ ...t, entrepriseId, mois, apercu: null, resultat: null, erreur: null, message: null, confirmAnnuler: false }));
    if (!entrepriseId || !/^\d{4}-\d{2}$/.test(mois)) return;
    try {
      const [annee, mm] = mois.split("-");
      const apercu = await window.api.apercuTej({ entrepriseId, annee, mois: mm });
      setTej((t) => (t && t.entrepriseId === entrepriseId && t.mois === mois ? { ...t, apercu } : t));
    } catch (err) {
      setTej((t) => ({ ...t, erreur: String(err?.message || err) }));
    }
  }

  function ouvrirTej() {
    setStatus(null);
    const entrepriseId = activeCompany?.id || companies[0]?.id || "";
    const mois = moisPrecedent();
    setTej({ entrepriseId, mois, apercu: null, resultat: null, erreur: null });
    chargerApercuTej(entrepriseId, mois);
  }

  // Recharge l'apercu du mois affiche sans effacer le message/resultat en
  // cours (apres creation du fichier, marquage "depose"...).
  async function rafraichirApercuTej() {
    if (!tej) return;
    const [annee, mm] = tej.mois.split("-");
    const apercu = await window.api.apercuTej({ entrepriseId: tej.entrepriseId, annee, mois: mm });
    setTej((t) => (t ? { ...t, apercu } : t));
  }

  async function handleExporterTej() {
    if (!tej) return;
    try {
      const [annee, mm] = tej.mois.split("-");
      const resultat = await window.api.exporterTej({ entrepriseId: tej.entrepriseId, annee, mois: mm });
      setTej((t) => ({ ...t, resultat, erreur: null, message: null }));
      await rafraichirApercuTej();
    } catch (err) {
      setTej((t) => ({ ...t, erreur: String(err?.message || err) }));
    }
  }

  // L'utilisateur confirme avoir depose sur TEJ le dernier fichier cree pour
  // ce mois : le prochain fichier de ce mois sera une declaration
  // rectificative ne contenant que les differences.
  async function handleMarquerDepose() {
    if (!tej) return;
    try {
      const [annee, mm] = tej.mois.split("-");
      await window.api.marquerDeposeTej({ entrepriseId: tej.entrepriseId, annee, mois: mm });
      setTej((t) => ({ ...t, resultat: null, erreur: null, message: "Mois marqué comme déposé sur TEJ." }));
      await rafraichirApercuTej();
    } catch (err) {
      setTej((t) => ({ ...t, erreur: String(err?.message || err) }));
    }
  }

  async function handleAnnulerDernierDepot() {
    if (!tej) return;
    try {
      const [annee, mm] = tej.mois.split("-");
      await window.api.annulerDernierDepotTej({ entrepriseId: tej.entrepriseId, annee, mois: mm });
      setTej((t) => ({ ...t, confirmAnnuler: false, erreur: null, message: "Dernier marquage « déposé » annulé." }));
      await rafraichirApercuTej();
    } catch (err) {
      setTej((t) => ({ ...t, erreur: String(err?.message || err) }));
    }
  }

  const nomEntreprise = (id) => companies.find((c) => c.id === id)?.company_name?.trim() || "";
  const fournisseurParId = (id) => fournisseurs.find((f) => f.id === id) || null;

  async function handleSupprimer(id) {
    await window.api.supprimerAchat(id);
    setConfirmSuppressionId(null);
    await refresh();
  }

  if (loading) return <div className="page">Chargement...</div>;

  return (
    <div className="page page-wide">
      <div className="page-header-row">
        <div>
          <h1>Achats</h1>
          <p className="subtitle">
            Journal des factures d&apos;achat (fournisseurs), indépendant du stock. Saisissez chaque facture à partir
            du papier, avec son fournisseur et l&apos;entreprise acheteuse, pour pouvoir exporter les certificats de
            retenue à la source vers TEJ.
          </p>
        </div>
        <div className="page-header-actions">
          <button type="button" className="btn primary" onClick={startNouvelAchat}>
            + Nouvel achat
          </button>
          <button type="button" className="btn secondary" onClick={ouvrirTej}>
            Exporter pour TEJ (XML)
          </button>
        </div>
      </div>

      {status && (
        <p className={`status ${status.kind === "ok" ? "ok" : status.kind === "error" ? "error" : ""}`}>
          {status.text}
        </p>
      )}

      <h2 className="section-title">
        Historique des achats
        <span className="subtitle" style={{ display: "inline", marginLeft: "0.75em", fontWeight: 400 }}>
          {achats.length > 0 ? `Total : ${formatMontant(total)} DT` : ""}
        </span>
      </h2>
      {parMois.length > 0 && (
        <ul className="achats-mois-liste">
          {parMois.map((m) => (
            <li key={m.cle}>
              <span className="achats-mois-label">{m.label}</span>
              <span className="achats-mois-montant">{formatMontant(m.montant)} DT</span>
            </li>
          ))}
        </ul>
      )}
      {achats.length === 0 ? (
        <p className="subtitle">Aucun achat enregistre pour le moment.</p>
      ) : (
        <table className="invoices-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Entreprise</th>
              <th>Fournisseur</th>
              <th>N° facture</th>
              <th>Montant</th>
              <th>Retenue</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {achats.map((a) => {
              const fournisseur = fournisseurParId(a.fournisseurId);
              const rs = retenueAchat(a, fournisseur);
              return (
              <tr key={a.id}>
                <td>{a.date ? new Date(a.date).toLocaleDateString("fr-FR") : "—"}</td>
                <td>{nomEntreprise(a.entrepriseId) || <span className="subtitle">à choisir</span>}</td>
                <td dir={/[؀-ۿ]/.test(fournisseur?.nom || "") ? "rtl" : "ltr"}>
                  {fournisseur?.nom || <span className="subtitle">à choisir</span>}
                </td>
                <td>{a.numeroFacture || "—"}</td>
                <td style={{ fontWeight: 600 }}>{formatMontant(a.montant)}</td>
                <td>
                  {rs.applique ? (
                    rs.taux === null ? (
                      <span className="badge badge-probable">{rs.probleme || "à compléter"}</span>
                    ) : (
                      `${formatTaux(rs.taux)} · ${formatMontant(rs.montantRSM / 1000)}`
                    )
                  ) : (
                    "—"
                  )}
                </td>
                <td className="invoices-actions">
                  <button type="button" className="btn secondary" onClick={() => startEdition(a)}>
                    Modifier
                  </button>
                  {/* Photo uniquement pour les achats saisis avant le 6/12/2026,
                      via l'ancienne page mobile (supprimee depuis). */}
                  {a.photoFileId && (
                    <button type="button" className="btn secondary" onClick={() => handleVoirPhoto(a)}>
                      Voir la photo
                    </button>
                  )}
                  {confirmSuppressionId === a.id ? (
                    <>
                      <button type="button" className="btn link" onClick={() => handleSupprimer(a.id)}>
                        Confirmer
                      </button>
                      <button type="button" className="btn secondary" onClick={() => setConfirmSuppressionId(null)}>
                        Annuler
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn icon"
                      onClick={() => setConfirmSuppressionId(a.id)}
                      aria-label="Supprimer cet achat"
                    >
                      &times;
                    </button>
                  )}
                </td>
              </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {edition && (
        <div className="modal-overlay" onClick={() => setEdition(null)}>
          <form className="modal modal-scroll" onClick={(e) => e.stopPropagation()} onSubmit={handleEnregistrerEdition}>
            <h2 className="section-title">{edition.id ? "Modifier l'achat" : "Nouvel achat"}</h2>
            <label>
              Montant total de la facture (TTC, timbre compris)
              <input
                type="number"
                step="0.001"
                required
                value={edition.montant}
                onChange={(e) => setEdition((v) => ({ ...v, montant: e.target.value }))}
              />
            </label>
            <label>
              Date (= date de paiement pour TEJ)
              <input
                type="date"
                required
                value={edition.date}
                onChange={(e) => setEdition((v) => ({ ...v, date: e.target.value }))}
              />
            </label>
            <ChampsDetailAchat
              valeurs={edition}
              maj={(champ, valeur) => setEdition((v) => ({ ...v, [champ]: valeur }))}
              companies={companies}
              fournisseurs={fournisseurs}
              onNouveauFournisseur={ouvrirNouveauFournisseur}
            />
            {edition.erreur && <p className="status error">{edition.erreur}</p>}
            <div className="actions">
              <button type="submit" className="btn primary">
                Enregistrer
              </button>
              <button type="button" className="btn secondary" onClick={() => setEdition(null)}>
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}

      {nouveauFournisseur && (
        <div className="modal-overlay" onClick={() => setNouveauFournisseur(null)}>
          <form className="modal modal-scroll" onClick={(e) => e.stopPropagation()} onSubmit={handleCreerFournisseur}>
            <h2 className="section-title">Nouveau fournisseur</h2>
            <FormulaireFournisseur
              valeurs={nouveauFournisseur.valeurs}
              maj={(champ, valeur) =>
                setNouveauFournisseur((n) => ({ ...n, valeurs: { ...n.valeurs, [champ]: valeur } }))
              }
            />
            <div className="actions">
              <button type="submit" className="btn primary">
                Ajouter
              </button>
              <button type="button" className="btn secondary" onClick={() => setNouveauFournisseur(null)}>
                Annuler
              </button>
            </div>
          </form>
        </div>
      )}

      {tej && (
        <div className="modal-overlay" onClick={() => setTej(null)}>
          <div className="modal modal-scroll modal-large" onClick={(e) => e.stopPropagation()}>
            <h2 className="section-title">Certificats de retenue à la source — fichier TEJ</h2>
            <p className="field-hint">
              Un fichier par entreprise et par mois de paiement, à déposer sur tej.finances.gov.tn avant le 28 du mois
              suivant.
            </p>
            <div className="achat-ligne-champs">
              <label>
                Entreprise
                <select value={tej.entrepriseId} onChange={(e) => chargerApercuTej(e.target.value, tej.mois)}>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.company_name?.trim() || "(Sans nom)"}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Mois de paiement
                <input
                  type="month"
                  value={tej.mois}
                  onChange={(e) => chargerApercuTej(tej.entrepriseId, e.target.value)}
                />
              </label>
            </div>

            {tej.erreur && <p className="status error">{tej.erreur}</p>}
            {tej.message && <p className="status ok">{tej.message}</p>}
            {!tej.apercu && !tej.erreur && <p className="field-hint">Préparation...</p>}
            {tej.apercu && (
              <>
                <SuiviDepotTej
                  suivi={tej.apercu.suivi}
                  confirmAnnuler={tej.confirmAnnuler}
                  onMarquer={handleMarquerDepose}
                  onDemanderAnnuler={() => setTej((t) => ({ ...t, confirmAnnuler: true }))}
                  onAnnuler={handleAnnulerDernierDepot}
                  onGarder={() => setTej((t) => ({ ...t, confirmAnnuler: false }))}
                />
                {tej.apercu.avertissements.map((t) => (
                  <p key={t} className="tej-avertissement">
                    {t}
                  </p>
                ))}
                {tej.apercu.erreurs.length > 0 && (
                  <div className="tej-erreurs">
                    <p>À corriger avant de pouvoir créer le fichier :</p>
                    <ul>
                      {tej.apercu.erreurs.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {tej.apercu.mode === "rectificatif" && (
                  <>
                    <p className="field-hint">
                      Ce mois a déjà été déposé : le fichier rectificatif ne contient que les changements depuis.
                    </p>
                    <TableChangementsTej titre="Certificats à ajouter" lignes={tej.apercu.ajouts} />
                    <TableChangementsTej titre="Certificats modifiés" lignes={tej.apercu.modifications} avecAvant />
                    <TableChangementsTej titre="Certificats à annuler" lignes={tej.apercu.annulations} />
                  </>
                )}
                {tej.apercu.mode === "initial" && tej.apercu.certificats.length > 0 && (
                  <table className="invoices-table">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Fournisseur</th>
                        <th>Taux</th>
                        <th>TTC</th>
                        <th>Retenue</th>
                        <th>Net servi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tej.apercu.certificats.map((c) => (
                        <tr key={c.achatId}>
                          <td>{new Date(c.date).toLocaleDateString("fr-FR")}</td>
                          <td>{c.fournisseur}</td>
                          <td>{formatTaux(c.taux)}</td>
                          <td>{formatMontant(c.ttc)}</td>
                          <td style={{ fontWeight: 600 }}>{formatMontant(c.montantRS)}</td>
                          <td>{formatMontant(c.net)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {tej.apercu.certificats.length > 0 && tej.apercu.mode !== "aucun-changement" && (
                  <p className="field-hint">
                    {tej.apercu.mode === "initial" ? "" : "État du mois après ce fichier : "}
                    {tej.apercu.certificats.length} certificat(s) — total des retenues :{" "}
                    <b>{formatMontant(tej.apercu.totalRS)} DT</b>
                    {tej.apercu.nomFichier ? ` — fichier ${tej.apercu.nomFichier}` : ""}
                  </p>
                )}
              </>
            )}

            {tej.resultat && (
              <p className="status ok">
                Fichier {tej.resultat.acte === "1" ? "rectificatif " : ""}créé : {tej.resultat.nomFichier} (
                {tej.resultat.nombre} certificat(s)).{" "}
                <button
                  type="button"
                  className="btn secondary"
                  onClick={() => window.api.afficherFichierTej(tej.resultat.chemin)}
                >
                  Afficher dans le dossier
                </button>
              </p>
            )}

            <div className="actions">
              <button type="button" className="btn primary" disabled={!tej.apercu?.pret} onClick={handleExporterTej}>
                {tej.apercu?.mode === "rectificatif" ? "Créer le fichier rectificatif" : "Créer le fichier XML"}
              </button>
              <button type="button" className="btn secondary" onClick={() => setTej(null)}>
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {photoAffichee && (
        <div className="modal-overlay" onClick={() => setPhotoAffichee(null)}>
          <div className="modal modal-scroll" onClick={(e) => e.stopPropagation()}>
            <h2 className="section-title">{photoAffichee.nom}</h2>
            {photoAffichee.dataUrl ? (
              <img
                src={photoAffichee.dataUrl}
                alt={photoAffichee.nom}
                style={{ maxWidth: "100%", maxHeight: "70vh", objectFit: "contain" }}
              />
            ) : (
              <p className="field-hint">Chargement de la photo...</p>
            )}
            <div className="actions">
              <button type="button" className="btn secondary" onClick={() => setPhotoAffichee(null)}>
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
