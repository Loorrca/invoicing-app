import React, { useEffect, useState } from "react";
import { REGIMES_RS } from "../utils/retenueAchats.js";

// Catalogue des fournisseurs (demande du 4/12/2026) : necessaire pour
// l'export des certificats de retenue a la source vers TEJ (onglet Achats).
// Partage entre les deux entreprises, comme les clients.

function brouillonVide() {
  return {
    nom: "",
    typeIdentifiant: "MF",
    identifiant: "",
    dateNaissance: "",
    categorie: "PM",
    adresse: "",
    email: "",
    telephone: "",
    regimeRS: "",
  };
}

const EMAIL_RE = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;

// Ce qui manque encore pour que TEJ accepte un certificat a ce fournisseur
// (meme regles que problemesFournisseur dans electron/lib/tejXml.js).
function champsManquants(f) {
  const manque = [];
  if (f.typeIdentifiant === "CIN") {
    if (!/^\d{8}$/.test(String(f.identifiant || "").trim())) manque.push("CIN");
    if (!f.dateNaissance) manque.push("date de naissance");
  } else if (!/^\s*\d{1,7}\s*[\/\-.]?\s*[A-Za-z]/.test(String(f.identifiant || ""))) {
    manque.push("matricule fiscal");
  }
  if (!String(f.adresse || "").trim()) manque.push("adresse");
  if (!EMAIL_RE.test(String(f.email || "").trim())) manque.push("e-mail");
  if (!String(f.telephone || "").trim()) manque.push("téléphone");
  if (!f.regimeRS) manque.push("taux de retenue");
  return manque;
}

function libelleRegime(id) {
  const r = REGIMES_RS.find((x) => x.id === id);
  return r ? r.libelle.split(" — ")[0] : "—";
}

export default function Fournisseurs() {
  const [fournisseurs, setFournisseurs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [edition, setEdition] = useState(null); // { id|null, ...champs }
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [status, setStatus] = useState(null);

  async function refresh() {
    setLoading(true);
    setFournisseurs(await window.api.listFournisseurs());
    setLoading(false);
  }

  useEffect(() => {
    refresh();
  }, []);

  const q = query.trim().toLowerCase();
  const filtres = fournisseurs.filter(
    (f) =>
      !q ||
      (f.nom || "").toLowerCase().includes(q) ||
      (f.identifiant || "").toLowerCase().includes(q) ||
      (f.adresse || "").toLowerCase().includes(q)
  );

  function maj(champ, valeur) {
    setEdition((e) => ({ ...e, [champ]: valeur }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setStatus(null);
    const { id, ...champs } = edition;
    try {
      if (id) await window.api.updateFournisseur(id, champs);
      else await window.api.addFournisseur(champs);
      setEdition(null);
      await refresh();
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
    }
  }

  async function handleDelete(id) {
    await window.api.deleteFournisseur(id);
    setConfirmDeleteId(null);
    await refresh();
  }

  if (loading) return <div className="page">Chargement...</div>;

  return (
    <div className="page">
      <div className="page-header-row">
        <div>
          <h1>Fournisseurs</h1>
          <p className="subtitle">
            Fiches fournisseurs utilisées sur les achats et pour l&apos;export des certificats de retenue à la source
            (TEJ). TEJ exige pour chaque fournisseur : matricule fiscal (ou CIN), adresse, e-mail et téléphone.
          </p>
        </div>
        <button type="button" className="btn primary" onClick={() => setEdition({ id: null, ...brouillonVide() })}>
          + Ajouter un fournisseur
        </button>
      </div>

      <div className="invoices-search-row">
        <input
          type="text"
          className="invoices-search"
          placeholder="Rechercher par nom, matricule ou adresse..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {status && <p className={`status ${status.kind === "error" ? "error" : "ok"}`}>{status.text}</p>}

      {filtres.length === 0 ? (
        <p className="subtitle">
          {query ? "Aucun fournisseur ne correspond à cette recherche." : "Aucun fournisseur enregistré pour le moment."}
        </p>
      ) : (
        <table className="invoices-table">
          <thead>
            <tr>
              <th>Nom</th>
              <th>Matricule fiscal / CIN</th>
              <th>Retenue</th>
              <th>Fiche TEJ</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {filtres.map((f) => {
              const manque = champsManquants(f);
              return (
                <tr key={f.id}>
                  <td dir={/[؀-ۿ]/.test(f.nom || "") ? "rtl" : "ltr"}>{f.nom}</td>
                  <td>
                    {f.identifiant || "—"}
                    {f.typeIdentifiant === "CIN" && f.identifiant ? " (CIN)" : ""}
                  </td>
                  <td>{libelleRegime(f.regimeRS)}</td>
                  <td>
                    {manque.length === 0 ? (
                      <span className="badge badge-payee">Complète</span>
                    ) : (
                      <span className="badge badge-nonpayee" title={`Manque : ${manque.join(", ")}`}>
                        Manque : {manque.join(", ")}
                      </span>
                    )}
                  </td>
                  <td className="invoices-actions">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => setEdition({ ...brouillonVide(), ...f })}
                    >
                      Modifier
                    </button>
                    {confirmDeleteId === f.id ? (
                      <>
                        <button type="button" className="btn link" onClick={() => handleDelete(f.id)}>
                          Confirmer
                        </button>
                        <button type="button" className="btn secondary" onClick={() => setConfirmDeleteId(null)}>
                          Annuler
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn icon"
                        onClick={() => setConfirmDeleteId(f.id)}
                        aria-label="Supprimer ce fournisseur"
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
          <form className="modal modal-scroll" onClick={(e) => e.stopPropagation()} onSubmit={handleSave}>
            <h2 className="section-title">{edition.id ? "Modifier le fournisseur" : "Nouveau fournisseur"}</h2>
            <FormulaireFournisseur valeurs={edition} maj={maj} />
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
    </div>
  );
}

// Champs d'une fiche fournisseur, reutilises tels quels dans l'onglet Achats
// ("+ Nouveau fournisseur..." depuis un achat).
export function FormulaireFournisseur({ valeurs, maj }) {
  return (
    <>
      <label>
        Nom ou raison sociale
        <input type="text" autoFocus required value={valeurs.nom} onChange={(e) => maj("nom", e.target.value)} />
      </label>
      <label>
        Identifiant
        <select value={valeurs.typeIdentifiant} onChange={(e) => maj("typeIdentifiant", e.target.value)}>
          <option value="MF">Matricule fiscal</option>
          <option value="CIN">CIN (personne sans matricule fiscal)</option>
        </select>
      </label>
      {valeurs.typeIdentifiant === "CIN" ? (
        <>
          <label>
            N° CIN
            <input
              type="text"
              inputMode="numeric"
              maxLength={8}
              placeholder="8 chiffres"
              value={valeurs.identifiant}
              onChange={(e) => maj("identifiant", e.target.value)}
            />
          </label>
          <label>
            Date de naissance
            <input type="date" value={valeurs.dateNaissance} onChange={(e) => maj("dateNaissance", e.target.value)} />
          </label>
        </>
      ) : (
        <>
          <label>
            Matricule fiscal
            <input
              type="text"
              placeholder="Ex. 1234567/A/M/000"
              value={valeurs.identifiant}
              onChange={(e) => maj("identifiant", e.target.value)}
            />
          </label>
          <label>
            Type
            <select value={valeurs.categorie} onChange={(e) => maj("categorie", e.target.value)}>
              <option value="PM">Société (personne morale)</option>
              <option value="PP">Personne physique</option>
            </select>
          </label>
        </>
      )}
      <label>
        Adresse
        <input type="text" value={valeurs.adresse} onChange={(e) => maj("adresse", e.target.value)} />
      </label>
      <label>
        E-mail
        <input type="email" value={valeurs.email} onChange={(e) => maj("email", e.target.value)} />
      </label>
      <label>
        Téléphone
        <input type="text" value={valeurs.telephone} onChange={(e) => maj("telephone", e.target.value)} />
      </label>
      <label>
        Retenue à la source sur ses factures
        <select value={valeurs.regimeRS} onChange={(e) => maj("regimeRS", e.target.value)} required>
          <option value="">Choisir...</option>
          {REGIMES_RS.map((r) => (
            <option key={r.id} value={r.id}>
              {r.libelle}
            </option>
          ))}
        </select>
      </label>
      <p className="field-hint">
        Appliquée automatiquement aux achats de 1 000 DT TTC ou plus. À confirmer avec le comptable si vous ne
        connaissez pas le régime du fournisseur.
      </p>
    </>
  );
}
