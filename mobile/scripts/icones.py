"""Genere l'icone et l'ecran de demarrage Android de l'application
(mobile/android/app/src/main/res/). A relancer seulement pour changer le
dessin : python3 mobile/scripts/icones.py (necessite Pillow)."""
import os
from PIL import Image, ImageDraw

ICI = os.path.dirname(os.path.abspath(__file__))
RES = os.path.join(ICI, "..", "android", "app", "src", "main", "res")
NAVY = (15, 31, 75)
NAVY2 = (28, 53, 119)
ROUGE = (215, 25, 42)
BLANC = (255, 255, 255)
GRIS = (196, 206, 228)

def dessin(taille, fond=True, rond=False, marge=0.0):
    """Icone : feuille de facture blanche (lignes + total rouge) sur fond bleu marine."""
    s = taille * 4  # dessine en grand puis reduit (bords lisses)
    img = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if fond:
        if rond:
            d.ellipse((0, 0, s - 1, s - 1), fill=NAVY)
        else:
            d.rounded_rectangle((0, 0, s - 1, s - 1), radius=int(s * 0.22), fill=NAVY)
    m = s * marge
    zone = s - 2 * m
    # feuille
    fx0, fy0 = m + zone * 0.26, m + zone * 0.17
    fx1, fy1 = m + zone * 0.74, m + zone * 0.83
    pli = zone * 0.13
    d.polygon([(fx0, fy0), (fx1 - pli, fy0), (fx1, fy0 + pli), (fx1, fy1), (fx0, fy1)], fill=BLANC)
    d.polygon([(fx1 - pli, fy0), (fx1 - pli, fy0 + pli), (fx1, fy0 + pli)], fill=GRIS)
    # bandeau d'en-tete rouge
    d.rectangle((fx0, fy0 + zone * 0.10, fx0 + (fx1 - fx0) * 0.55, fy0 + zone * 0.155), fill=ROUGE)
    # lignes d'articles
    ep = zone * 0.028
    for i in range(4):
        y = fy0 + zone * (0.25 + i * 0.075)
        d.rectangle((fx0 + zone * 0.05, y, fx1 - zone * 0.05, y + ep), fill=GRIS)
    # total
    d.rectangle((fx0 + (fx1 - fx0) * 0.45, fy1 - zone * 0.13, fx1 - zone * 0.05, fy1 - zone * 0.08), fill=NAVY2)
    return img.resize((taille, taille), Image.LANCZOS)

DENSITES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}

for nom, f in DENSITES.items():
    dossier = os.path.join(RES, f"mipmap-{nom}")
    os.makedirs(dossier, exist_ok=True)
    t = round(48 * f)
    dessin(t).save(os.path.join(dossier, "ic_launcher.png"))
    dessin(t, rond=True).save(os.path.join(dossier, "ic_launcher_round.png"))
    # icone adaptative : 108dp, dessin dans la zone sure centrale (66dp)
    dessin(round(108 * f), fond=False, marge=0.2).save(os.path.join(dossier, "ic_launcher_foreground.png"))

with open(os.path.join(RES, "values", "ic_launcher_background.xml"), "w") as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0F1F4B</color>\n</resources>\n')

# Ecrans de demarrage : fond bleu marine, icone au centre.
for racine, _, fichiers in os.walk(RES):
    for fichier in fichiers:
        if fichier == "splash.png":
            chemin = os.path.join(racine, fichier)
            l, h = Image.open(chemin).size
            ecran = Image.new("RGB", (l, h), NAVY)
            ic = dessin(int(min(l, h) * 0.38), fond=False)
            ecran.paste(ic, ((l - ic.width) // 2, (h - ic.height) // 2), ic)
            ecran.save(chemin)
print("icones et ecrans de demarrage generes")
