package fr.rdtmb.supervision;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInstaller;
import android.widget.Toast;

/**
 * Réponse d'Android à une mise à jour remise par MiseAJour. NON exporté : il
 * lance l'écran de confirmation reçu, aucune autre appli ne doit pouvoir lui
 * en glisser un.
 */
public class ReceveurInstallation extends BroadcastReceiver {
    @Override
    @SuppressWarnings("deprecation") // getParcelableExtra typé : API 33+
    public void onReceive(Context contexte, Intent recu) {
        int etat = recu.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (etat == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent confirmation = recu.getParcelableExtra(Intent.EXTRA_INTENT);
            if (confirmation != null) {
                contexte.startActivity(confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            }
        } else if (etat != PackageInstaller.STATUS_SUCCESS
                && etat != PackageInstaller.STATUS_FAILURE_ABORTED) {
            Toast.makeText(contexte, R.string.maj_echec, Toast.LENGTH_LONG).show();
        }
    }
}
