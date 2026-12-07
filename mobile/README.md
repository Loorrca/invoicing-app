# Facturation — version téléphone (Android)

Même application que sur PC, sur un téléphone Android : mêmes écrans, mêmes
calculs, mêmes modèles de facture et de bon de livraison, mêmes données
(synchronisées par Google Drive avec les PC).

## Comment c'est construit

Rien n'est réécrit : l'APK embarque **le même code que la version PC**.

| Partie | D'où elle vient |
| --- | --- |
| Écrans (React) | `src/` du dépôt, tel quel |
| Logique (factures, TVA, retenue, TEJ, stock, sauvegarde, synchronisation Drive) | `electron/` du dépôt, tel quel (y compris `electron/main.js` et `electron/preload.js`) |
| Ce qui remplace Node.js et Electron dans le téléphone | `mobile/shims/` |
| Fichiers, PDF, partage, impression, menu du téléphone | `mobile/src/plateforme/` |
| Mise en page pour petit écran (uniquement sous 900 px de large) | `mobile/src/mobile.css` |
| Projet Android (Capacitor) | `mobile/android/` |

Points importants :

- **Fichiers** : le code de `electron/` lit et écrit ses JSON de façon
  synchrone ; `plateforme/stockage.js` garde une copie en mémoire et la
  recopie sur le stockage privé du téléphone en arrière-plan.
- **PDF** : le modèle HTML est mis en page dans une iframe cachée de la même
  largeur que sur PC, le même script ajoute les lignes vides, puis le moteur
  d'impression d'Android (Chromium, comme Electron) produit le PDF A4.
- **Polices** : Segoe UI, Arial, Georgia, Courier New/Consolas n'existent pas
  sur Android ; `mobile/polices/` contient des polices libres aux largeurs
  identiques (Selawik, Liberation, Gelasio), déclarées sous les mêmes noms.
  Les factures gardent donc la même mise en page que celles faites sous Windows.
- **Synchronisation Drive** : menu « ⋮ » > Synchronisation Drive > choisir le
  fichier `drive-sync-key.json` (le même que sur les PC). Activer ensuite le
  mot de passe de l'application (Paramètres).
- **Mise à jour** : menu « ⋮ » > Mise à jour : télécharge l'APK attaché à la
  dernière Release GitHub et lance l'installeur d'Android.

## Construire

Sur GitHub (recommandé) : `.github/workflows/build-android.yml` (copie de
`mobile/ci/build-android.yml`) construit l'APK à chaque tag `vX.Y.Z`, en même
temps que l'installeur Windows, et l'attache à la même Release.

En local (Node 24, JDK 21, SDK Android) :

```
cd mobile
npm ci
npm run build          # -> mobile/www/
npx cap sync android   # copie dans le projet Android
cd android && ./gradlew assembleDebug
```

`python3 scripts/icones.py` régénère l'icône et l'écran de démarrage.

## Licences des polices

Fichiers de licence dans `mobile/polices/` : Selawik, Gelasio et Noto Sans
Arabic (SIL Open Font License), Liberation (SIL OFL).
