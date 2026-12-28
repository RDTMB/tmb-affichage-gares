// ÉCRIRE SUR LA FEUILLE (décision de l'exploitant du 21/12/2026, étape 1).
//
// Un clic (ou un appui) sur une case de « La feuille » ouvre un petit
// éditeur. L'éditeur n'a AUCUNE logique de saisie à lui : il écrit dans le
// champ de rubrique que la case désigne (`data-champ`) et y déclenche
// l'événement habituel (`input`, `change`). Surcharges, rouge, consignes
// nouvelles, enregistrement et visa suivent donc exactement le même chemin
// que la frappe dans les rubriques, qui restent en dessous, repliées.
//
// La feuille est redessinée à chaque frappe : l'éditeur vit HORS d'elle
// (dans `document.body`), et retrouve son champ par identifiant à chaque
// geste — le champ a pu être redessiné entre-temps.
import { basculeRouge } from '../core/bulletin-texte-rouge';
import type { PhraseCourante } from '../core/bulletin-phrases';
import { echapper } from './affichage-commun';

export interface ContexteEditeur {
  /** Zone qui contient la feuille (persistante, son contenu est redessiné). */
  zoneFeuille: HTMLElement;
  /** Racine de l'onglet : on y cherche les champs de rubrique. */
  racine: HTMLElement;
  /** Le compte peut-il écrire maintenant (droits, verrou) ? */
  peutModifier: () => boolean;
  toast: (texte: string) => void;
  /** La case porte-t-elle une saisie à la main (qui masque le texte déduit) ? */
  surcharge: (champ: string) => boolean;
  /** Revenir au texte déduit de l'affichage ou du planning. */
  reprendre: (champ: string) => void;
  /** Phrases courantes proposées pour cette case (rubrique D) ; [] = aucune. */
  phrases: (champ: string) => PhraseCourante[];
  /** Le texte de la case, une phrase courante posée dedans. */
  pose: (champ: string, texte: string, choix: PhraseCourante) => string;
}

export interface Editeur {
  /** À rappeler après chaque rendu de la feuille : repère la case ouverte. */
  marque(): void;
  ferme(): void;
}

/**
 * Sur téléphone, debout ou couché, l'éditeur s'ouvre en bas de l'écran, en
 * grand. MÊME requête que le bloc téléphone de `supervision.css`.
 */
const TELEPHONE =
  '(max-width: 768px), (min-width: 560px) and (max-width: 1000px) and (max-height: 500px) and (pointer: coarse)';

/** Liste « Phrases » : la première phrase de la case, puis ce qu'on y ajoute. */
function htmlPhrases(phrases: readonly PhraseCourante[]): string {
  const groupe = (titre: string, suite: boolean): string => {
    const options = phrases
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => (p.place === 'suite') === suite)
      .map(({ p, i }) => `<option value="${i}">${echapper(p.texte)}</option>`)
      .join('');
    return options === '' ? '' : `<optgroup label="${titre}">${options}</optgroup>`;
  };
  return `<select class="bj-editeur-phrases" data-editeur-phrases aria-label="Phrases courantes">
    <option value="">Phrases…</option>${groupe('Première phrase', false)}${groupe('Ajouter à la suite', true)}</select>`;
}

export function initEditeurFeuille(ctx: ContexteEditeur): Editeur {
  let panneau: HTMLElement | null = null;
  let champ = '';

  const source = (): HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null =>
    champ === ''
      ? null
      : ctx.racine.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
          `#${CSS.escape(champ)}`,
        );

  function marque(): void {
    ctx.zoneFeuille
      .querySelectorAll('.bj-f-active')
      .forEach((el) => el.classList.remove('bj-f-active'));
    if (!panneau) return;
    if (!ctx.peutModifier()) {
      ferme();
      return;
    }
    caseOuverte()?.classList.add('bj-f-active');
    // La case a grandi ou bougé avec le texte : le champ la suit.
    place();
  }

  function ferme(): void {
    panneau?.remove();
    panneau = null;
    champ = '';
    marque();
  }

  /**
   * Ordinateur : le champ se pose EXACTEMENT sur la case, à la police de la
   * feuille — on écrit dans la case (choix de l'exploitant du 21/12/2026) ;
   * les boutons (Rouge, nouvelle, Terminé) flottent juste au-dessus.
   * Téléphone : zone de saisie en bas de l'écran, plus lisible au pouce.
   */
  function place(): void {
    if (!panneau) return;
    if (window.matchMedia(TELEPHONE).matches) {
      panneau.classList.add('bj-editeur-bas');
      panneau.classList.remove('bj-editeur-case');
      panneau.style.cssText = '';
      return;
    }
    panneau.classList.remove('bj-editeur-bas');
    panneau.classList.add('bj-editeur-case');
    const a = ancre();
    if (!a) return;
    const { r, cs, padding } = a;
    panneau.style.left = `${r.left + window.scrollX}px`;
    panneau.style.top = `${r.top + window.scrollY}px`;
    panneau.style.width = `${Math.max(r.width, 160)}px`;
    const saisie = panneau.querySelector<HTMLElement>('.bj-editeur-champ');
    if (!saisie) return;
    saisie.style.font = cs.font;
    saisie.style.color = cs.color;
    saisie.style.padding = padding;
    saisie.style.textAlign = cs.textAlign;
    if (saisie instanceof HTMLTextAreaElement) {
      // Une seule ligne avant mesure : `rows` (réglé pour le téléphone)
      // fausserait la hauteur naturelle du texte.
      saisie.rows = 1;
      saisie.style.height = 'auto';
      saisie.style.height = `${Math.max(r.height, saisie.scrollHeight)}px`;
    } else {
      saisie.style.height = `${r.height}px`;
    }
  }

  /** La case ouverte, telle que la feuille vient d'être redessinée. */
  const caseOuverte = (): HTMLElement | null =>
    champ === ''
      ? null
      : ctx.zoneFeuille.querySelector<HTMLElement>(`[data-champ="${CSS.escape(champ)}"]`);

  /**
   * Où poser le champ, relu dans la feuille ACTUELLE à chaque fois : elle a pu
   * être redessinée depuis le clic, et un élément détaché mesure zéro — la
   * saisie partait alors en haut à gauche de l'écran (22/12/2026).
   * Une consigne encore vide n'a pas de case (elle ne s'imprime pas) : on
   * écrit à la place de son bouton « + consigne », sur toute la largeur.
   */
  function ancre(): {
    r: { left: number; top: number; width: number; height: number };
    cs: CSSStyleDeclaration;
    padding: string;
  } | null {
    const cellule = caseOuverte();
    if (cellule) {
      const cs = getComputedStyle(cellule);
      return { r: cellule.getBoundingClientRect(), cs, padding: cs.padding };
    }
    const equipe = /^bj-e-([a-z_]+)-\d+$/.exec(champ)?.[1];
    const bouton = equipe
      ? ctx.zoneFeuille.querySelector<HTMLElement>(`[data-ajoute-consigne="${CSS.escape(equipe)}"]`)
      : null;
    const cadre = bouton?.parentElement;
    if (!bouton || !cadre) return null;
    const cs = getComputedStyle(cadre);
    const b = bouton.getBoundingClientRect();
    const c = cadre.getBoundingClientRect();
    const gauche = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const droite = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
    return {
      r: { left: c.left + gauche, top: b.top, width: c.width - gauche - droite, height: b.height },
      cs,
      padding: '0px',
    };
  }

  function ouvre(id: string, libelle: string): void {
    if (!ctx.peutModifier()) return;
    const el0 = ctx.racine.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
    if (!el0) return;
    panneau?.remove();
    champ = id;
    const estListe = el0 instanceof HTMLSelectElement;
    const rouge = id === 'bj-b' || id.startsWith('bj-d-');
    // Consigne : sa case « nouvelle » (bj-e-q-k → bj-en-q-k).
    const idNouvelle = /^bj-e-[a-z_]+-\d+$/.test(id) ? id.replace(/^bj-e-/, 'bj-en-') : '';
    const nouvelle = idNouvelle
      ? ctx.racine.querySelector<HTMLInputElement>(`#${CSS.escape(idNouvelle)}`)
      : null;
    // Ce que les rubriques (désormais cachées) offraient en plus du texte :
    // revenir au texte déduit, retirer une consigne.
    const reprendre = ctx.surcharge(id);
    const consigne = /^bj-e-([a-z_]+)-(\d+)$/.exec(id);
    const retirer = consigne
      ? ctx.racine.querySelector<HTMLButtonElement>(
          `button[data-retire="${CSS.escape(`${consigne[1]}|${consigne[2]}`)}"]`,
        )
      : null;
    // Machine du jour (rubrique C) : le « × » du contrôle.
    const rangMachine = /^bj-cm-rang-(\d+)$/.exec(id)?.[1];
    const phrases = ctx.phrases(id);
    panneau = document.createElement('div');
    panneau.className = 'bj-editeur';
    panneau.setAttribute('role', 'dialog');
    panneau.setAttribute('aria-label', `Modifier : ${libelle}`);
    const valeur = (el0 as HTMLInputElement).value ?? '';
    const placeholder = el0.getAttribute('placeholder') ?? '';
    panneau.innerHTML = `
      <div class="bj-editeur-tete">
        <span class="bj-editeur-titre">${echapper(libelle)}</span>
        ${rouge ? '<button type="button" class="leger bj-rouge" data-editeur-rouge title="Sélectionner des mots, puis cliquer : ils sortent en rouge. Un second clic retire le rouge.">Rouge</button>' : ''}
        ${reprendre ? '<button type="button" class="leger" data-editeur-reprendre title="Revenir au texte déduit de l’affichage ou du planning">Texte d’origine</button>' : ''}
        ${phrases.length > 0 ? htmlPhrases(phrases) : ''}
        ${retirer || rangMachine ? '<button type="button" class="leger" data-editeur-retirer>Retirer</button>' : ''}
        <button type="button" class="principal" data-editeur-fermer>Terminé</button>
      </div>
      ${
        estListe
          ? `<select class="bj-editeur-champ">${[...(el0 as HTMLSelectElement).options]
              .map(
                (o) =>
                  `<option value="${echapper(o.value)}"${o.selected ? ' selected' : ''}>${echapper(o.text)}</option>`,
              )
              .join('')}</select>`
          : `<textarea class="bj-editeur-champ" rows="${Math.max(2, valeur.split('\n').length + 1)}" placeholder="${echapper(placeholder)}">${echapper(valeur)}</textarea>`
      }
      ${nouvelle ? `<label class="bj-editeur-nouvelle"><input type="checkbox"${nouvelle.checked ? ' checked' : ''} /> nouvelle (sort en rouge)</label>` : ''}`;
    document.body.appendChild(panneau);
    marque();

    const saisie = panneau.querySelector<HTMLTextAreaElement | HTMLSelectElement>(
      '.bj-editeur-champ',
    );
    if (saisie instanceof HTMLSelectElement) {
      saisie.addEventListener('change', () => {
        const s = source();
        if (!s) return;
        s.value = saisie.value;
        s.dispatchEvent(new Event('change', { bubbles: true }));
        // Une machine choisie redessine C et D : la case a fini son travail.
        if (rangMachine) ferme();
      });
      saisie.focus();
    } else if (saisie) {
      saisie.addEventListener('input', () => {
        saisie.rows = Math.max(2, saisie.value.split('\n').length + 1);
        place();
        const s = source();
        if (!s) return;
        s.value = saisie.value;
        s.dispatchEvent(new Event('input', { bubbles: true }));
      });
      saisie.focus();
      saisie.setSelectionRange(saisie.value.length, saisie.value.length);
    }
    panneau.querySelector('[data-editeur-rouge]')?.addEventListener('mousedown', (e) => {
      // Le clic ne doit pas retirer la sélection du champ.
      e.preventDefault();
    });
    panneau.querySelector('[data-editeur-rouge]')?.addEventListener('click', () => {
      if (!(saisie instanceof HTMLTextAreaElement)) return;
      const debut = saisie.selectionStart ?? 0;
      const fin = saisie.selectionEnd ?? 0;
      if (debut === fin) {
        ctx.toast('Sélectionner d’abord les mots à mettre en rouge.');
        return;
      }
      const r = basculeRouge(saisie.value, debut, fin);
      if (r.valeur === saisie.value) return;
      saisie.value = r.valeur;
      saisie.focus();
      saisie.setSelectionRange(r.debut, r.fin);
      saisie.dispatchEvent(new Event('input', { bubbles: true }));
    });
    panneau
      .querySelector<HTMLInputElement>('.bj-editeur-nouvelle input')
      ?.addEventListener('change', (e) => {
        const n = ctx.racine.querySelector<HTMLInputElement>(`#${CSS.escape(idNouvelle)}`);
        if (!n) return;
        n.checked = (e.target as HTMLInputElement).checked;
        n.dispatchEvent(new Event('change', { bubbles: true }));
      });
    panneau.querySelector('[data-editeur-fermer]')?.addEventListener('click', ferme);
    panneau.querySelector('[data-editeur-reprendre]')?.addEventListener('click', () => {
      const cible = champ;
      ferme();
      ctx.reprendre(cible);
    });
    panneau
      .querySelector<HTMLSelectElement>('[data-editeur-phrases]')
      ?.addEventListener('change', (e) => {
        const liste = e.target as HTMLSelectElement;
        const choix = phrases[Number(liste.value)];
        liste.value = '';
        if (!choix || !(saisie instanceof HTMLTextAreaElement)) return;
        saisie.value = ctx.pose(id, saisie.value, choix);
        saisie.focus();
        saisie.setSelectionRange(saisie.value.length, saisie.value.length);
        saisie.dispatchEvent(new Event('input', { bubbles: true }));
      });
    panneau.querySelector('[data-editeur-retirer]')?.addEventListener('click', () => {
      if (rangMachine) {
        ferme();
        ctx.racine
          .querySelector<HTMLButtonElement>(`#bj-cm [data-cm="retire"][data-rang="${rangMachine}"]`)
          ?.click();
        return;
      }
      if (!consigne) return;
      ctx.racine
        .querySelector<HTMLButtonElement>(
          `button[data-retire="${CSS.escape(`${consigne[1]}|${consigne[2]}`)}"]`,
        )
        ?.click();
      ferme();
    });
  }

  /** « + consigne » sur la feuille : la rubrique ajoute la ligne, on l'ouvre. */
  function ajouteConsigne(q: string): void {
    if (!ctx.peutModifier()) return;
    const derniere = (): HTMLTextAreaElement | undefined =>
      [...ctx.racine.querySelectorAll<HTMLTextAreaElement>(`textarea[id^="bj-e-${q}-"]`)].pop();
    // Une ligne ajoutée puis laissée vide est reprise, pas empilée.
    if (derniere()?.value.trim() !== '') {
      ctx.racine
        .querySelector<HTMLButtonElement>(`button[data-ajoute="${CSS.escape(q)}"]`)
        ?.click();
    }
    const ligne = derniere();
    if (ligne) ouvre(ligne.id, 'E — nouvelle consigne');
  }

  /** « + machine » sur la feuille : le contrôle en ajoute une, on l'ouvre pour la choisir. */
  function ajouteMachine(): void {
    if (!ctx.peutModifier()) return;
    ctx.racine.querySelector<HTMLButtonElement>('#bj-cm-ajoute')?.click();
    const derniere = [
      ...ctx.racine.querySelectorAll<HTMLSelectElement>('select[id^="bj-cm-rang-"]'),
    ].pop();
    if (derniere) ouvre(derniere.id, 'C — machine ajoutée');
  }

  ctx.zoneFeuille.addEventListener('click', (e) => {
    const cible = e.target as HTMLElement;
    if (cible.closest('[data-ajoute-machine]')) {
      ajouteMachine();
      return;
    }
    const ajout = cible.closest<HTMLElement>('[data-ajoute-consigne]');
    if (ajout) {
      ajouteConsigne(ajout.dataset.ajouteConsigne ?? '');
      return;
    }
    const caseFeuille = cible.closest<HTMLElement>('[data-champ]');
    if (!caseFeuille) return;
    ouvre(caseFeuille.dataset.champ ?? '', caseFeuille.dataset.libelle ?? '');
  });
  ctx.zoneFeuille.addEventListener('keydown', (e) => {
    const caseFeuille = (e.target as HTMLElement).closest<HTMLElement>('[data-champ]');
    if (!caseFeuille || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    ouvre(caseFeuille.dataset.champ ?? '', caseFeuille.dataset.libelle ?? '');
  });
  // Échap referme, où que soit le focus (une liste peut le rendre à la page).
  document.addEventListener('keydown', (e) => {
    if (panneau && e.key === 'Escape') ferme();
  });
  // Un clic ailleurs que dans l'éditeur ou sur une case referme.
  document.addEventListener('mousedown', (e) => {
    if (!panneau) return;
    const cible = e.target as HTMLElement;
    if (
      panneau.contains(cible) ||
      cible.closest('[data-champ], [data-ajoute-consigne], [data-ajoute-machine]')
    )
      return;
    ferme();
  });

  return { marque, ferme };
}
