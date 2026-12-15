import React, { useCallback, useEffect, useRef, useState } from "react";
import AppLock from "./components/AppLock.jsx";
import Icon from "./components/Icon.jsx";
import Settings from "./pages/Settings.jsx";
import NewInvoice from "./pages/NewInvoice.jsx";
import InvoicesList from "./pages/InvoicesList.jsx";
import NewBonLivraison from "./pages/NewBonLivraison.jsx";
import BonsLivraison from "./pages/BonsLivraison.jsx";
import Productions from "./pages/Productions.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import Paiements from "./pages/Paiements.jsx";
import Sauvegarde from "./pages/Sauvegarde.jsx";
import Clients from "./pages/Clients.jsx";
import Stock from "./pages/Stock.jsx";
import Achats from "./pages/Achats.jsx";
import Fournisseurs from "./pages/Fournisseurs.jsx";

const TABS = [
  { id: "dashboard", label: "Tableau de bord", icon: "dashboard" },
  { id: "clients", label: "Clients", icon: "clients" },
  { id: "invoices", label: "Factures", icon: "facture" },
  { id: "devisListe", label: "Devis", icon: "devis" },
  { id: "bonsLivraison", label: "Bons de livraison", icon: "livraison" },
  { id: "stock", label: "Stock", icon: "stock" },
  { id: "achats", label: "Achats", icon: "achats" },
  { id: "fournisseurs", label: "Fournisseurs", icon: "fournisseurs" },
  { id: "productions", label: "Productions", icon: "productions" },
  { id: "paiements", label: "Paiements", icon: "paiements" },
  { id: "sauvegarde", label: "Sauvegarde", icon: "sauvegarde" },
];

// Profil de l'entreprise + taux de TVA : en bas de la barre laterale, a part
// des onglets de travail quotidien (demande du 6/12/2026).
const TAB_PARAMETRES = { id: "settings", label: "Paramètres", icon: "parametres" };

const ANNEE_COPYRIGHT = new Date().getFullYear();

function initiales(nom) {
  const mots = String(nom || "").trim().split(/\s+/).filter(Boolean);
  if (!mots.length) return "?";
  return (mots.length === 1 ? mots[0].slice(0, 2) : mots[0][0] + mots[1][0]).toUpperCase();
}

function LogoEntreprise({ company, className }) {
  if (company?.logo_data_url) {
    return <img className={className} src={company.logo_data_url} alt={company.company_name || "logo"} />;
  }
  return <span className={`${className} logo-initiales`}>{initiales(company?.company_name)}</span>;
}

// Choix de l'entreprise active, en haut a droite (remplace l'ancien menu
// deroulant de la barre laterale).
function SelecteurEntreprise({ companies, activeCompany, onChoisir, onAjouter }) {
  const [ouvert, setOuvert] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!ouvert) return undefined;
    function fermer(e) {
      if (ref.current && !ref.current.contains(e.target)) setOuvert(false);
    }
    function echap(e) {
      if (e.key === "Escape") setOuvert(false);
    }
    document.addEventListener("mousedown", fermer);
    document.addEventListener("keydown", echap);
    return () => {
      document.removeEventListener("mousedown", fermer);
      document.removeEventListener("keydown", echap);
    };
  }, [ouvert]);

  return (
    <div className="company-picker" ref={ref}>
      <button type="button" className="company-picker-btn" onClick={() => setOuvert((o) => !o)} aria-expanded={ouvert}>
        <LogoEntreprise company={activeCompany} className="company-picker-logo" />
        <span className="company-picker-text">
          <span className="company-picker-label">Entreprise active</span>
          <span className="company-picker-name">{activeCompany?.company_name?.trim() || "(Sans nom)"}</span>
        </span>
        <Icon name="chevronDown" size={16} />
      </button>
      {ouvert && (
        <ul className="company-picker-menu" role="menu">
          {companies.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                role="menuitem"
                className={c.id === activeCompany?.id ? "company-picker-item active" : "company-picker-item"}
                onClick={() => {
                  setOuvert(false);
                  if (c.id !== activeCompany?.id) onChoisir(c.id);
                }}
              >
                <LogoEntreprise company={c} className="company-picker-logo small" />
                <span>{c.company_name?.trim() || "(Sans nom)"}</span>
                {c.id === activeCompany?.id && <Icon name="check" size={16} className="company-picker-check" />}
              </button>
            </li>
          ))}
          <li>
            <button
              type="button"
              role="menuitem"
              className="company-picker-item add"
              onClick={() => {
                setOuvert(false);
                onAjouter();
              }}
            >
              <span className="company-picker-logo small logo-initiales">
                <Icon name="plus" size={14} />
              </span>
              <span>Ajouter une entreprise</span>
            </button>
          </li>
        </ul>
      )}
    </div>
  );
}

// Les formulaires "Nouvelle facture"/"Nouveau bon de livraison" ne sont plus
// des onglets a part entiere dans la barre laterale (voir TABS ci-dessus) -
// on y accede desormais via le bouton "+ Nouveau" sur Factures/Bons de
// livraison. On garde neanmoins l'onglet correspondant actif visuellement
// pendant qu'on y est, pour que l'utilisateur reste repere dans la barre.
const TAB_PARENT = { invoice: "invoices", bonLivraison: "bonsLivraison", devis: "devisListe" };

export default function App() {
  const [tab, setTab] = useState("dashboard");
  const [companies, setCompanies] = useState([]);
  const [activeCompany, setActiveCompanyState] = useState(null);
  const [editingInvoiceId, setEditingInvoiceId] = useState(null);
  const [editingBonLivraisonId, setEditingBonLivraisonId] = useState(null);
  const [editingDevisId, setEditingDevisId] = useState(null);
  // Brouillon de facture propose depuis l'onglet Bons de livraison
  // ("Creer la facture", voir BonsLivraison.jsx) : client + lignes fusionnees
  // + ids des bons d'origine (pour les marquer factures une fois la facture
  // generee, voir NewInvoice.jsx). Consomme une seule fois par NewInvoice
  // (onDraftConsumed le remet a null), pour qu'un onglet "Nouvelle facture"
  // ouvert normalement ensuite reparte bien d'un formulaire vide.
  const [invoiceDraft, setInvoiceDraft] = useState(null);
  // null = statut pas encore connu (ecran vide le temps de demander a
  // l'IPC) ; false = verrouille, en attente de la bonne saisie (voir
  // AppLock.jsx) ; true = deverrouille (ou aucun mot de passe configure sur
  // ce poste) - le reste de l'appli ne se monte qu'a ce moment-la, pour
  // qu'aucune donnee ne soit chargee avant.
  const [unlocked, setUnlocked] = useState(null);

  useEffect(() => {
    window.api.getLockStatus().then(({ hasPassword }) => setUnlocked(!hasPassword));
  }, []);

  const refresh = useCallback(async () => {
    const [list, active] = await Promise.all([
      window.api.listCompanies(),
      window.api.getActiveCompany(),
    ]);
    setCompanies(list);
    setActiveCompanyState(active);
  }, []);

  useEffect(() => {
    if (unlocked) refresh();
  }, [unlocked, refresh]);

  async function handleChoisirEntreprise(id) {
    await window.api.setActiveCompany(id);
    await refresh();
  }

  async function handleAjouterEntreprise() {
    await window.api.addCompany({});
    await refresh();
    setTab("settings");
  }

  // Titre affiche dans la barre du haut (les pages n'affichent plus le leur,
  // voir .main-body h1 dans styles.css).
  let titre = (TABS.find((t) => t.id === tab) || (tab === "settings" ? TAB_PARAMETRES : null))?.label || "";
  let iconeTitre = (TABS.find((t) => t.id === (TAB_PARENT[tab] || tab)) || TAB_PARAMETRES).icon;
  if (tab === "invoice") titre = editingInvoiceId ? "Modifier la facture" : "Nouvelle facture";
  if (tab === "bonLivraison") titre = editingBonLivraisonId ? "Modifier le bon de livraison" : "Nouveau bon de livraison";
  if (tab === "devis") titre = editingDevisId ? "Modifier le devis" : "Nouveau devis";

  function boutonOnglet(t) {
    const actif = t.id === tab || TAB_PARENT[tab] === t.id;
    return (
      <li key={t.id}>
        <button className={actif ? "nav-item active" : "nav-item"} onClick={() => setTab(t.id)}>
          <Icon name={t.icon} size={19} />
          <span>{t.label}</span>
        </button>
      </li>
    );
  }

  if (unlocked === null) return null;
  if (!unlocked) return <AppLock onUnlocked={() => setUnlocked(true)} />;

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="sidebar-brand">
          <LogoEntreprise company={activeCompany} className="sidebar-logo" />
        </div>

        <ul className="sidebar-nav">{TABS.map(boutonOnglet)}</ul>

        <div className="sidebar-bottom">
          <ul className="sidebar-nav">{boutonOnglet(TAB_PARAMETRES)}</ul>
          <svg className="sidebar-wave" viewBox="0 0 240 60" preserveAspectRatio="none" aria-hidden="true">
            <path d="M0 38 C 70 8, 150 58, 240 18 L240 60 L0 60 Z" fill="#d7192a" />
            <path d="M0 46 C 80 22, 150 64, 240 30 L240 60 L0 60 Z" fill="#ffffff" opacity="0.95" />
            <path d="M0 52 C 80 34, 160 66, 240 42 L240 60 L0 60 Z" fill="#0a1633" />
          </svg>
          <div className="sidebar-footer">&copy; {ANNEE_COPYRIGHT} Mohamed Bouzidi. Tous droits réservés.</div>
        </div>
      </nav>
      <div className="main">
      <header className="topbar">
        <div className="topbar-title">
          <span className="topbar-title-icon">
            <Icon name={iconeTitre} size={20} />
          </span>
          <span>{titre}</span>
        </div>
        <SelecteurEntreprise
          companies={companies}
          activeCompany={activeCompany}
          onChoisir={handleChoisirEntreprise}
          onAjouter={handleAjouterEntreprise}
        />
      </header>
      <main className="content main-body">
        {tab === "settings" && <Settings activeCompany={activeCompany} onSaved={refresh} />}
        {tab === "invoice" && (
          <NewInvoice
            key={`${activeCompany?.id}-${editingInvoiceId || "new"}`}
            editingId={editingInvoiceId}
            activeCompanyId={activeCompany?.id}
            initialDraft={invoiceDraft}
            onDraftConsumed={() => setInvoiceDraft(null)}
            onCancelEdit={() => {
              setEditingInvoiceId(null);
              setTab("invoices");
            }}
            onSaved={() => {
              if (editingInvoiceId) {
                setEditingInvoiceId(null);
                setTab("invoices");
              }
            }}
          />
        )}
        {tab === "invoices" && (
          <InvoicesList
            key={activeCompany?.id}
            onEdit={(id) => {
              setEditingInvoiceId(id);
              setTab("invoice");
            }}
            onNew={() => {
              setEditingInvoiceId(null);
              setInvoiceDraft(null);
              setTab("invoice");
            }}
          />
        )}
        {tab === "devisListe" && (
          <InvoicesList
            key={`devis-${activeCompany?.id}`}
            typeDocument="devis"
            onEdit={(id) => {
              setEditingDevisId(id);
              setTab("devis");
            }}
            onNew={() => {
              setEditingDevisId(null);
              setTab("devis");
            }}
          />
        )}
        {tab === "devis" && (
          <NewInvoice
            key={`devis-${activeCompany?.id}-${editingDevisId || "new"}`}
            typeDocument="devis"
            editingId={editingDevisId}
            activeCompanyId={activeCompany?.id}
            onCancelEdit={() => {
              setEditingDevisId(null);
              setTab("devisListe");
            }}
            onSaved={() => {
              if (editingDevisId) {
                setEditingDevisId(null);
                setTab("devisListe");
              }
            }}
          />
        )}
        {tab === "bonLivraison" && (
          <NewBonLivraison
            key={`${activeCompany?.id}-${editingBonLivraisonId || "new"}`}
            editingId={editingBonLivraisonId}
            activeCompanyId={activeCompany?.id}
            onCancelEdit={() => {
              setEditingBonLivraisonId(null);
              setTab("bonsLivraison");
            }}
            onSaved={() => {
              if (editingBonLivraisonId) {
                setEditingBonLivraisonId(null);
                setTab("bonsLivraison");
              }
            }}
          />
        )}
        {tab === "bonsLivraison" && (
          <BonsLivraison
            key={activeCompany?.id}
            onEdit={(id) => {
              setEditingBonLivraisonId(id);
              setTab("bonLivraison");
            }}
            onNew={() => {
              setEditingBonLivraisonId(null);
              setTab("bonLivraison");
            }}
            onCreerFacture={(draft) => {
              setInvoiceDraft(draft);
              setEditingInvoiceId(null);
              setTab("invoice");
            }}
          />
        )}
        {tab === "clients" && <Clients />}
        {tab === "stock" && <Stock />}
        {tab === "achats" && <Achats companies={companies} activeCompany={activeCompany} />}
        {tab === "fournisseurs" && <Fournisseurs />}
        {tab === "productions" && <Productions key={activeCompany?.id} />}
        {tab === "paiements" && <Paiements key={activeCompany?.id} />}
        {tab === "sauvegarde" && <Sauvegarde />}
        {tab === "dashboard" && (
          <Dashboard
            key={activeCompany?.id}
            onNewInvoice={() => {
              setEditingInvoiceId(null);
              setInvoiceDraft(null);
              setTab("invoice");
            }}
            onNewBonLivraison={() => {
              setEditingBonLivraisonId(null);
              setTab("bonLivraison");
            }}
            onGoToClients={() => setTab("clients")}
            onGoToInvoices={() => setTab("invoices")}
            onGoToPaiements={() => setTab("paiements")}
            onGoToSauvegarde={() => setTab("sauvegarde")}
          />
        )}
      </main>
      </div>
    </div>
  );
}
