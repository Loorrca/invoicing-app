import React from "react";

// Petites icones vectorielles (trait de 2px, grille 24x24) dessinees ici
// directement, sans dependance externe : l'application tourne hors ligne et
// la politique de securite (index.html) n'autorise que des ressources locales.
// Usage : <Icon name="facture" size={18} />. La couleur suit `currentColor`.
const ICONES = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  clients: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17.5 14.2c2.4.4 4 2.4 4 5.3" />
    </>
  ),
  facture: (
    <>
      <path d="M6 2.5h8.5L19 7v14.5H6z" />
      <path d="M14 2.5V7h5" />
      <path d="M9 11h7M9 14.5h7M9 18h4" />
    </>
  ),
  devis: (
    <>
      <path d="M9 4h6a1 1 0 0 1 1 1v1H8V5a1 1 0 0 1 1-1z" />
      <path d="M16 5h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2" />
      <path d="M9 11h6M9 15h4" />
    </>
  ),
  livraison: (
    <>
      <path d="M2.5 6h11v10h-11z" />
      <path d="M13.5 9.5h4l3.5 3.5V16h-7.5" />
      <circle cx="6.5" cy="17.5" r="2" />
      <circle cx="17" cy="17.5" r="2" />
    </>
  ),
  stock: (
    <>
      <path d="M12 2.8 20.5 7v10L12 21.2 3.5 17V7z" />
      <path d="M3.5 7 12 11.2 20.5 7M12 11.2v10" />
    </>
  ),
  achats: (
    <>
      <path d="M2.5 3.5h3l2.4 11.2h10.4l2.2-8H6.4" />
      <circle cx="9.5" cy="19" r="1.6" />
      <circle cx="17" cy="19" r="1.6" />
    </>
  ),
  fournisseurs: (
    <>
      <path d="M3 21V10l5 3V10l5 3V10l5 3V4h3v17z" />
      <path d="M7 17h2M11.5 17h2M16 17h2" />
    </>
  ),
  productions: (
    <>
      <path d="M12 3 21 7.5 12 12 3 7.5z" />
      <path d="M3 12l9 4.5 9-4.5" />
      <path d="M3 16.5 12 21l9-4.5" />
    </>
  ),
  paiements: (
    <>
      <rect x="2.5" y="5.5" width="19" height="14" rx="2" />
      <path d="M2.5 10h19" />
      <path d="M6 15h4" />
    </>
  ),
  sauvegarde: (
    <>
      <path d="M7 18.5a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.5 1.4A3.8 3.8 0 0 1 17.5 18.5z" />
      <path d="M12 16.5v-6M9.5 13 12 10.5l2.5 2.5" />
    </>
  ),
  parametres: (
    <>
      <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="15" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  chart: (
    <>
      <path d="M3.5 20.5h17" />
      <path d="m4.5 15.5 4.5-5 4 3 6.5-7.5" />
      <path d="M15.5 6h4v4" />
    </>
  ),
  argent: (
    <>
      <rect x="2.5" y="6" width="19" height="12" rx="2" />
      <circle cx="12" cy="12" r="2.8" />
      <path d="M6 9.5v5M18 9.5v5" />
    </>
  ),
  portefeuille: (
    <>
      <path d="M4 7.5h14.5a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H5.5A2.5 2.5 0 0 1 3 17.5V6a2.5 2.5 0 0 1 2.5-2.5H17" />
      <path d="M16 13.5h2" />
    </>
  ),
  trophee: (
    <>
      <path d="M8 4h8v5a4 4 0 0 1-8 0z" />
      <path d="M8 6H4.5c0 3 1.5 4.5 3.7 4.8M16 6h3.5c0 3-1.5 4.5-3.7 4.8" />
      <path d="M12 13v4M8.5 20.5h7M10 17h4v3.5h-4z" />
    </>
  ),
  etiquette: (
    <>
      <path d="M3 12.5V4h8.5l9 9-8.5 8.5z" />
      <circle cx="7.5" cy="8.5" r="1.4" />
    </>
  ),
  recu: (
    <>
      <path d="M5.5 2.5h13v19l-2.2-1.5-2.1 1.5-2.2-1.5-2.2 1.5-2.1-1.5-2.2 1.5z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>
  ),
  horloge: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  bouclier: (
    <>
      <path d="M12 2.5 19.5 5.5v6c0 4.6-3.2 8.3-7.5 10-4.3-1.7-7.5-5.4-7.5-10v-6z" />
      <path d="m8.8 12 2.2 2.2 4.2-4.4" />
    </>
  ),
  calendrier: (
    <>
      <rect x="3" y="4.5" width="18" height="16.5" rx="2" />
      <path d="M3 9.5h18M8 2.5v4M16 2.5v4" />
    </>
  ),
  entreprise: (
    <>
      <path d="M4 21V5.5L12 3v18M12 8.5l8 2.5v10" />
      <path d="M7.5 8.5h1M7.5 12h1M7.5 15.5h1M15.5 13.5h1M15.5 17h1M2.5 21h19" />
    </>
  ),
};

export default function Icon({ name, size = 18, strokeWidth = 2, className = "", title }) {
  const contenu = ICONES[name];
  if (!contenu) return null;
  return (
    <svg
      className={`icon ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
    >
      {title && <title>{title}</title>}
      {contenu}
    </svg>
  );
}
