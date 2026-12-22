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

## Lien du courriel « bulletin prêt à signer » (version 1.1)

Le lien `supervision.html?bulletin=AAAA-MM-JJ` s'ouvre dans l'appli, sur ce
bulletin. Deux chemins y mènent :

- **le bandeau « Ouvrir dans l'appli »** que la Supervision affiche quand ce
  lien est ouvert dans le navigateur d'un téléphone Android. C'est le chemin
  normal : Brevo réécrit les liens des courriels pour compter les clics, le
  téléphone ouvre donc d'abord le navigateur. Le bandeau utilise un lien
  `intent:` qui nomme le paquet : il ne demande aucune vérification de domaine.
  L'appli ajoute `TMBSupervision/<version>` à son agent, la page ne lui propose
  donc pas le bandeau ;
- **le filtre d'intention** sur les deux pages Supervision (production et
  préversion). Sans `https://rdtmb.github.io/.well-known/assetlinks.json`
  (racine du domaine, donc un dépôt `rdtmb.github.io` à part), Android ne le
  vérifie pas : il ne s'applique que si on l'active sur le téléphone
  (Paramètres → Applis → TMB Supervision → Ouvrir par défaut → Ajouter un lien).

Si l'appli est déjà ouverte avec un brouillon, la Supervision demande
confirmation avant de le quitter.

## Mise à jour intégrée (version 1.2)

Au lancement, puis au plus toutes les six heures au retour dans l'appli,
`MiseAJour.java` lit `appli/version.json` sur le site de production. Si
`versionCode` est supérieur au sien, l'appli propose la mise à jour, télécharge
l'APK, vérifie son empreinte SHA-256 et la remet à Android, qui demande
confirmation. La première fois, Android fait autoriser l'appli à installer des
applis. Une APK signée par une autre clé est refusée par Android.

Publier une nouvelle version :

1. augmenter `versionCode` et `versionName` dans `app/build.gradle` ;
2. compiler l'APK signée avec la clé d'origine (voir « Signature ») ;
3. la déposer dans `public/appli/` sous le nom `TMB-Supervision-<version>.apk`,
   à la place de l'ancienne, et mettre à jour `public/appli/version.json` ;
4. fusionner jusqu'à `main` : les téléphones la proposent d'eux-mêmes.

`src/data/appli-android.test.ts` refuse une version, une empreinte ou un
fichier qui ne concordent pas. Un changement de la Supervision, lui, n'a besoin
de rien de tout cela.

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
