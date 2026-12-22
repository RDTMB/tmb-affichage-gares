package fr.rdtmb.supervision;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import android.provider.Settings;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Mise à jour de l'appli par elle-même.
 *
 * Le site publie `appli/version.json` et l'APK à côté (dossier public/appli/).
 * Si la version publiée est plus récente, l'appli le propose, télécharge
 * l'APK, compare son empreinte et la remet à Android, qui demande
 * confirmation. Le vrai verrou est celui d'Android : une APK signée par une
 * autre clé que la nôtre est refusée.
 */
final class MiseAJour {

    /** Un téléphone garde l'appli ouverte des jours : on redemande au retour. */
    private static final long INTERVALLE_MS = 6 * 60 * 60 * 1000L;
    /** L'APK pèse 20 Ko : au-delà de 20 Mo, ce n'est pas elle. */
    private static final int TAILLE_MAX = 20 * 1024 * 1024;

    private final Activity activite;
    private long derniereVerification = -INTERVALLE_MS;
    private boolean enCours;
    /** Version acceptée, en attente de l'autorisation d'installer. */
    private Version enAttente;

    MiseAJour(Activity activite) {
        this.activite = activite;
    }

    private static final class Version {
        final int code;
        final String nom;
        final URL apk;
        final String empreinte;

        Version(JSONObject lu) throws Exception {
            code = lu.getInt("versionCode");
            nom = lu.getString("versionName");
            // Nom de fichier relatif à version.json : jamais un autre site.
            String fichier = lu.getString("apk");
            if (!fichier.matches("[A-Za-z0-9._-]+\\.apk")) {
                throw new IOException("nom d'APK refusé");
            }
            apk = new URL(new URL(BuildConfig.URL_VERSION), fichier);
            empreinte = lu.getString("sha256").toLowerCase(Locale.ROOT);
        }
    }

    /** À chaque retour au premier plan. */
    void auRetour() {
        if (enAttente != null) {
            // Retour des réglages : on reprend si l'agent a autorisé.
            Version version = enAttente;
            enAttente = null;
            if (activite.getPackageManager().canRequestPackageInstalls()) {
                installe(version);
            }
            return;
        }
        long maintenant = SystemClock.elapsedRealtime();
        if (enCours || maintenant - derniereVerification < INTERVALLE_MS) {
            return;
        }
        enCours = true;
        new Thread(() -> {
            Version lue = null;
            boolean joint = false;
            try {
                byte[] json = telecharge(new URL(BuildConfig.URL_VERSION));
                lue = new Version(new JSONObject(new String(json, StandardCharsets.UTF_8)));
                joint = true;
            } catch (Exception e) {
                // Hors ligne ou fichier illisible : l'appli marche sans, et on
                // réessaie au prochain retour.
            }
            Version version = lue;
            boolean reussi = joint;
            activite.runOnUiThread(() -> {
                enCours = false;
                if (reussi) {
                    derniereVerification = maintenant;
                }
                if (version != null && version.code > BuildConfig.VERSION_CODE) {
                    propose(version);
                }
            });
        }).start();
    }

    private void propose(Version version) {
        if (activite.isFinishing() || activite.isDestroyed()) {
            return;
        }
        new AlertDialog.Builder(activite)
                .setTitle(activite.getString(R.string.maj_titre, version.nom))
                // L'installation ferme l'appli : un brouillon serait perdu.
                .setMessage(R.string.maj_texte)
                .setPositiveButton(R.string.maj_oui, (d, b) -> accepte(version))
                .setNegativeButton(R.string.maj_plus_tard, null)
                .show();
    }

    private void accepte(Version version) {
        if (activite.getPackageManager().canRequestPackageInstalls()) {
            installe(version);
            return;
        }
        // Une seule fois par téléphone : Android veut que l'agent autorise
        // l'appli à installer.
        enAttente = version;
        Toast.makeText(activite, R.string.maj_autorise, Toast.LENGTH_LONG).show();
        activite.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + activite.getPackageName())));
    }

    private void installe(Version version) {
        if (enCours) {
            return;
        }
        enCours = true;
        Toast.makeText(activite, R.string.maj_telechargement, Toast.LENGTH_SHORT).show();
        new Thread(() -> {
            boolean remis = false;
            try {
                byte[] apk = telecharge(version.apk);
                if (!version.empreinte.equals(sha256(apk))) {
                    throw new IOException("empreinte différente");
                }
                remet(apk);
                remis = true;
            } catch (Exception e) {
                // Dit à l'écran ci-dessous.
            }
            boolean reussi = remis;
            activite.runOnUiThread(() -> {
                enCours = false;
                if (!reussi) {
                    // On reproposera au prochain retour, pas dans six heures.
                    derniereVerification = -INTERVALLE_MS;
                    Toast.makeText(activite, R.string.maj_echec, Toast.LENGTH_LONG).show();
                }
            });
        }).start();
    }

    /** Remet l'APK à Android ; la suite arrive dans ReceveurInstallation. */
    private void remet(byte[] apk) throws IOException {
        PackageInstaller installateur = activite.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams reglages =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        reglages.setAppPackageName(activite.getPackageName());
        int id = installateur.createSession(reglages);
        try (PackageInstaller.Session session = installateur.openSession(id)) {
            try (OutputStream sortie = session.openWrite("appli.apk", 0, apk.length)) {
                sortie.write(apk);
                session.fsync(sortie);
            }
            // Modifiable : Android y ajoute l'état et l'écran de confirmation.
            // Sans risque, l'intention nomme notre receveur, non exporté.
            int options = PendingIntent.FLAG_UPDATE_CURRENT
                    | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            session.commit(PendingIntent.getBroadcast(activite, id,
                    new Intent(activite, ReceveurInstallation.class), options).getIntentSender());
        }
    }

    private static byte[] telecharge(URL adresse) throws IOException {
        HttpURLConnection lien = (HttpURLConnection) adresse.openConnection();
        lien.setConnectTimeout(15000);
        lien.setReadTimeout(30000);
        lien.setUseCaches(false);
        try {
            if (lien.getResponseCode() != 200) {
                throw new IOException("réponse " + lien.getResponseCode());
            }
            try (InputStream entree = lien.getInputStream()) {
                ByteArrayOutputStream recu = new ByteArrayOutputStream();
                byte[] bloc = new byte[16384];
                for (int n; (n = entree.read(bloc)) > 0; ) {
                    recu.write(bloc, 0, n);
                    if (recu.size() > TAILLE_MAX) {
                        throw new IOException("fichier trop gros");
                    }
                }
                return recu.toByteArray();
            }
        } finally {
            lien.disconnect();
        }
    }

    private static String sha256(byte[] octets) throws Exception {
        StringBuilder texte = new StringBuilder();
        for (byte o : MessageDigest.getInstance("SHA-256").digest(octets)) {
            texte.append(String.format(Locale.ROOT, "%02x", o));
        }
        return texte.toString();
    }
}
