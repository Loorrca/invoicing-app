import React, { useEffect, useMemo, useRef, useState } from "react";
import { nomClient, codeClient } from "../utils/clientDisplay.js";
import { correspondTranslitteration } from "../utils/translitteration.js";
import ExportComptable, { formatDateCourte } from "../components/ExportComptable.jsx";
import RechercheClient, { cleClient } from "../components/RechercheClient.jsx";

function fmt(n) {
  return Number(n || 0).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 });
}

function formatDate(d) {
  if (!d) return "";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return d;
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// "2026-11" -> "Novembre 2026"
function formatMois(cle) {
  const [annee, mois] = cle.split("-").map(Number);
  const libelle = new Date(annee, mois - 1, 1).toLocaleDateString("fr-FR", { month: "long", year: "numeric" });
  return libelle.charAt(0).toUpperCase() + libelle.slice(1);
}

const EMPTY_FILTERS = { du: "", au: "", montantMin: "", montantMax: "" };

// Position de defilement du panneau .content (voir App.jsx), gardee EN
// DEHORS du composant : "Modifier" change d'onglet dans App.jsx, ce qui
// demonte entierement InvoicesList (rendu conditionnel par onglet) puis le
// remonte au retour — un ref interne au composant ne survivrait pas a ce
// cycle, une variable de module si, puisque le module reste charge pendant
// toute la duree de vie de l'appli.
// (Une memoire par type de liste : factures et devis, voir DOCUMENTS.)
// (`mois` : mois ouverts a l'interieur des annees, cles "AAAA-MM".)
// (`client` : client choisi dans la barre de recherche, garde au retour
// depuis "Modifier".)
const MEMOIRES = {
  facture: { scroll: 0, annees: null, mois: null, client: null },
  devis: { scroll: 0, annees: null, mois: null, client: null },
};

// Annees "ouvertes" (voir plus bas), gardees EN DEHORS du composant pour la
// meme raison que dernierScrollTop ci-dessus : sans ca, "Modifier" -> Save
// (qui remonte InvoicesList de zero) oubliait quelles annees l'utilisateur
// avait depliees et revenait a "seulement l'annee la plus recente" — ce qui
// pouvait rendre la liste bien plus courte qu'avant l'edition et empechait
// le defilement d'etre restaure correctement (rien a quoi le restaurer).
// null = "jamais initialise de toute la session" (vraiment le tout premier
// chargement), distinct d'un Set() vide (l'utilisateur a referme toutes les
// annees a la main).

// La meme liste sert aux factures et aux devis (onglet Devis, 14/12/2026) :
// seuls changent les appels a l'application et les textes.
const DOCUMENTS = {
  facture: {
    lister: () => window.api.listInvoices(),
    ouvrir: (id) => window.api.openInvoicePdf(id),
    imprimer: (id) => window.api.printInvoice(id),
    supprimer: (id) => window.api.deleteInvoiceRecord(id),
    titre: "Factures",
    sousTitre: "Historique des factures generees pour l'entreprise active.",
    unite: "facture",
    aucunFiltre: "Aucune facture ne correspond a cette recherche/ces filtres.",
    aucun: "Aucune facture pour le moment.",
    echecImpression: "Impossible d'imprimer la facture.",
    imprime: "Facture envoyee a l'imprimante.",
    labelSupprimer: "Supprimer cette facture",
    // Cases "a envoyer au comptable" (voir ExportComptable.jsx)
    comptable: true,
  },
  devis: {
    lister: () => window.api.listDevis(),
    ouvrir: (id) => window.api.openDevisPdf(id),
    imprimer: (id) => window.api.printDevis(id),
    supprimer: (id) => window.api.deleteDevisRecord(id),
    titre: "Devis",
    sousTitre: "Historique des devis generes pour l'entreprise active.",
    unite: "devis",
    aucunFiltre: "Aucun devis ne correspond a cette recherche/ces filtres.",
    aucun: "Aucun devis pour le moment.",
    echecImpression: "Impossible d'imprimer le devis.",
    imprime: "Devis envoye a l'imprimante.",
    labelSupprimer: "Supprimer ce devis",
  },
};

export default function InvoicesList({ typeDocument = "facture", onEdit, onNew }) {
  const doc = DOCUMENTS[typeDocument] || DOCUMENTS.facture;
  const memoire = MEMOIRES[typeDocument] || MEMOIRES.facture;
  const [invoices, setInvoices] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  // Client choisi dans la liste deroulante de la recherche (voir
  // RechercheClient.jsx) : { cle, nom, code } ou null.
  const [clientFiltre, setClientFiltre] = useState(() => memoire.client);
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [showFilters, setShowFilters] = useState(false);
  const [status, setStatus] = useState(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [printingId, setPrintingId] = useState(null);
  // Annees "ouvertes" dans la liste groupee par annee (voir groups plus
  // bas). Initialise une seule fois par session (voir expandedYearsMemoire
  // plus haut), sur l'annee la plus recente qui a des factures (pas
  // forcement l'annee civile en cours, ex. aucune facture encore saisie en
  // janvier) — ni un refresh ulterieur (apres suppression, etc.) ni un
  // remontage du composant (retour depuis "Modifier") ne doivent
  // reinitialiser ce que l'utilisateur a deja ouvert/ferme a la main.
  const [expandedYears, setExpandedYears] = useState(() => memoire.annees || new Set());
  // Mois ouverts a l'interieur des annees (22/12/2026), memes regles que
  // les annees : le mois le plus recent est ouvert au tout premier chargement.
  const [expandedMonths, setExpandedMonths] = useState(() => memoire.mois || new Set());
  // Nombre de factures/achats coches pour le comptable (facture seulement).
  const [resumeComptable, setResumeComptable] = useState(null);
  // Vrai seulement avant le tout premier chargement : un refresh() declenche
  // ensuite par une action (suppression...) ne doit pas remplacer toute la
  // liste par "Chargement..." le temps de recharger, sinon le panneau
  // .content (voir App.jsx) s'effondre puis se reconstruit, ce qui
  // reinitialise sa position de defilement (voir les effets plus bas).
  const premierAffichageRef = useRef(true);

  async function refresh() {
    if (premierAffichageRef.current) setLoading(true);
    const list = await doc.lister();
    setInvoices(list);
    if (doc.comptable) window.api.resumeComptable().then(setResumeComptable).catch(() => {});
    if (memoire.mois === null) {
      const mois = list.map((f) => (f.date || "").slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m));
      memoire.mois = new Set(mois.length ? [mois.sort().slice(-1)[0]] : []);
      setExpandedMonths(memoire.mois);
    }
    if (memoire.annees === null) {
      const annees = list.map((f) => (f.date || "").slice(0, 4)).filter((a) => /^\d{4}$/.test(a));
      const plusRecente = annees.length ? annees.sort().slice(-1)[0] : String(new Date().getFullYear());
      memoire.annees = new Set([plusRecente]);
      setExpandedYears(memoire.annees);
    }
    setLoading(false);
    premierAffichageRef.current = false;
  }

  function toggleYear(year) {
    setExpandedYears((prev) => {
      const next = new Set(prev);
      if (next.has(year)) next.delete(year);
      else next.add(year);
      memoire.annees = next;
      return next;
    });
  }

  // Choisir un client ouvre les annees et mois ou il a des documents (sinon
  // ses factures pourraient rester cachees dans des annees repliees).
  function choisirClient(c) {
    memoire.client = c;
    setClientFiltre(c);
    if (!c) return;
    const siens = invoices.filter((f) => cleClient(f.client) === c.cle);
    const annees = siens.map((f) => (/^\d{4}$/.test((f.date || "").slice(0, 4)) ? f.date.slice(0, 4) : "Sans date"));
    const mois = siens.map((f) => (f.date || "").slice(0, 7)).filter((m) => /^\d{4}-\d{2}$/.test(m));
    setExpandedYears((prev) => (memoire.annees = new Set([...prev, ...annees])));
    setExpandedMonths((prev) => (memoire.mois = new Set([...prev, ...mois])));
  }

  function toggleMonth(cle) {
    setExpandedMonths((prev) => {
      const next = new Set(prev);
      if (next.has(cle)) next.delete(cle);
      else next.add(cle);
      memoire.mois = next;
      return next;
    });
  }

  // Coche/decoche une ou plusieurs factures pour le comptable : mise a jour
  // immediate a l'ecran, puis enregistrement (et synchro) cote application.
  async function cocherComptable(ids, aEnvoyer) {
    const cibles = new Set(ids);
    setInvoices((liste) =>
      liste.map((f) => (cibles.has(f.id) ? { ...f, comptable: { ...(f.comptable || {}), aEnvoyer } } : f))
    );
    try {
      setResumeComptable(await window.api.cocherComptable("vente", ids, aEnvoyer));
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
      await refresh();
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  // Garde la position de defilement du panneau a jour en continu pendant que
  // la liste est affichee, pour qu'elle soit disponible au prochain montage
  // (retour depuis "Modifier", voir App.jsx).
  useEffect(() => {
    const panneau = document.querySelector(".content");
    if (!panneau) return;
    function onScroll() {
      memoire.scroll = panneau.scrollTop;
    }
    panneau.addEventListener("scroll", onScroll);
    return () => panneau.removeEventListener("scroll", onScroll);
  }, []);

  // Restaure la position de defilement une fois la liste (de nouveau)
  // affichee : au tout premier montage (0, sans effet visible) comme au
  // retour depuis "Modifier" (ou apres toute autre raison de remontage).
  useEffect(() => {
    if (loading) return;
    const panneau = document.querySelector(".content");
    if (panneau) panneau.scrollTop = memoire.scroll;
  }, [loading]);

  function updateFilter(field, value) {
    setFilters((f) => ({ ...f, [field]: value }));
  }

  const activeFilterCount = Object.values(filters).filter((v) => v !== "").length;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const min = filters.montantMin !== "" ? Number(filters.montantMin) : null;
    const max = filters.montantMax !== "" ? Number(filters.montantMax) : null;

    return invoices
      .filter((f) => {
        if (clientFiltre && cleClient(f.client) !== clientFiltre.cle) return false;
        if (
          q &&
          !(f.numero || "").toLowerCase().includes(q) &&
          !nomClient(f.client).toLowerCase().includes(q) &&
          !codeClient(f.client).toLowerCase().includes(q) &&
          // Recherche translitteree sur le nom du client (meme logique que
          // l'onglet Clients) : retrouve "بلدية وادي الليل" en tapant "oued
          // ellil", "wedellil", "wad alil", etc.
          !correspondTranslitteration(nomClient(f.client), query)
        ) {
          return false;
        }
        if (filters.du && (f.date || "") < filters.du) return false;
        if (filters.au && (f.date || "") > filters.au) return false;
        const ttc = f.totaux?.ttc ?? null;
        if (min !== null && !Number.isNaN(min) && (ttc === null || ttc < min)) return false;
        if (max !== null && !Number.isNaN(max) && (ttc === null || ttc > max)) return false;
        return true;
      })
      // Tri par numero de facture (le plus grand/recent en premier), pas par
      // date d'ajout : {numeric: true} compare les numeros chiffre par
      // chiffre plutot que lettre par lettre, pour que l'ancien format sans
      // annee (ex. "0081") et le format actuel ("2026003") restent chacun
      // dans le bon ordre.
      .sort((a, b) =>
        typeDocument === "devis"
          ? // devis : numero facultatif, on trie par date (puis creation)
            (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || "")
          : (b.numero || "").localeCompare(a.numero || "", "fr", { numeric: true })
      );
  }, [invoices, query, filters, typeDocument, clientFiltre]);

  // Regroupe les factures (deja filtrees) par annee de la facture, du plus
  // recent au plus ancien, pour l'affichage en barres pliables/depliables —
  // la recherche et les filtres restent actifs a l'interieur de chaque
  // annee ; une annee sans aucune facture correspondante n'apparait tout
  // simplement pas.
  const groups = useMemo(() => {
    const map = new Map();
    for (const f of filtered) {
      const year = /^\d{4}$/.test((f.date || "").slice(0, 4)) ? f.date.slice(0, 4) : "Sans date";
      if (!map.has(year)) map.set(year, []);
      map.get(year).push(f);
    }
    return [...map.entries()]
      .sort((a, b) => {
        if (a[0] === "Sans date") return 1;
        if (b[0] === "Sans date") return -1;
        return b[0].localeCompare(a[0]);
      })
      .map(([year, rows]) => {
        // Sous-groupes par mois (22/12/2026), du plus recent au plus ancien ;
        // l'ordre des factures (voir `filtered`) est garde dans chaque mois.
        const parMois = new Map();
        for (const f of rows) {
          const cle = /^\d{4}-\d{2}/.test(f.date || "") ? f.date.slice(0, 7) : "Sans date";
          if (!parMois.has(cle)) parMois.set(cle, []);
          parMois.get(cle).push(f);
        }
        const months = [...parMois.entries()]
          .sort((a, b) => (a[0] === "Sans date" ? 1 : b[0] === "Sans date" ? -1 : b[0].localeCompare(a[0])))
          .map(([cle, lignes]) => ({
            cle: year === "Sans date" ? "sans-date" : cle,
            label: cle === "Sans date" ? "Sans date" : formatMois(cle),
            rows: lignes,
            totalTtc: lignes.reduce((s, f) => s + (f.totaux?.ttc || 0), 0),
          }));
        return {
          year,
          rows,
          months,
          totalTtc: rows.reduce((s, f) => s + (f.totaux?.ttc || 0), 0),
        };
      });
  }, [filtered]);

  async function handleOpenPdf(id) {
    setStatus(null);
    try {
      const result = await doc.ouvrir(id);
      if (!result.opened) {
        setStatus({ kind: "error", text: result.error || "Impossible d'ouvrir le PDF." });
      }
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
    }
  }

  // Imprime la facture (boite d'impression native si une imprimante est
  // detectee, sinon demande ou enregistrer un PDF a la place) — voir
  // invoice:print dans electron/main.js. Le PDF/l'impression ne comporte
  // jamais le logo (papier a en-tete deja preimprime).
  async function handlePrint(id) {
    setStatus(null);
    setPrintingId(id);
    try {
      const result = await doc.imprimer(id);
      if (!result.ok) {
        if (!result.canceled) {
          setStatus({ kind: "error", text: result.error || doc.echecImpression });
        }
      } else if (result.saved) {
        setStatus({ kind: "ok", text: `PDF enregistre (pas d'imprimante detectee) : ${result.filePath}` });
      } else if (result.printed) {
        setStatus({ kind: "ok", text: doc.imprime });
      }
    } catch (err) {
      setStatus({ kind: "error", text: String(err?.message || err) });
    } finally {
      setPrintingId(null);
    }
  }

  async function handleDelete(id) {
    await doc.supprimer(id);
    setConfirmDeleteId(null);
    await refresh();
  }

  if (loading) return <div className="page">Chargement...</div>;

  return (
    <div className="page page-xwide">
      <div className="page-header-row">
        <div>
          <h1>{doc.titre}</h1>
          <p className="subtitle">{doc.sousTitre}</p>
        </div>
        <button type="button" className="btn primary" onClick={() => onNew?.()}>
          + Nouveau
        </button>
      </div>

      <div className="invoices-search-row">
        <RechercheClient
          documents={invoices}
          query={query}
          onQuery={setQuery}
          client={clientFiltre}
          onClient={choisirClient}
          unite={doc.unite}
        />
        <button type="button" className="btn secondary" onClick={() => setShowFilters((v) => !v)}>
          Filtres{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}
        </button>
      </div>

      {showFilters && (
        <div className="card invoices-filters">
          <label>
            Du
            <input type="date" value={filters.du} onChange={(e) => updateFilter("du", e.target.value)} />
          </label>
          <label>
            Au
            <input type="date" value={filters.au} onChange={(e) => updateFilter("au", e.target.value)} />
          </label>
          <label>
            Montant min (TTC)
            <input
              type="number"
              step="0.001"
              min="0"
              placeholder="0.000"
              value={filters.montantMin}
              onChange={(e) => updateFilter("montantMin", e.target.value)}
            />
          </label>
          <label>
            Montant max (TTC)
            <input
              type="number"
              step="0.001"
              min="0"
              placeholder="—"
              value={filters.montantMax}
              onChange={(e) => updateFilter("montantMax", e.target.value)}
            />
          </label>
          {activeFilterCount > 0 && (
            <button type="button" className="btn link" onClick={() => setFilters(EMPTY_FILTERS)}>
              Réinitialiser les filtres
            </button>
          )}
        </div>
      )}

      {status && (
        <p className={`status ${status.kind === "ok" ? "ok" : status.kind === "error" ? "error" : ""}`}>
          {status.text}
        </p>
      )}

      {filtered.length === 0 ? (
        <p className="subtitle">
          {query || clientFiltre || activeFilterCount > 0
            ? doc.aucunFiltre
            : doc.aucun}
        </p>
      ) : (
        groups.map((g) => {
          const isOpen = expandedYears.has(g.year);
          return (
            <div key={g.year} className="invoices-year-group">
              <button
                type="button"
                className="invoices-year-bar"
                onClick={() => toggleYear(g.year)}
                aria-expanded={isOpen}
              >
                <span className={`invoices-year-arrow ${isOpen ? "open" : ""}`}>&#9656;</span>
                <span className="invoices-year-label">{g.year}</span>
                <span className="invoices-year-count">
                  {g.rows.length} {doc.unite}
                  {g.rows.length > 1 && doc.unite !== "devis" ? "s" : ""}
                </span>
                <span className="invoices-year-total">{fmt(g.totalTtc)} DT</span>
              </button>

              {isOpen &&
                g.months.map((m) => {
                  const moisOuvert = expandedMonths.has(m.cle) || g.year === "Sans date";
                  const cochees = m.rows.filter((f) => f.comptable?.aEnvoyer).length;
                  const envoyees = m.rows.filter((f) => f.comptable?.envoyeLe).length;
                  return (
                    <div key={m.cle} className="invoices-month-group">
                      <div className="invoices-month-bar">
                        {doc.comptable && (
                          <input
                            type="checkbox"
                            className="coche-comptable"
                            title="Cocher tout le mois pour le comptable"
                            aria-label={`Cocher toutes les factures de ${m.label} pour le comptable`}
                            checked={cochees === m.rows.length}
                            ref={(el) => {
                              if (el) el.indeterminate = cochees > 0 && cochees < m.rows.length;
                            }}
                            onChange={(e) => cocherComptable(m.rows.map((f) => f.id), e.target.checked)}
                          />
                        )}
                        <button
                          type="button"
                          className="invoices-month-toggle"
                          onClick={() => toggleMonth(m.cle)}
                          aria-expanded={moisOuvert}
                        >
                          <span className={`invoices-year-arrow ${moisOuvert ? "open" : ""}`}>&#9656;</span>
                          <span className="invoices-month-label">{m.label}</span>
                          <span className="invoices-year-count">
                            {m.rows.length} {doc.unite}
                            {m.rows.length > 1 && doc.unite !== "devis" ? "s" : ""}
                            {doc.comptable && cochees > 0 ? ` · ${cochees} cochée${cochees > 1 ? "s" : ""}` : ""}
                            {doc.comptable && envoyees > 0 ? ` · ${envoyees} envoyée${envoyees > 1 ? "s" : ""}` : ""}
                          </span>
                          <span className="invoices-year-total">{fmt(m.totalTtc)} DT</span>
                        </button>
                      </div>

                      {moisOuvert && (
                        <div className="table-scroll">
                          <table className="invoices-table">
                            <thead>
                              <tr>
                                <th>N&deg;</th>
                                <th>Date</th>
                                <th>Client</th>
                                <th className="num">Total T.T.C</th>
                                <th></th>
                              </tr>
                            </thead>
                            <tbody>
                              {m.rows.map((f) => (
                                <tr key={f.id} className={doc.comptable && f.comptable?.aEnvoyer ? "row-cochee" : ""}>
                                  <td>
                                    {doc.comptable ? (
                                      <label className="coche-comptable-label" title="À envoyer au comptable">
                                        <input
                                          type="checkbox"
                                          className="coche-comptable"
                                          checked={!!f.comptable?.aEnvoyer}
                                          onChange={(e) => cocherComptable([f.id], e.target.checked)}
                                        />
                                        {f.numero}
                                      </label>
                                    ) : (
                                      f.numero
                                    )}
                                    {doc.comptable && f.comptable?.envoyeLe && (
                                      <span className="badge badge-envoyee" title="Déjà envoyée au comptable">
                                        Envoyée le {formatDateCourte(f.comptable.envoyeLe)}
                                      </span>
                                    )}
                                  </td>
                                  <td>{formatDate(f.date)}</td>
                                  <td>{nomClient(f.client)}</td>
                                  <td className="num">{fmt(f.totaux?.ttc)} DT</td>
                                  <td className="invoices-actions">
                                    <button
                                      type="button"
                                      className="btn secondary"
                                      onClick={() => handlePrint(f.id)}
                                      disabled={printingId === f.id}
                                    >
                                      {printingId === f.id ? "Impression..." : "Imprimer"}
                                    </button>
                                    <button type="button" className="btn secondary" onClick={() => handleOpenPdf(f.id)}>
                                      Revoir le PDF
                                    </button>
                                    <button type="button" className="btn secondary" onClick={() => onEdit?.(f.id)}>
                                      Modifier
                                    </button>
                                    {confirmDeleteId === f.id ? (
                                      <>
                                        <button type="button" className="btn link" onClick={() => handleDelete(f.id)}>
                                          Confirmer
                                        </button>
                                        <button
                                          type="button"
                                          className="btn secondary"
                                          onClick={() => setConfirmDeleteId(null)}
                                        >
                                          Annuler
                                        </button>
                                      </>
                                    ) : (
                                      <button
                                        type="button"
                                        className="btn icon"
                                        onClick={() => setConfirmDeleteId(f.id)}
                                        aria-label={doc.labelSupprimer}
                                      >
                                        &times;
                                      </button>
                                    )}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          );
        })
      )}

      {doc.comptable && (
        <ExportComptable resume={resumeComptable} onResume={setResumeComptable} onApresExport={refresh} />
      )}
    </div>
  );
}
