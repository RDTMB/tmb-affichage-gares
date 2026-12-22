package fr.rdtmb.supervision;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * Emballage de la Supervision en ligne : une seule WebView, plein écran.
 *
 * L'appli ne contient AUCUNE logique métier ni aucun secret : elle ouvre la
 * page publiée, où la connexion et les droits (RLS) restent ceux du site. La
 * session Supabase vit dans le stockage local de la WebView, conservé d'un
 * lancement à l'autre.
 */
public class MainActivity extends Activity {

    private static final int CHOIX_FICHIER = 1;

    private WebView vue;
    private ValueCallback<Uri[]> retourFichier;
    private MiseAJour miseAJour;

    @Override
    protected void onCreate(Bundle etat) {
        super.onCreate(etat);
        miseAJour = new MiseAJour(this);
        vue = new WebView(this);
        setContentView(vue);

        WebSettings reglages = vue.getSettings();
        reglages.setJavaScriptEnabled(true);
        // Stockage local : c'est là que le client Supabase garde la session.
        reglages.setDomStorageEnabled(true);
        reglages.setAllowFileAccess(false);
        reglages.setAllowContentAccess(false);
        reglages.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // Marque de l'appli dans l'agent : la page ne propose pas « Ouvrir
        // dans l'appli » à qui y est déjà (lienAppliAndroid).
        reglages.setUserAgentString(reglages.getUserAgentString()
                + " TMBSupervision/" + BuildConfig.VERSION_NAME);
        // `window.open(..., '_blank')` (aperçu d'un écran) s'ouvre dans la même
        // vue : la touche Retour ramène à la Supervision.
        reglages.setSupportMultipleWindows(false);

        vue.setWebViewClient(new Navigation());
        vue.setWebChromeClient(new Dialogues());
        // Les exports créent un lien `blob:` que la WebView ne sait pas
        // enregistrer : on le dit, plutôt que de ne rien faire en silence.
        vue.setDownloadListener((url, agent, disposition, type, taille) ->
                Toast.makeText(this, R.string.export_indisponible, Toast.LENGTH_LONG).show());

        if (etat == null) {
            vue.loadUrl(adresseDemandee(getIntent()));
        } else {
            vue.restoreState(etat);
        }
    }

    /**
     * Lien reçu alors que l'appli tourne déjà (singleTask) : on l'ouvre. Si un
     * brouillon attend, la page a posé un `beforeunload` et la WebView demande
     * confirmation avant de la quitter (dialogue par défaut de Dialogues).
     */
    @Override
    protected void onNewIntent(Intent intention) {
        super.onNewIntent(intention);
        setIntent(intention);
        Uri adresse = intention.getData();
        if (adresse != null && estDuSite(adresse)) {
            vue.loadUrl(adresse.toString());
        }
    }

    /**
     * L'adresse à ouvrir au lancement : celle du lien reçu (courriel du
     * bulletin, `?bulletin=AAAA-MM-JJ`) si elle est du site, sinon la
     * Supervision de production.
     */
    static String adresseDemandee(Intent intention) {
        Uri adresse = intention == null ? null : intention.getData();
        return adresse != null && estDuSite(adresse) ? adresse.toString() : BuildConfig.URL_SUPERVISION;
    }

    @Override
    protected void onResume() {
        super.onResume();
        miseAJour.auRetour();
    }

    /** Vrai pour les pages du site d'affichage, faux pour tout le reste. */
    static boolean estDuSite(Uri adresse) {
        String chemin = adresse.getPath();
        return "https".equals(adresse.getScheme())
                && BuildConfig.HOTE.equals(adresse.getHost())
                && chemin != null
                && chemin.startsWith(BuildConfig.CHEMIN);
    }

    private final class Navigation extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest demande) {
            Uri adresse = demande.getUrl();
            if (estDuSite(adresse)) {
                return false;
            }
            // Tout lien extérieur (GitHub depuis l'onglet Version…) part dans
            // le navigateur du téléphone : l'appli ne sert que la Supervision.
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, adresse));
            } catch (ActivityNotFoundException e) {
                // Aucun navigateur : on ne fait rien, la page reste en place.
            }
            return true;
        }

        @Override
        public void onReceivedError(WebView v, WebResourceRequest demande, WebResourceError erreur) {
            if (!demande.isForMainFrame()) {
                return;
            }
            String page = "<!doctype html><meta name='viewport' content='width=device-width,initial-scale=1'>"
                    + "<body style='font-family:sans-serif;padding:2rem;color:#213B57'>"
                    + "<h2>" + TextUtils.htmlEncode(getString(R.string.hors_ligne_titre)) + "</h2>"
                    + "<p>" + TextUtils.htmlEncode(getString(R.string.hors_ligne_texte)) + "</p>"
                    + "<p><a href='" + BuildConfig.URL_SUPERVISION + "'>"
                    + TextUtils.htmlEncode(getString(R.string.reessayer)) + "</a></p></body>";
            v.loadDataWithBaseURL(null, page, "text/html", "utf-8", null);
        }
    }

    /**
     * Un WebChromeClient est nécessaire pour deux choses : sans lui, les
     * `confirm()` / `alert()` / `prompt()` de la Supervision ne s'affichent
     * pas, et les champs de fichier (import Excel, médias) ne font rien.
     */
    private final class Dialogues extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> retour, FileChooserParams params) {
            if (retourFichier != null) {
                retourFichier.onReceiveValue(null);
            }
            retourFichier = retour;
            try {
                startActivityForResult(params.createIntent(), CHOIX_FICHIER);
            } catch (ActivityNotFoundException e) {
                retourFichier = null;
                return false;
            }
            return true;
        }
    }

    @Override
    protected void onActivityResult(int demande, int resultat, Intent donnees) {
        super.onActivityResult(demande, resultat, donnees);
        if (demande == CHOIX_FICHIER && retourFichier != null) {
            retourFichier.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultat, donnees));
            retourFichier = null;
        }
    }

    @Override
    public void onBackPressed() {
        if (vue.canGoBack()) {
            vue.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle etat) {
        super.onSaveInstanceState(etat);
        vue.saveState(etat);
    }
}
