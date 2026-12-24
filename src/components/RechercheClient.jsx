import React, { useMemo, useRef, useState } from "react";
import { nomClient, codeClient } from "../utils/clientDisplay.js";
import { correspondTranslitteration } from "../utils/translitteration.js";

// Barre de recherche des onglets Factures, Devis et Bons de livraison
// (demande du 22/12/2026) : pendant la frappe, une liste des clients
// correspondants s'ouvre sous le champ (meme recherche intelligente que
// partout : arabe/latin, code client). Choisir un client filtre la liste sur
// ce seul client (etiquette "Client : ... x" dans le champ) ; le texte tape
// sans rien choisir continue de filtrer comme avant (numero, nom, code).
//
// Les clients proposes sont ceux qui apparaissent dans les documents de la
// liste (avec leur nombre de documents), pas tout le catalogue : choisir un
// client sans aucun document n'afficherait rien.

// Cle d'un client dans les documents : son nom normalise. Les anciennes
// factures stockent le client comme une simple chaine, les recentes comme un
// instantane { id, nom, code } : le nom permet de regrouper les deux.
export function cleClient(client) {
  return nomClient(client).replace(/\s+/g, " ").trim().toLowerCase();
}

const MAX_SUGGESTIONS = 8;

export default function RechercheClient({
  documents,
  query,
  onQuery,
  client,
  onClient,
  unite = "document",
  placeholder = "Rechercher par client, code client ou numero...",
}) {
  const [ouvert, setOuvert] = useState(false);
  const [surligne, setSurligne] = useState(0);
  const minuteur = useRef(null);
  const champ = useRef(null);

  // Clients distincts presents dans les documents, du plus frequent au moins
  // frequent (puis par nom).
  const clients = useMemo(() => {
    const map = new Map();
    for (const d of documents) {
      const cle = cleClient(d.client);
      if (!cle) continue;
      const existant = map.get(cle);
      if (existant) {
        existant.nombre += 1;
        if (!existant.code && codeClient(d.client)) existant.code = codeClient(d.client);
      } else {
        map.set(cle, { cle, nom: nomClient(d.client).trim(), code: codeClient(d.client), nombre: 1 });
      }
    }
    return [...map.values()].sort((a, b) => b.nombre - a.nombre || a.nom.localeCompare(b.nom, "fr"));
  }, [documents]);

  const q = (query || "").trim().toLowerCase();
  const suggestions = useMemo(() => {
    if (!q) return [];
    return clients
      .filter(
        (c) =>
          c.cle !== client?.cle &&
          (c.nom.toLowerCase().includes(q) ||
            (c.code || "").toLowerCase().includes(q) ||
            correspondTranslitteration(c.nom, query))
      )
      .slice(0, MAX_SUGGESTIONS);
  }, [clients, q, query, client]);

  const indice = Math.min(surligne, Math.max(suggestions.length - 1, 0));

  function choisir(c) {
    if (!c) return;
    onClient({ cle: c.cle, nom: c.nom, code: c.code });
    onQuery("");
    setOuvert(false);
  }

  function retirerClient() {
    onClient(null);
    champ.current?.focus();
  }

  function handleKeyDown(e) {
    if (e.key === "Backspace" && !query && client) {
      // Effacer avec le champ vide retire l'etiquette du client.
      onClient(null);
      return;
    }
    if (!ouvert || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSurligne((h) => Math.min(h + 1, suggestions.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSurligne((h) => Math.max(h - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choisir(suggestions[indice]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOuvert(false);
    }
  }

  const pluriel = (n) => `${n} ${unite}${n > 1 && unite !== "devis" ? "s" : ""}`;

  return (
    <div className="recherche-client">
      <div className="recherche-client-champ" onClick={() => champ.current?.focus()}>
        {client && (
          <span className="recherche-client-etiquette" title={client.nom}>
            <span className="recherche-client-etiquette-texte">
              Client : <bdi>{client.nom}</bdi>
              {client.code ? ` (${client.code})` : ""}
            </span>
            <button
              type="button"
              className="recherche-client-retirer"
              aria-label="Retirer le filtre client"
              onClick={(e) => {
                e.stopPropagation();
                retirerClient();
              }}
            >
              &times;
            </button>
          </span>
        )}
        <input
          ref={champ}
          type="text"
          className="recherche-client-input"
          placeholder={client ? "Affiner (numero...)" : placeholder}
          value={query}
          onChange={(e) => {
            onQuery(e.target.value);
            setSurligne(0);
            setOuvert(true);
          }}
          onFocus={() => {
            clearTimeout(minuteur.current);
            setOuvert(true);
          }}
          onBlur={() => {
            // Laisse le clic sur une suggestion (onMouseDown) passer avant.
            minuteur.current = setTimeout(() => setOuvert(false), 120);
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
        />
      </div>
      {ouvert && suggestions.length > 0 && (
        <ul className="searchable-select-list recherche-client-liste">
          {suggestions.map((c, idx) => (
            <li
              key={c.cle}
              className={"searchable-select-option recherche-client-option" + (idx === indice ? " highlight" : "")}
              onMouseDown={(e) => {
                e.preventDefault();
                choisir(c);
              }}
              onMouseEnter={() => setSurligne(idx)}
            >
              <span className="recherche-client-nom" dir="auto">
                {c.nom}
                {c.code ? <span className="recherche-client-code"> ({c.code})</span> : null}
              </span>
              <span className="recherche-client-nombre">{pluriel(c.nombre)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
