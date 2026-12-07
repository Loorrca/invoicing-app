package tn.bouzidi.facturation;

import androidx.core.content.FileProvider;

/**
 * Fournisseur de fichiers de l'application (partage d'un PDF, d'une
 * sauvegarde ZIP, d'un fichier TEJ avec une autre application, impression).
 *
 * Simple sous-classe de FileProvider : le plugin @capgo/capacitor-pdf-generator
 * declare deja son propre "androidx.core.content.FileProvider" dans son
 * manifeste, et Android refuse deux fournisseurs portant le meme nom de
 * classe (echec de la fusion des manifestes au build). Un nom de classe
 * propre a l'application evite ce conflit.
 */
public class FichiersPartages extends FileProvider {}
