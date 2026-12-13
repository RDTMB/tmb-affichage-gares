# Appli Android « TMB Supervision »

Une appli Android minimale qui ouvre la Supervision en ligne
(`https://rdtmb.github.io/tmb-affichage-gares/supervision.html`) en plein
écran, pour piloter l'affichage depuis un téléphone.

Elle ne contient ni logique métier, ni clé, ni secret : c'est la page publiée
qui s'affiche, avec sa connexion et ses droits. Une évolution de la
Supervision est donc visible dans l'appli sans la recompiler.

## Ce que l'appli fait en plus d'un simple onglet de navigateur

- la session reste ouverte d'un lancement à l'autre (stockage local de la
  WebView) ;
- une rotation du téléphone ne recharge pas la page — le brouillon non publié
  ne vit qu'en mémoire et serait perdu ;
- les `confirm()` / `alert()` / `prompt()` de la Supervision s'affichent, et
  les champs de fichier (import Excel, médias) ouvrent le sélecteur du
  téléphone ;
- l'aperçu d'un écran s'ouvre dans l'appli, la touche Retour ramène à la
  Supervision ; un lien extérieur (GitHub…) part dans le navigateur.

## Limites connues

- **Exports CSV et Excel** : non pris en charge (la WebView ne sait pas
  enregistrer un lien `blob:`). L'appli l'annonce par un message ; l'export se
  fait depuis un ordinateur.
- **Brouillon** : si Android ferme l'appli en arrière-plan, les modifications
  non publiées sont perdues, comme à la fermeture d'un onglet. Publier avant de
  quitter.
- L'appli vise la **production**. La préversion (`/preview/`) n'est pas
  proposée.

## Compiler

Il faut un JDK 17 ou plus et le SDK Android (plateforme 35, build-tools 35).

```bash
cd android
echo "sdk.dir=/chemin/vers/le/sdk" > local.properties
./gradlew assembleRelease
```

L'APK sort dans `app/build/outputs/apk/release/`.

## Signature

La clé de signature et son mot de passe ne sont **pas** dans le dépôt (il est
public). `app/build.gradle` les lit dans `android/keystore.properties`, ignoré
par git :

```properties
storeFile=/chemin/vers/tmb-supervision.jks
storePassword=…
keyAlias=tmb-supervision
keyPassword=…
```

Sans ce fichier, la variante `release` sort non signée ; `assembleDebug` reste
utilisable pour un essai.

Android refuse une mise à jour signée par une autre clé : il faudrait
désinstaller l'appli d'abord. La clé est donc à conserver avec le projet.

Identifiant de l'appli : `fr.rdtmb.supervision`. Le changer revient à publier
une autre appli.
