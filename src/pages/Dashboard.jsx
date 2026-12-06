import React, { useEffect, useMemo, useState } from "react";
import { nomClient } from "../utils/clientDisplay.js";
import Icon from "../components/Icon.jsx";
import { montantsAchat } from "../utils/retenueAchats.js";

// Couleurs de la charte (voir :root dans styles.css).
const NAVY = "#0f1f4b";
const NAVY_2 = "#1c3577";
const RED = "#d7192a";
const BAR_COLOR = NAVY_2;

function fmtMoney(n) {
  return `${(Number(n) || 0).toLocaleString("fr-FR", { minimumFractionDigits: 3, maximumFractionDigits: 3 })} DT`;
}

function fmtQty(n) {
  return (Number(n) || 0).toLocaleString("fr-FR", { maximumFractionDigits: 3 });
}

function fmtDate(d) {
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return d || "";
  return date.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" });
}

// Tous les calculs de mois se font en index entier (annee*12 + mois-0-indexe),
// jamais via toISOString() : le champ "date" des factures est une date locale
// sans heure ("2026-08-05"), et melanger ca avec un Date UTC serialise decale
// silencieusement le mois d'un cran des qu'on est dans un fuseau horaire
// autre que UTC (ex. Africa/Tunis, UTC+1).
function ymIndex(dateStr) {
  const m = /^(\d{4})-(\d{2})/.exec(dateStr || "");
  return m ? Number(m[1]) * 12 + (Number(m[2]) - 1) : null;
}

function ymLabel(idx) {
  const year = Math.floor(idx / 12);
  const month = idx % 12;
  const label = new Date(year, month, 1).toLocaleDateString("fr-FR", { month: "short", year: "2-digit" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

// Valeur courte pour les graduations ("12,5k").
function fmtCourt(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString("fr-FR", { maximumFractionDigits: 1 })}k`;
  return v.toLocaleString("fr-FR", { maximumFractionDigits: 0 });
}

function cheminLigne(points) {
  return points.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
}

// Courbe d'evolution sur l'annee (12 mois) : chiffre d'affaires (aire bleu
// marine) et TVA collectee (ligne rouge), comme le visuel de reference.
function EvolutionChart({ months, libelle }) {
  const [hover, setHover] = useState(null);
  const W = 720;
  const H = 250;
  const pad = { left: 46, right: 30, top: 16, bottom: 30 };
  const plotW = W - pad.left - pad.right;
  const plotH = H - pad.top - pad.bottom;
  const max = Math.max(1, ...months.map((m) => Math.max(m.value, m.tva)));
  // Graduation "ronde" au-dessus du max (1, 2, 2.5 ou 5 x 10^n).
  const brut = max / 4;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * puissance).find((v) => v >= brut) || brut;
  const haut = pas * 4;
  const x = (i) => pad.left + (months.length <= 1 ? plotW / 2 : (i * plotW) / (months.length - 1));
  const y = (v) => pad.top + plotH - (v / haut) * plotH;
  const pts = months.map((m, i) => ({ x: x(i), y: y(m.value) }));
  const ptsTva = months.map((m, i) => ({ x: x(i), y: y(m.tva) }));
  const aire = `${cheminLigne(pts)} L${x(months.length - 1)},${pad.top + plotH} L${x(0)},${pad.top + plotH} Z`;

  return (
    <div className="dash-chart">
      <div className="dash-legend">
        <span><i style={{ background: NAVY }} /> {libelle}</span>
        <span><i style={{ background: RED }} /> TVA collectée</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Évolution du chiffre d'affaires par mois">
        <defs>
          <linearGradient id="dashAire" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={NAVY_2} stopOpacity="0.32" />
            <stop offset="100%" stopColor={NAVY_2} stopOpacity="0.02" />
          </linearGradient>
          <linearGradient id="dashAireTva" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={RED} stopOpacity="0.18" />
            <stop offset="100%" stopColor={RED} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 1, 2, 3, 4].map((k) => (
          <g key={k}>
            <line x1={pad.left} x2={W - pad.right} y1={y(k * pas)} y2={y(k * pas)} stroke="#e6eaf3" strokeWidth="1" />
            <text x={pad.left - 8} y={y(k * pas) + 4} textAnchor="end" fontSize="11" fill="#69718a">
              {fmtCourt(k * pas)}
            </text>
          </g>
        ))}
        <path d={aire} fill="url(#dashAire)" />
        <path
          d={`${cheminLigne(ptsTva)} L${x(months.length - 1)},${pad.top + plotH} L${x(0)},${pad.top + plotH} Z`}
          fill="url(#dashAireTva)"
        />
        <path d={cheminLigne(pts)} fill="none" stroke={NAVY} strokeWidth="2.6" strokeLinejoin="round" />
        <path d={cheminLigne(ptsTva)} fill="none" stroke={RED} strokeWidth="2.2" strokeLinejoin="round" />
        {months.map((m, i) => (
          <g key={`${m.label}-${i}`}>
            <text x={x(i)} y={H - 8} textAnchor="middle" fontSize="11" fill="#69718a">
              {m.label}
            </text>
            <circle cx={x(i)} cy={y(m.value)} r={hover === i ? 6 : 4} fill={NAVY} stroke="#fff" strokeWidth="2" />
            <circle cx={x(i)} cy={y(m.tva)} r={hover === i ? 5 : 3.5} fill={RED} stroke="#fff" strokeWidth="2" />
            <rect
              x={x(i) - plotW / Math.max(months.length - 1, 1) / 2}
              y={pad.top}
              width={plotW / Math.max(months.length - 1, 1)}
              height={plotH}
              fill="transparent"
              onPointerEnter={() => setHover(i)}
              onPointerLeave={() => setHover((h) => (h === i ? null : h))}
            >
              <title>{`${m.label} : ${fmtMoney(m.value)} — TVA ${fmtMoney(m.tva)}`}</title>
            </rect>
          </g>
        ))}
        {hover !== null && (
          <g pointerEvents="none">
            <line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + plotH} stroke="#c5cee3" strokeDasharray="4 4" />
          </g>
        )}
      </svg>
      {hover !== null && (
        <div className="dash-chart-tip">
          <b>{months[hover].label}</b> · {libelle} : {fmtMoney(months[hover].value)} · TVA : {fmtMoney(months[hover].tva)}
        </div>
      )}
    </div>
  );
}

// Mini-courbe decorative des cartes du haut (12 mois de l'annee choisie).
function Sparkline({ values, color }) {
  const W = 120;
  const H = 38;
  const max = Math.max(1, ...values);
  const pts = values.map((v, i) => ({
    x: values.length <= 1 ? W / 2 : (i * W) / (values.length - 1),
    y: H - 3 - (v / max) * (H - 8),
  }));
  const id = `spark-${color.replace("#", "")}`;
  return (
    <svg className="kpi-spark" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${cheminLigne(pts)} L${W},${H} L0,${H} Z`} fill={`url(#${id})`} />
      <path d={cheminLigne(pts)} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  );
}

function KpiCard({ icon, couleur, value, label, sub, delta, spark }) {
  return (
    <div className="kpi-card">
      <div className="kpi-icon" style={{ background: couleur }}>
        <Icon name={icon} size={24} />
      </div>
      <div className="kpi-body">
        <div className="kpi-value">{value}</div>
        <div className="kpi-label">{label}</div>
        {sub && <div className="kpi-sub">{sub}</div>}
        {delta !== null && delta !== undefined && (
          <div className={`kpi-delta ${delta >= 0 ? "up" : "down"}`} title="Ce mois-ci par rapport au mois précédent">
            {delta >= 0 ? "↑" : "↓"} {Math.abs(delta).toFixed(0)}% vs mois précédent
          </div>
        )}
      </div>
      {spark && <Sparkline values={spark} color={couleur} />}
    </div>
  );
}

// Carte avec bandeau de titre bleu marine (icone + titre + actions a droite).
function DashCard({ icon, titre, actions, children, className = "" }) {
  return (
    <div className={`dash-card ${className}`.trim()}>
      <div className="dash-card-head">
        <Icon name={icon} size={19} />
        <h2>{titre}</h2>
        {actions && <div className="dash-card-actions">{actions}</div>}
      </div>
      <div className="dash-card-body">{children}</div>
    </div>
  );
}

function HorizontalBars({ data, formatValue, couleur = BAR_COLOR }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="hbar-chart">
      {data.map((d, i) => {
        const pct = max > 0 && d.value > 0 ? Math.max((d.value / max) * 100, 3) : 0;
        return (
          <div
            key={d.label}
            className="hbar-row"
            tabIndex={0}
            title={`${d.label} : ${formatValue(d.value)}`}
            onPointerEnter={() => setHover(i)}
            onPointerLeave={() => setHover((h) => (h === i ? null : h))}
            onFocus={() => setHover(i)}
            onBlur={() => setHover((h) => (h === i ? null : h))}
          >
            <span className="hbar-label">{d.label}</span>
            <div className="hbar-track">
              <div
                className="hbar-fill"
                style={{
                  width: `${pct}%`,
                  background: `linear-gradient(90deg, ${couleur}cc, ${couleur})`,
                  opacity: hover === null || hover === i ? 1 : 0.7,
                }}
              />
            </div>
            <span className="hbar-value">{formatValue(d.value)}</span>
          </div>
        );
      })}
    </div>
  );
}

// Rappel de sauvegarde (toutes entreprises confondues — voir Sauvegarde.jsx) :
// un simple export ZIP manuel est facile à oublier, donc un petit rappel
// visible dès l'ouverture du tableau de bord, qui se colore à mesure que ça
// date (mêmes seuils que les relances de paiement : ≤14j vert, 15-30j
// orange, au-delà ou jamais fait rouge).
function BackupReminderCard({ backupInfo, onExport, exporting, onGoToSauvegarde, backupMsg }) {
  const lastAt = backupInfo?.lastExportAt || null;
  const daysSince = lastAt ? Math.floor((Date.now() - new Date(lastAt).getTime()) / 86400000) : null;
  let cls;
  let message;
  if (daysSince === null) {
    cls = "aging-severe";
    message = "Aucune sauvegarde n'a encore été faite sur ce poste.";
  } else if (daysSince <= 14) {
    cls = "aging-low";
    message = `Dernière sauvegarde il y a ${daysSince} jour${daysSince > 1 ? "s" : ""}.`;
  } else if (daysSince <= 30) {
    cls = "aging-medium";
    message = `Dernière sauvegarde il y a ${daysSince} jours — ça commence à dater.`;
  } else {
    cls = "aging-severe";
    message = `Dernière sauvegarde il y a ${daysSince} jours — pensez à en refaire une.`;
  }
  return (
    <div className="card backup-reminder-card">
      <div className="dashboard-card-header">
        <div className="backup-reminder-info">
          <span className={`backup-reminder-icon ${cls}`}>
            <Icon name="bouclier" size={20} />
          </span>
          <span className="backup-reminder-text">{message}</span>
        </div>
        <div className="payments-folder-actions">
          <button type="button" className="btn primary" onClick={onExport} disabled={exporting}>
            {exporting ? "Export..." : "Sauvegarder maintenant"}
          </button>
          <button type="button" className="btn secondary" onClick={onGoToSauvegarde}>
            Gérer
          </button>
        </div>
      </div>
      {backupMsg && (
        <p className={`status ${backupMsg.kind === "error" ? "error" : "ok"}`}>{backupMsg.text}</p>
      )}
    </div>
  );
}

export default function Dashboard({
  onNewInvoice,
  onNewBonLivraison,
  onGoToClients,
  onGoToInvoices,
  onGoToPaiements,
  onGoToSauvegarde,
}) {
  const [invoices, setInvoices] = useState([]);
  const [articles, setArticles] = useState([]);
  const [loading, setLoading] = useState(true);
  const [paiements, setPaiements] = useState(null);
  // Achats (factures fournisseurs) de l'entreprise active, pour la TVA
  // deductible (voir tvaAchats plus bas) - demande du 6/12/2026.
  const [achats, setAchats] = useState([]);
  const [entrepriseId, setEntrepriseId] = useState(null);
  const [backupInfo, setBackupInfo] = useState(null);
  const [backupExporting, setBackupExporting] = useState(false);
  const [backupMsg, setBackupMsg] = useState(null);
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  // HT ou TTC pour le graphique d'evolution uniquement (les autres cartes
  // monetaires du tableau de bord sont toutes en TTC, voir stats ci-dessous).
  const [evolutionMode, setEvolutionMode] = useState("ttc");
  // "Top clients" replie (top 5, comportement d'origine) ou deplie (tous les
  // clients au-dessus de 10 000 DT TTC, voir stats.clientsAbove10000).
  const [clientsExpanded, setClientsExpanded] = useState(false);

  // Annees proposees dans le selecteur : celles qui ont au moins une
  // facture, plus l'annee civile en cours (meme vide, ex. le 1er janvier,
  // pour qu'on puisse quand meme la voir/la selectionner).
  const availableYears = useMemo(() => {
    const years = new Set(
      invoices
        .map((f) => Number((f.date || "").slice(0, 4)))
        .filter((y) => Number.isFinite(y) && y > 0)
    );
    years.add(new Date().getFullYear());
    return [...years].sort((a, b) => b - a);
  }, [invoices]);

  const yearInvoices = useMemo(
    () => invoices.filter((f) => Number((f.date || "").slice(0, 4)) === selectedYear),
    [invoices, selectedYear]
  );

  useEffect(() => {
    window.api
      .listInvoices()
      .then((list) => {
        setInvoices(list);
        setLoading(false);
      })
      .catch(() => setLoading(false));
    window.api
      .listArticles()
      .then(setArticles)
      .catch(() => setArticles([]));
    window.api
      .scanPayments()
      .then((res) => setPaiements(res?.ok ? res : null))
      .catch(() => setPaiements(null));
    window.api
      .getLastBackupInfo()
      .then(setBackupInfo)
      .catch(() => setBackupInfo(null));
    window.api
      .listAchats()
      .then(setAchats)
      .catch(() => setAchats([]));
    window.api
      .getActiveCompany()
      .then((c) => setEntrepriseId(c?.id || null))
      .catch(() => setEntrepriseId(null));
  }, []);

  // TVA deductible par mois de l'annee choisie : TVA des achats saisis dans
  // l'onglet Achats pour l'entreprise active (meme ventilation HT/TVA que
  // l'ecran Achats et l'export TEJ, voir utils/retenueAchats.js). Les achats
  // sans entreprise renseignee ne sont comptes nulle part (signales a part).
  const tvaAchats = useMemo(() => {
    const parMois = new Map();
    let sansEntreprise = 0;
    for (const a of achats) {
      if (Number((a.date || "").slice(0, 4)) !== selectedYear) continue;
      if (!a.entrepriseId) {
        sansEntreprise += 1;
        continue;
      }
      if (a.entrepriseId !== entrepriseId) continue;
      const idx = ymIndex(a.date);
      if (idx === null) continue;
      parMois.set(idx, (parMois.get(idx) || 0) + montantsAchat(a).tvaM);
    }
    return { parMois, sansEntreprise };
  }, [achats, entrepriseId, selectedYear]);

  // Catalogue actuel indexe par code (en minuscules) : meme logique que
  // Productions.jsx, pour retrouver le nom par defaut a jour d'un article a
  // partir de son code, meme si telle ou telle facture porte un libelle
  // retouche.
  const articleByCode = useMemo(() => {
    const map = new Map();
    for (const a of articles) {
      const code = (a.code || "").trim().toLowerCase();
      if (code) map.set(code, a);
    }
    return map;
  }, [articles]);

  // Sauvegarde complète (toutes entreprises) en un clic depuis le tableau de
  // bord — même action que l'onglet Sauvegarde (voir Sauvegarde.jsx).
  async function handleQuickExport() {
    setBackupExporting(true);
    setBackupMsg(null);
    try {
      const res = await window.api.exportBackup();
      if (res.canceled) return;
      if (!res.ok) {
        setBackupMsg({ kind: "error", text: `Échec de l'export : ${res.error}` });
        return;
      }
      setBackupMsg({ kind: "ok", text: `Sauvegarde créée : ${res.path}` });
      window.api.getLastBackupInfo().then(setBackupInfo).catch(() => {});
    } finally {
      setBackupExporting(false);
    }
  }

  const stats = useMemo(() => {
    const monthTotals = new Map();
    const monthTotalsTva = new Map();
    const monthTotalsTtc = new Map();
    let totalHT = 0;
    let totalTTC = 0;
    let totalTVA = 0;
    const clientTotals = new Map();
    const productTotals = new Map();
    const monthCounts = new Map();
    const monthClients = new Map();

    // Tout ce qui suit est scope a l'annee choisie dans le selecteur
    // (yearInvoices), pas a l'historique complet : CA/TVA de l'annee,
    // graphique mensuel de janvier a decembre de cette annee-la, top
    // clients/articles de cette annee-la.
    for (const f of yearInvoices) {
      const ht = f.totaux?.ht || 0;
      const tva = f.totaux?.tva || 0;
      const ttc = f.totaux?.ttc || 0;
      totalHT += ht;
      totalTTC += ttc;
      totalTVA += tva;

      const idx = ymIndex(f.date);
      if (idx !== null) {
        monthTotals.set(idx, (monthTotals.get(idx) || 0) + ht);
        monthTotalsTva.set(idx, (monthTotalsTva.get(idx) || 0) + tva);
        monthTotalsTtc.set(idx, (monthTotalsTtc.get(idx) || 0) + ttc);
        monthCounts.set(idx, (monthCounts.get(idx) || 0) + 1);
      }

      const client = nomClient(f.client).trim();
      if (client) clientTotals.set(client, (clientTotals.get(client) || 0) + ttc);
      if (client && idx !== null) {
        if (!monthClients.has(idx)) monthClients.set(idx, new Set());
        monthClients.get(idx).add(client.toLowerCase());
      }

      // Regroupe par CODE article (comme Productions.jsx), pas par
      // designation : la designation d'une ligne de facture est librement
      // retouchee facture par facture (voir NewInvoice.jsx), donc deux
      // factures du meme article avec un libelle legerement different
      // comptaient avant comme deux entrees separees dans ce top 5. Secours
      // sur la designation pour les anciennes lignes sans code.
      for (const l of f.lignes || []) {
        const code = (l.code || "").trim();
        const designationLigne = (l.designation || "").trim();
        if (!code && !designationLigne) continue;
        const qty = Number(l.quantite) || 0;
        const key = code ? `code:${code.toLowerCase()}` : `nom:${designationLigne.toLowerCase()}`;
        const existing = productTotals.get(key);
        if (existing) {
          existing.quantite += qty;
        } else {
          const catalogue = code ? articleByCode.get(code.toLowerCase()) : null;
          productTotals.set(key, {
            designation: catalogue ? catalogue.designation : designationLigne,
            quantite: qty,
          });
        }
      }
    }

    // Les 12 mois de l'annee choisie, janvier a decembre, toujours complets
    // (barres a zero pour un mois sans facture) : colle au calendrier de
    // l'annee selectionnee plutot qu'a une fenetre glissante de 12 mois.
    const yearStartIdx = selectedYear * 12;
    const months = [];
    const moisTva = [];
    for (let idx = yearStartIdx; idx < yearStartIdx + 12; idx++) {
      months.push({
        label: ymLabel(idx),
        ht: monthTotals.get(idx) || 0,
        ttc: monthTotalsTtc.get(idx) || 0,
        tva: monthTotalsTva.get(idx) || 0,
        nb: monthCounts.get(idx) || 0,
        clients: monthClients.get(idx)?.size || 0,
      });
      moisTva.push({
        idx,
        label: ymLabel(idx),
        ht: monthTotals.get(idx) || 0,
        tva: monthTotalsTva.get(idx) || 0,
        ttc: monthTotalsTtc.get(idx) || 0,
      });
    }

    // "Ce mois-ci" / "mois precedent" n'ont de sens que pour l'annee civile
    // en cours. On les recalcule a partir de TOUTES les factures (pas
    // seulement yearInvoices) pour que janvier compare correctement au
    // decembre de l'annee precedente, sans faux zero du a la coupure
    // d'annee.
    const now = new Date();
    const nowIdx = now.getFullYear() * 12 + now.getMonth();
    const estAnneeEnCours = selectedYear === now.getFullYear();

    let thisMonthHT = null;
    let prevMonthHT = null;
    let thisMonthTTC = null;
    let prevMonthTTC = null;
    let thisMonthTVA = null;
    let thisMonthCount = null;
    let delta = null;
    if (estAnneeEnCours) {
      thisMonthHT = 0;
      prevMonthHT = 0;
      thisMonthTTC = 0;
      prevMonthTTC = 0;
      thisMonthTVA = 0;
      thisMonthCount = 0;
      for (const f of invoices) {
        const idx = ymIndex(f.date);
        if (idx === nowIdx) {
          thisMonthCount += 1;
          thisMonthHT += f.totaux?.ht || 0;
          thisMonthTTC += f.totaux?.ttc || 0;
          thisMonthTVA += f.totaux?.tva || 0;
        } else if (idx === nowIdx - 1) {
          prevMonthHT += f.totaux?.ht || 0;
          prevMonthTTC += f.totaux?.ttc || 0;
        }
      }
      // Base TTC (pas HT) : coherent avec le reste du tableau de bord, qui
      // affiche desormais le TTC en grandeur principale partout.
      delta = prevMonthTTC > 0 ? ((thisMonthTTC - prevMonthTTC) / prevMonthTTC) * 100 : null;
    }

    const clientsTriesParMontant = [...clientTotals.entries()]
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);

    const topClients = clientsTriesParMontant.slice(0, 5);

    // Vue "depliee" de la carte Top clients (voir clientsExpanded) : top 10
    // au lieu du top 5.
    const top10Clients = clientsTriesParMontant.slice(0, 10);

    const topProducts = [...productTotals.values()]
      .map((p) => ({ label: p.designation, value: p.quantite }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5);

    return {
      nbClients: clientTotals.size,
      thisMonthCount,
      totalHT,
      totalTTC,
      totalTVA,
      thisMonthTVA,
      months,
      moisTva,
      thisMonthHT,
      prevMonthHT,
      thisMonthTTC,
      prevMonthTTC,
      delta,
      topClients,
      top10Clients,
      topProducts,
      estAnneeEnCours,
    };
  }, [invoices, yearInvoices, selectedYear, articleByCode]);

  // Donnees du graphique d'evolution selon le mode choisi dans le selecteur
  // HT/TTC (stats.months garde toujours les deux, voir ci-dessus).
  const evolutionMonths = useMemo(
    () => stats.months.map((m) => ({ label: m.label, value: evolutionMode === "ttc" ? m.ttc : m.ht, tva: m.tva })),
    [stats.months, evolutionMode]
  );

  // "Suivi des paiements" du tableau de bord, scope a l'annee choisie : on
  // reutilise les lignes deja rapprochees par scanPayments() (meme appel,
  // non filtre) et on ne refait que la somme, sur les factures EMISES
  // cette annee-la (base facturation : une facture de decembre payee en
  // janvier compte dans l'annee de la facture, pas celle de l'encaissement
  // — coherent avec "Reste a encaisser", qui n'a de date que celle de la
  // facture). L'onglet Paiements, lui, reste cumulatif et n'a pas ce
  // filtre.
  const paiementsAnnee = useMemo(() => {
    if (!paiements) return null;
    const rows = paiements.rows.filter((r) => Number((r.date || "").slice(0, 4)) === selectedYear);
    const totalEncaisse = rows.reduce((s, r) => s + (typeof r.montantRecu === "number" ? r.montantRecu : 0), 0);
    const resteAEncaisser = rows
      .filter((r) => r.statut === "Non payée")
      .reduce((s, r) => s + (r.montantTtc || 0), 0);
    const nbAVerifier = rows.filter((r) => r.peutVerifier).length;
    return {
      totalEncaisse: Math.round(totalEncaisse * 1000) / 1000,
      resteAEncaisser: Math.round(resteAEncaisser * 1000) / 1000,
      nbAVerifier,
    };
  }, [paiements, selectedYear]);

  if (loading) return <div className="page">Chargement...</div>;

  const actionsRapides = (
    <div className="quick-actions">
      <button type="button" className="btn primary" onClick={() => onNewInvoice?.()}>
        <Icon name="plus" size={17} /> Nouvelle facture
      </button>
      <button type="button" className="btn secondary" onClick={() => onNewBonLivraison?.()}>
        <Icon name="livraison" size={17} /> Nouveau bon de livraison
      </button>
      <span className="quick-actions-sep" />
      <button type="button" className="btn secondary" onClick={() => onGoToClients?.()}>
        <Icon name="clients" size={17} /> Clients
      </button>
      <button type="button" className="btn secondary" onClick={() => onGoToPaiements?.()}>
        <Icon name="paiements" size={17} /> Paiements
      </button>
      <button type="button" className="btn secondary" onClick={() => onGoToSauvegarde?.()}>
        <Icon name="sauvegarde" size={17} /> Sauvegarde
      </button>
    </div>
  );

  if (invoices.length === 0) {
    return (
      <div className="page page-xwide">
        <h1>Tableau de bord</h1>
        <p className="subtitle">Aucune facture enregistree pour le moment pour cette entreprise.</p>
        {actionsRapides}
        <BackupReminderCard
          backupInfo={backupInfo}
          onExport={handleQuickExport}
          exporting={backupExporting}
          onGoToSauvegarde={onGoToSauvegarde}
          backupMsg={backupMsg}
        />
      </div>
    );
  }

  const recent = yearInvoices.slice(0, 6);
  const moisTvaComplet = stats.moisTva.map((m) => {
    const deductible = (tvaAchats.parMois.get(m.idx) || 0) / 1000;
    return { ...m, deductible, aPayer: m.tva - deductible };
  });
  const totalDeductible = moisTvaComplet.reduce((s, m) => s + m.deductible, 0);
  const totalAPayer = stats.totalTVA - totalDeductible;
  const moisCourant = stats.estAnneeEnCours
    ? moisTvaComplet.find((m) => m.idx === new Date().getFullYear() * 12 + new Date().getMonth())
    : null;
  // Solde de TVA : a payer s'il est positif, credit de TVA s'il est negatif.
  const fmtSolde = (v) => (v < 0 ? `Crédit ${fmtMoney(-v)}` : fmtMoney(v));
  const sparkTtc = stats.months.map((m) => m.ttc);

  return (
    <div className="page page-xwide dashboard">
      <h1>Tableau de bord</h1>
      <div className="dash-toolbar">
        <p className="subtitle">Vue d&apos;ensemble de l&apos;entreprise active.</p>
        <label className="dashboard-year-select inline">
          <Icon name="calendrier" size={16} />
          Année
          <select value={selectedYear} onChange={(e) => setSelectedYear(Number(e.target.value))}>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>
        </label>
      </div>

      {yearInvoices.length === 0 ? (
        <>
          <p className="subtitle">Aucune facture pour l&apos;année {selectedYear}.</p>
          {actionsRapides}
        </>
      ) : (
        <>
          <div className="kpi-grid">
            <KpiCard
              icon="facture"
              couleur={NAVY}
              value={fmtQty(yearInvoices.length)}
              label={`Factures ${selectedYear}`}
              sub={stats.estAnneeEnCours ? `${fmtQty(stats.thisMonthCount)} ce mois-ci` : null}
              spark={stats.months.map((m) => m.nb)}
            />
            <KpiCard
              icon="clients"
              couleur={RED}
              value={fmtQty(stats.nbClients)}
              label="Clients facturés"
              sub={`en ${selectedYear}`}
              spark={stats.months.map((m) => m.clients)}
            />
            <KpiCard
              icon="chart"
              couleur={NAVY}
              value={fmtMoney(stats.totalTTC)}
              label={`Chiffre d'affaires TTC ${selectedYear}`}
              sub={`HT : ${fmtMoney(stats.totalHT)}`}
              delta={stats.delta}
              spark={sparkTtc}
            />
            {paiementsAnnee ? (
              <KpiCard
                icon="portefeuille"
                couleur={RED}
                value={fmtMoney(paiementsAnnee.resteAEncaisser)}
                label="Reste à encaisser"
                sub={`Encaissé : ${fmtMoney(paiementsAnnee.totalEncaisse)}`}
              />
            ) : (
              <KpiCard
                icon="argent"
                couleur={RED}
                value={fmtMoney(stats.estAnneeEnCours ? stats.thisMonthTTC : stats.totalTVA)}
                label={stats.estAnneeEnCours ? "Ce mois-ci (TTC)" : `TVA collectée ${selectedYear}`}
              />
            )}
          </div>

          <div className="dash-grid-main">
            <DashCard
              icon="chart"
              titre={`Ventes & activité — ${selectedYear}`}
              actions={
                <div className="seg">
                  <button
                    type="button"
                    className={evolutionMode === "ttc" ? "active" : ""}
                    onClick={() => setEvolutionMode("ttc")}
                  >
                    TTC
                  </button>
                  <button
                    type="button"
                    className={evolutionMode === "ht" ? "active" : ""}
                    onClick={() => setEvolutionMode("ht")}
                  >
                    HT
                  </button>
                </div>
              }
            >
              <EvolutionChart
                months={evolutionMonths}
                libelle={evolutionMode === "ttc" ? "Chiffre d'affaires TTC" : "Chiffre d'affaires HT"}
              />
            </DashCard>

            <DashCard
              icon="horloge"
              titre="Dernières factures"
              actions={
                <button type="button" className="dash-link" onClick={() => onGoToInvoices?.()}>
                  Voir tout →
                </button>
              }
            >
              <ul className="recent-list">
                {recent.map((f) => (
                  <li key={f.id}>
                    <span className="recent-icon">
                      <Icon name="facture" size={16} />
                    </span>
                    <span className="recent-main">
                      <span className="recent-client" dir="auto">
                        {nomClient(f.client) || "—"}
                      </span>
                      <span className="recent-meta">
                        N° {f.numero} · {fmtDate(f.date)}
                      </span>
                    </span>
                    <span className="recent-amount">{fmtMoney(f.totaux?.ttc)}</span>
                  </li>
                ))}
              </ul>
            </DashCard>
          </div>

          <div className="dash-grid-2">
            <DashCard
              icon="trophee"
              titre={clientsExpanded ? `Top 10 clients (TTC) — ${selectedYear}` : `Top clients (TTC) — ${selectedYear}`}
              actions={
                <button type="button" className="dash-link" onClick={() => setClientsExpanded((v) => !v)}>
                  {clientsExpanded ? "Réduire" : "Voir plus →"}
                </button>
              }
            >
              {(clientsExpanded ? stats.top10Clients : stats.topClients).length ? (
                <HorizontalBars
                  data={clientsExpanded ? stats.top10Clients : stats.topClients}
                  formatValue={fmtMoney}
                />
              ) : (
                <p className="subtitle">Aucune donnee.</p>
              )}
            </DashCard>
            <DashCard icon="etiquette" titre={`Articles les plus vendus — ${selectedYear}`}>
              {stats.topProducts.length ? (
                <HorizontalBars data={stats.topProducts} formatValue={fmtQty} couleur={RED} />
              ) : (
                <p className="subtitle">Aucune donnee.</p>
              )}
            </DashCard>
          </div>

          <div className="dash-grid-2">
            {paiementsAnnee && (
              <DashCard
                icon="paiements"
                titre={`Suivi des paiements (BIAT) — ${selectedYear}`}
                actions={
                  <button type="button" className="dash-link" onClick={() => onGoToPaiements?.()}>
                    Voir les paiements →
                  </button>
                }
              >
                <div className="mini-stats">
                  <div className="mini-stat ok">
                    <span>Total encaissé</span>
                    <b>{fmtMoney(paiementsAnnee.totalEncaisse)}</b>
                  </div>
                  <div className="mini-stat bad">
                    <span>Reste à encaisser</span>
                    <b>{fmtMoney(paiementsAnnee.resteAEncaisser)}</b>
                  </div>
                  <div className="mini-stat warn">
                    <span>Factures à vérifier</span>
                    <b>{fmtQty(paiementsAnnee.nbAVerifier)}</b>
                  </div>
                </div>
              </DashCard>
            )}
            <DashCard icon="recu" titre={`TVA à payer (estimation) — ${selectedYear}`}>
              <div className="mini-stats">
                <div className="mini-stat">
                  <span>TVA collectée (ventes)</span>
                  <b>{fmtMoney(stats.totalTVA)}</b>
                </div>
                <div className="mini-stat ok">
                  <span>TVA déductible (achats)</span>
                  <b>{fmtMoney(totalDeductible)}</b>
                </div>
                <div className={`mini-stat ${totalAPayer < 0 ? "ok" : "bad"}`}>
                  <span>{totalAPayer < 0 ? "Crédit de TVA" : "TVA à payer"}</span>
                  <b>{fmtMoney(Math.abs(totalAPayer))}</b>
                </div>
              </div>
              {moisCourant && (
                <p className="payments-folder-hint">
                  Ce mois-ci : collectée {fmtMoney(moisCourant.tva)} − déductible {fmtMoney(moisCourant.deductible)} ={" "}
                  <b>{fmtSolde(moisCourant.aPayer)}</b>
                </p>
              )}
              {tvaAchats.sansEntreprise > 0 && (
                <p className="payments-folder-hint">
                  {tvaAchats.sansEntreprise} achat(s) de {selectedYear} sans entreprise renseignée ne sont pas comptés
                  (onglet Achats, « Modifier »).
                </p>
              )}
            </DashCard>
          </div>

          <DashCard icon="recu" titre={`Détail mensuel — chiffre d'affaires et TVA — ${selectedYear}`}>
            <div className="table-scroll">
              <table className="invoices-table flat">
                <thead>
                  <tr>
                    <th>Mois</th>
                    <th className="num">Chiffre d&apos;affaires HT</th>
                    <th className="num">Total TTC</th>
                    <th className="num">TVA collectée</th>
                    <th className="num">TVA déductible</th>
                    <th className="num">TVA à payer</th>
                  </tr>
                </thead>
                <tbody>
                  {[...moisTvaComplet].reverse().map((m) => (
                    <tr key={m.idx}>
                      <td>{m.label}</td>
                      <td className="num">{fmtMoney(m.ht)}</td>
                      <td className="num">{fmtMoney(m.ttc)}</td>
                      <td className="num">{fmtMoney(m.tva)}</td>
                      <td className="num">{fmtMoney(m.deductible)}</td>
                      <td className="num" style={{ fontWeight: 700, color: m.aPayer < 0 ? "var(--ok)" : "var(--navy)" }}>
                        {fmtSolde(m.aPayer)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="payments-folder-hint">
              Pense-bête pour la déclaration mensuelle de TVA : TVA collectée sur les factures émises dans le mois,
              moins la TVA des achats saisis dans l&apos;onglet Achats pour cette entreprise. Estimation seulement :
              ne tient pas compte d&apos;un crédit de TVA reporté du mois précédent, ni des achats non saisis — le
              montant déclaré reste celui validé par le comptable.
            </p>
          </DashCard>

          {actionsRapides}
        </>
      )}

      <BackupReminderCard
        backupInfo={backupInfo}
        onExport={handleQuickExport}
        exporting={backupExporting}
        onGoToSauvegarde={onGoToSauvegarde}
        backupMsg={backupMsg}
      />
    </div>
  );
}
