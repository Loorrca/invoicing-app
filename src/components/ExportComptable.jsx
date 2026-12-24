import React, { useState } from "react";

// Barre "Envoi au comptable" (demande du 22/12/2026), commune aux onglets
// Factures et Achats : les cases cochees dans l'un et l'autre partent dans
// une seule archive ZIP (Journal des ventes / Journal des achats, voir
// electron/lib/exportComptable.js) pour l'entreprise active. Reste collee en
// bas de l'ecran tant que quelque chose est coche.

function pluriel(n, mot) {
  return `${n} ${mot}${n > 1 ? "s" : ""}`;
}

export function formatDateCourte(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

export default function ExportComptable({ resume, onResume, onApresExport }) {
  const [enCours, setEnCours] = useState(false);
  const [resultat, setResultat] = useState(null);
  const [erreur, setErreur] = useState(null);

  if (!resume) return null;
  const nombre = (resume.ventes || 0) + (resume.achats || 0);
  if (nombre === 0 && !resultat && !erreur) return null;

  async function exporter() {
    setEnCours(true);
    setErreur(null);
    setResultat(null);
    try {
      const r = await window.api.exporterComptable();
      setResultat(r);
      onResume?.(await window.api.resumeComptable());
      await onApresExport?.();
    } catch (err) {
      setErreur(String(err?.message || err).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    } finally {
      setEnCours(false);
    }
  }

  async function annulerMarquage() {
    if (!resultat) return;
    onResume?.(await window.api.annulerEnvoiComptable(resultat.precedents));
    setResultat(null);
    await onApresExport?.();
  }

  return (
    <div className="export-comptable">
      {resultat ? (
        <div className="export-comptable-ligne">
          <span className="status ok">
            Archive créée : <strong>{resultat.nomFichier}</strong> ({pluriel(resultat.ventes, "facture")} de vente,{" "}
            {pluriel(resultat.achats, "achat")}). Documents marqués « envoyés ».
          </span>
          <span className="export-comptable-actions">
            <button type="button" className="btn primary" onClick={() => window.api.afficherFichierComptable(resultat.chemin)}>
              Afficher / partager le fichier
            </button>
            <button type="button" className="btn secondary" onClick={annulerMarquage}>
              Annuler le marquage
            </button>
            <button type="button" className="btn icon" aria-label="Fermer" onClick={() => setResultat(null)}>
              &times;
            </button>
          </span>
        </div>
      ) : (
        <div className="export-comptable-ligne">
          <span>
            À envoyer au comptable : <strong>{pluriel(resume.ventes || 0, "facture")}</strong> de vente et{" "}
            <strong>{pluriel(resume.achats || 0, "achat")}</strong>
            {resume.achatsAutres > 0 && (
              <span className="subtitle">
                {" "}
                (+ {pluriel(resume.achatsAutres, "achat")} coché{resume.achatsAutres > 1 ? "s" : ""} d&apos;une autre
                entreprise, non inclus)
              </span>
            )}
          </span>
          <span className="export-comptable-actions">
            <button type="button" className="btn primary" onClick={exporter} disabled={enCours || nombre === 0}>
              {enCours ? "Préparation..." : "Exporter pour le comptable (ZIP)"}
            </button>
            {erreur && (
              <button type="button" className="btn icon" aria-label="Fermer" onClick={() => setErreur(null)}>
                &times;
              </button>
            )}
          </span>
        </div>
      )}
      {erreur && <p className="status error">{erreur}</p>}
      {resultat?.avertissements?.length > 0 && (
        <ul className="export-comptable-avertissements">
          {resultat.avertissements.map((a) => (
            <li key={a}>{a}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
