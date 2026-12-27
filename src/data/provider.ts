// Interface unique d'accès aux données (docs/02 §1) : AUCUN appel Supabase
// hors de src/data/. Implémentations : MockProvider (démo/tests), puis
// SupabaseProvider (phase 1, étape 5) et ApiProvider (phase 2, étape 10).
import type { CorrectionParam } from '../core/params';
import type {
  AccesCourse,
  AffectationPlanning,
  Affluence,
  Ciel,
  Circulation,
  EcranInfo,
  EntreeJournal,
  EtatGuetteur,
  FiltreJournal,
  GareId,
  Grille,
  Jour,
  Machine,
  Media,
  MediaMeta,
  Message,
  MetadonneesGrille,
  ModeleMessage,
  Motif,
  NiveauAffluence,
  Onglet,
  OptionsEnregistrementGrille,
  Params,
  Perturbation,
  PassageGrille,
  Profil,
  ResumeBulletin,
  BulletinManuel,
  Role,
  Roulement,
  SaisieBulletin,
  SectionJour,
  Session,
  TerminusFlag,
  TrainRoulement,
  User,
  VisaBulletin,
  LigneJournalBulletin,
  ResultatPrevenir,
  VisibiliteOnglets,
} from '../core/types';
import type { EtatDoubleAuth, InscriptionDoubleAuth } from '../core/double-auth';

/** Réglages propres à un poste, renvoyés par le signal de vie. */
export interface ReglagesPoste {
  /** Veille de nuit propre ; null = le poste suit le réglage global. */
  veille: { debut: string; fin: string } | null;
  /** Vitesse du bandeau propre (px/s) ; null = réglage global. */
  vitesse_ticker_px_s: number | null;
}

export interface DataProvider {
  /**
   * Grilles ACTIVES (écrans, génération des journées). Elles vivent en base
   * (table `grilles`, importées depuis l'Excel exploitation en supervision) ;
   * le mock les lit dans les JSON de référence. Le service en vigueur à une
   * date se déduit par `serviceActif()` (src/core/horaires.ts).
   */
  getGrilles(): Promise<Grille[]>;
  /** TOUTES les grilles, actives ou non, avec leurs métadonnées (onglet Horaires). */
  listGrilles(): Promise<Grille[]>;
  /**
   * Enregistre une NOUVELLE grille, active par défaut. Une version existante
   * n'est jamais écrasée : l'appel échoue, l'import crée alors « …-v2 ».
   */
  saveGrille(g: Grille, options?: OptionsEnregistrementGrille): Promise<void>;
  /** Active ou désactive une grille (une grille désactivée peut être réactivée ou supprimée). */
  setGrilleActive(version: string, actif: boolean): Promise<void>;
  /**
   * SUPPRIME définitivement une grille (aucun retour arrière). DEUX garde-fous,
   * tenus ICI et non dans l'interface — règle : src/core/suppression-grille.ts :
   *  1. REFUS si la grille est ACTIVE (désactiver d'abord) ;
   *  2. REFUS si une journée générée d'AUJOURD'HUI (Europe/Paris) ou à venir la
   *     référence : le message liste les dates (10 premières, puis « et N
   *     autres ») et dit de les réinitialiser d'abord. Les journées passées ne
   *     bloquent pas.
   * Échoue bruyamment si rien n'a été supprimé (droits insuffisants : RLS
   * filtre, elle ne lève pas). « Corriger » ne passe PAS par ici : la
   * correction est le geste qui remplace la grille d'origine.
   */
  supprimerGrille(version: string): Promise<void>;
  /**
   * Supprime la grille que remplace une CORRECTION (« …-v2 » → « …-v3 »). Les
   * deux garde-fous de supprimerGrille ne s'appliquent PAS : la grille
   * d'origine est active et des journées à venir peuvent la référencer — c'est
   * le geste même du remplacement. Le seul filet : `par`, la grille qui la
   * remplace, doit exister et être ACTIVE (règle : refusRemplacementGrille).
   */
  supprimerGrilleRemplacee(version: string, par: string): Promise<void>;
  /**
   * Dates (« AAAA-MM-JJ », triées) des journées générées, à partir de `depuis`
   * (incluse), qui référencent cette grille — celles qui bloquent sa suppression.
   */
  listJoursUtilisantGrille(version: string, depuis: string): Promise<string[]>;
  /**
   * Modifie EN PLACE les seules métadonnées d'une grille (nom, dates de
   * validité, commentaire), avec trace au journal d'exploitation. Le contenu
   * n'est jamais réécrit : une correction d'heures passe par saveGrille().
   */
  updateGrilleMetadonnees(version: string, meta: MetadonneesGrille): Promise<void>;
  /** Dates (« YYYY-MM-DD », bornes incluses) dont la journée existe déjà en base. */
  listJoursGeneres(du: string, au: string): Promise<string[]>;
  /**
   * Circulations + drapeaux du jour (terminus…).
   *
   * `creerSiAbsent` autorise la CRÉATION de la journée quand elle n'existe pas
   * encore en base. Le défaut est de NE PAS créer, et ce sens compte : une
   * surface d'AFFICHAGE ne doit jamais écrire. L'aperçu de la supervision
   * ouvre `ecran.html` dans le même navigateur, donc avec la session du
   * superviseur : avec le défaut inverse, cliquer « Aperçu » sur une journée
   * non ouverte la créait, ce qui effaçait le bandeau « journée non
   * confirmée » pour les vrais écrans en gare — une alerte détruite en la
   * regardant. Un futur appelant qui oublie l'option ne pourra pas écrire par
   * inadvertance ; c'est l'inverse qui a produit ce défaut.
   *
   * Seule la supervision passe `{ creerSiAbsent: true }`.
   *
   * `avecCommanditaire` ajoute `circulations.commanditaire`. Comme
   * `avecSignature` sur l'affluence, ce n'est pas un confort : la colonne est
   * RETIRÉE à `anon` en base, et une lecture d'écran qui la demanderait
   * échouerait — « permission denied for column commanditaire », les six
   * gares en même temps. Seule la supervision la passe.
   */
  getJour(
    date: string,
    options?: { creerSiAbsent?: boolean; avecCommanditaire?: boolean },
  ): Promise<Jour>;
  /**
   * Machines qu'une journée PAS ENCORE OUVERTE reprendrait à sa création :
   * celles de la dernière journée antérieure qui en a (`machinesReprises`).
   * LECTURE SEULE : le bulletin les montre avant l'ouverture (« ce qu'on voit
   * est ce qu'on obtient », 13/12/2026). null = aucune.
   */
  getMachinesAReprendre(date: string): Promise<string[] | null>;
  getMessages(gare: GareId): Promise<Message[]>;
  /**
   * AFFLUENCE du jour (table `affluence`) : toutes les déclarations de la
   * date, écrans comme supervision. Seuls les trains DÉCLARÉS y figurent —
   * l'absence de ligne vaut « places disponibles ».
   *
   * `avecSignature` ajoute `maj_par` / `maj_le`. Ce n'est PAS un confort :
   * `anon` — donc les écrans de gare — n'a pas la lecture de ces colonnes,
   * qui portent l'adresse de l'agent. Les demander depuis un écran ferait
   * échouer la requête entière. Seule la supervision, authentifiée, les
   * demande : deux rôles écrivent au même endroit, chacun doit voir la main
   * de l'autre.
   */
  getAffluence(date: string, options?: { avecSignature?: boolean }): Promise<Affluence[]>;
  /**
   * Déclare (ou lève) le remplissage d'un train. `null` SUPPRIME la ligne :
   * remettre un train à la normale n'est pas un troisième niveau.
   *
   * Écriture IMMÉDIATE, hors brouillon et hors « Publier » — même exception
   * assumée, et même raison, que `confirmerDepartSup` : on constate au
   * guichet qu'on ne vend plus, avec des voyageurs déjà sur le quai. En
   * contrepartie l'échec est dit franchement, et l'écran de saisie conserve
   * l'état précédent.
   */
  setAffluence(date: string, numero: number, niveau: NiveauAffluence | null): Promise<void>;
  /** URLs + durées des médias ACTIFS ciblant la gare (écrans). */
  // --- Bulletin journalier (docs/01 §2.13) -------------------------------
  // Trois tables FERMÉES à `anon` : seule la supervision connectée les lit
  // (droit `bulletin.lire`) ; `bulletin` (admin, supervision) écrit.
  /** Affectations du planning d'exploitation entre deux dates incluses. */
  listAffectationsPlanning(du: string, au: string): Promise<AffectationPlanning[]>;
  /**
   * IMPORT : remplace les affectations des `dates` (et seulement elles) par
   * `lignes`. Une date absente du fichier garde les siennes. Si l'insertion
   * échoue après la suppression, ce qui a été supprimé est RESTAURÉ.
   */
  remplacerAffectationsPlanning(dates: string[], lignes: AffectationPlanning[]): Promise<void>;
  /** Saisie du bulletin d'une date, ou null s'il n'a jamais été touché. */
  getBulletin(date: string): Promise<SaisieBulletin | null>;
  /** Dernier bulletin AVANT cette date (la « veille », jours de repos sautés). */
  getBulletinPrecedent(date: string): Promise<SaisieBulletin | null>;
  /** Enregistre la saisie (upsert). Signatures posées par la base. */
  saveBulletin(s: SaisieBulletin): Promise<void>;
  // --- Dossiers et visa (18/12/2026) --------------------------------------
  /** Bulletins enregistrés entre deux dates incluses, sans leur contenu. */
  listResumesBulletins(du: string, au: string): Promise<ResumeBulletin[]>;
  /** Bulletins faits à la main, signés manuellement (sans leur contenu). */
  listBulletinsManuels(): Promise<BulletinManuel[]>;
  /** Verse le Word d'origine d'un bulletin fait à la main (droit `bulletin`). */
  verserBulletinManuel(m: BulletinManuel, contenu: string): Promise<void>;
  /** Le Word d'origine d'un bulletin manuel, en base64 ; null s'il n'y en a pas. */
  getContenuBulletinManuel(date: string): Promise<string | null>;
  /** Visa d'une date ; null si le bulletin n'a jamais été enregistré. */
  getVisaBulletin(date: string): Promise<VisaBulletin | null>;
  /**
   * SIGNE le bulletin d'une date (rôle `responsable`). `contenu` = ce que la
   * feuille imprime à cet instant. Qui, quand et la version sont posés par la
   * base ; le bulletin doit déjà être enregistré.
   */
  signerBulletin(date: string, contenu: object): Promise<void>;
  /** Retire la signature sans toucher au contenu (rôle `responsable`). */
  retirerSignatureBulletin(date: string): Promise<void>;
  /** Journal des visas d'une date, du plus ancien au plus récent (lecture). */
  getJournalBulletin(date: string): Promise<LigneJournalBulletin[]>;
  /**
   * Prévient par courriel le responsable d'exploitation que le bulletin de
   * cette date est prêt à signer (fonction `prevenir-responsable`). Le
   * bulletin doit être enregistré et pas encore signé.
   */
  prevenirResponsable(date: string): Promise<ResultatPrevenir>;
  /**
   * Après une signature : écrit à la personne qui avait prévenu le responsable
   * (même fonction). Rend les noms avertis, vide si personne n'avait prévenu.
   * Un échec ne remet JAMAIS la signature en cause.
   */
  avertirSignature(date: string): Promise<string[]>;

  // --- Double authentification (préparée le 21/12/2026, non active) ------
  /** Niveau de la session et application enregistrée (lecture). */
  getDoubleAuth(): Promise<EtatDoubleAuth>;
  /** Enregistre une NOUVELLE application d'authentification : renvoie le QR code. */
  inscrireDoubleAuth(): Promise<InscriptionDoubleAuth>;
  /** Vérifie un code : la session passe au niveau aal2. */
  verifierDoubleAuth(facteur: string, code: string): Promise<void>;
  /** Image de signature DU COMPTE connecté (PNG en `data:`), ou null. */
  getMaSignature(): Promise<string | null>;
  /** Enregistre ou, avec null, supprime l'image de signature du compte. */
  saveMaSignature(image: string | null): Promise<void>;
  /** Table « roulement → train(s) », tous services. */
  listRoulements(): Promise<Roulement[]>;
  /** Règle la liste des trains d'un roulement EXISTANT (les libellés sont fixes). */
  saveRoulement(
    service: Roulement['service'],
    libelle: string,
    trains: TrainRoulement[],
  ): Promise<void>;
  getMedias(gare: GareId): Promise<Media[]>;
  /** TOUS les médias, y compris désactivés (supervision). */
  listMedias(): Promise<Media[]>;
  /** Météo, veille nuit, durées, motifs, machines. */
  getParams(): Promise<Params>;
  /** Temps réel : rappelé à chaque changement ; retourne la désinscription. */
  onChange(cb: () => void): () => void;
  /**
   * Signal de vie. Retourne les réglages PROPRES au poste — veille de nuit et
   * vitesse du bandeau, null = il suit le global : l'écran les applique sans
   * rechargement, au plus tard au cycle suivant.
   */
  heartbeat(e: EcranInfo): Promise<ReglagesPoste>;
  /**
   * Vitesse du bandeau propre à un poste (px/s), null = retour au réglage
   * global. Même modèle que `saveVeilleEcran`.
   */
  saveVitesseEcran(id: string, px_s: number | null): Promise<void>;

  // — supervision (session requise) —
  signIn(email: string, mdp: string): Promise<Session>;
  /**
   * DÉCONNEXION (E-01). Elle n'existait pas : le bouton « Quitter » vidait
   * `sessionStorage` et rechargeait la page, mais aucun `signOut` n'était
   * appelé nulle part dans `src/`. Le jeton de rafraîchissement de Supabase
   * vit dans `localStorage`, pas dans `sessionStorage` : la session
   * survivait donc à la sortie, sur un poste de gare éventuellement partagé,
   * et il suffisait de recharger la supervision pour y rentrer.
   *
   * Le fournisseur doit AUSSI oublier ce qu'il garde en mémoire du compte —
   * profil et rôles. C'était déjà le défaut I-10, corrigé pour `signIn` et
   * jamais pour la sortie.
   */
  signOut(): Promise<void>;
  /**
   * true si une session est mémorisée sur CE poste. Lecture locale : sert à
   * décider, à l'ouverture de la page, s'il y a une session à fermer (garde du
   * poste partagé, src/core/garde-session.ts) — sans quoi une première visite
   * afficherait « reconnectez-vous » à quelqu'un qui ne s'est jamais connecté.
   */
  sessionPresente(): Promise<boolean>;
  /**
   * Prévient quand la session se ferme SANS que cette page l'ait demandé :
   * fermée par le serveur (durée maximale), ou depuis un autre onglet du même
   * poste. La page n'a alors plus aucun droit d'écriture, et doit le dire au
   * lieu de laisser l'agent saisir dans le vide. Retourne la désinscription.
   */
  onSessionFermee(cb: () => void): () => void;
  /**
   * Rôles CUMULABLES de l'agent connecté (src/core/roles.ts). Un droit est
   * accordé si au moins l'un d'eux le donne ; le tableau peut être vide.
   */
  getRoles(): Promise<Role[]>;
  /** Profil complet de l'agent connecté ; lève si la session ou le profil manque. */
  getProfil(): Promise<Profil>;
  genererJour(date: string): Promise<void>;
  /** Supprime les circulations de la date et régénère depuis la grille en vigueur. */
  reinitialiseJour(date: string): Promise<void>;
  saveCirculation(c: Circulation): Promise<void>;
  /**
   * Écriture groupée (action de masse sur les facultatifs) : même chemin que
   * l'écriture unitaire — création de la journée si besoin — et échec bruyant
   * si le nombre de lignes réellement écrites ne correspond pas.
   */
  saveCirculations(cs: Circulation[]): Promise<void>;
  /** Crée la rotation d'un train supplémentaire (montée impaire + descente n+1). */
  creerTrainSup(date: string, montee: Circulation, descente: Circulation): Promise<void>;
  /**
   * Supprime la rotation d'un train supplémentaire. REFUSÉ si le train n'est
   * pas supplémentaire : un train de grille ne se supprime pas, il se met au
   * statut « supprimé ».
   */
  supprimerTrainSup(date: string, numeroMontee: number): Promise<void>;
  /**
   * DÉPART RÉEL constaté d'une descente supplémentaire : écrit l'heure et les
   * passages recalculés. Écriture IMMÉDIATE, hors brouillon — voir
   * `confirmeDepartSup()` dans supervision.ts pour la raison.
   */
  confirmerDepartSup(
    date: string,
    numeroDescente: number,
    departReel: string,
    passages: PassageGrille[],
  ): Promise<void>;
  /**
   * ACCÈS d'une course (docs/01 §2.12), et le commanditaire qui l'accompagne.
   *
   * PORTE UNIQUE, pour les deux rôles autorisés. Elle n'écrit QUE ces deux
   * colonnes : côté base c'est une fonction SECURITY DEFINER, seule voie par
   * laquelle `admin` — qui n'a aucune politique RLS sur une circulation de
   * grille — peut privatiser un TRAIN 11. Faire passer la supervision par la
   * même porte n'est pas une précaution de plus : c'est ce qui évite d'avoir
   * DEUX règles d'écriture à tenir d'accord pour la même commande.
   *
   * UNE SEULE LIGNE : la montée et la descente se privatisent séparément
   * (décision du 12/09/2026), et propager à la course appariée retirerait
   * justement le cas qui motive le lot.
   */
  setAccesCourse(
    date: string,
    numero: number,
    acces: AccesCourse,
    commanditaire: string | null,
  ): Promise<void>;
  /**
   * GUICHET : retarde, supprime ou rétablit un train du jour, ou une rotation
   * (montée puis descente) d'un seul geste. Écriture IMMÉDIATE, comme
   * l'affluence. Porte unique du rôle `caisse` : côté base, une fonction qui
   * n'écrit que le statut, le retard et le motif.
   */
  declarerPerturbation(date: string, p: Perturbation): Promise<void>;
  setTerminusBellevue(date: string, v: TerminusFlag): Promise<void>;
  /**
   * SECTION EXPLOITÉE du jour (travaux) et message des gares fermées.
   * « Terminus Bellevue » reste une écriture distincte : il agit sur la
   * colonne Terminus des circulations, la section sur la journée elle-même.
   */
  setSectionJour(date: string, section: SectionJour): Promise<void>;
  /**
   * MACHINES DU JOUR (`jours.machines`, liste ORDONNÉE ; null = non
   * choisies). N'écrit QUE la liste : les rames recalculées partent par
   * `saveCirculations`, dans la même publication.
   */
  setMachinesJour(date: string, machines: string[] | null): Promise<void>;
  saveMessage(m: Message): Promise<void>;
  deleteMessage(id: string): Promise<void>;
  uploadMedia(file: File, meta: MediaMeta): Promise<void>;
  saveMedia(m: Media): Promise<void>;
  deleteMedia(id: string): Promise<void>;
  saveParams(p: Partial<Params>): Promise<void>;
  saveMachine(m: Machine): Promise<void>;
  deleteMachine(nom: string): Promise<void>;
  saveMotif(m: Motif): Promise<void>;
  deleteMotif(fr: string): Promise<void>;
  saveCiel(c: Ciel): Promise<void>;
  deleteCiel(fr: string): Promise<void>;
  /** Bibliothèque de messages préenregistrés (lecture : tout compte connecté). */
  getModelesMessages(): Promise<ModeleMessage[]>;
  /** Écriture réservée au rôle admin (RLS). */
  saveModeleMessage(m: ModeleMessage): Promise<void>;
  deleteModeleMessage(id: string): Promise<void>;
  /** Comptes et leurs rôles. Un rôle non attribuable par l'agent reste visible, jamais modifiable. */
  listUsers(): Promise<User[]>;
  /** Nom et activation UNIQUEMENT : les rôles passent par setRolesUser(). */
  saveUser(u: User): Promise<void>;
  /**
   * Applique l'ensemble de rôles voulu pour un compte : la différence est
   * traduite en attributions puis en retraits, dans CET ordre — la base refuse
   * de laisser un rôle protégé sans détenteur, un échange doit donc toujours
   * commencer par donner.
   */
  setRolesUser(user_id: string, roles: Role[]): Promise<void>;
  /**
   * Onglets visibles par rôle (table `onglets_par_role`). `null` = réglage
   * INDISPONIBLE — base injoignable, table absente ou vide : l'appelant
   * retombe alors sur la matrice du code (`ongletsVisibles()`).
   *
   * ⚠ Ce réglage ne peut que RETRANCHER. Il n'accorde rien : RLS refuse
   * exactement ce qu'elle refusait. Voir src/core/roles.ts.
   */
  getOngletsParRole(): Promise<VisibiliteOnglets>;
  /**
   * Rend un onglet visible à un rôle, ou le masque. Un geste = une ligne, donc
   * une ligne de journal : accorder et masquer ne se confondent jamais.
   * La base refuse le masquage qui fermerait le dernier accès à l'onglet
   * Utilisateurs (déclencheur de contrainte différé).
   */
  setOngletRole(role: Role, onglet: Onglet, visible: boolean): Promise<void>;
  /** Suppression définitive (Edge Function — clé secrète jamais côté front). */
  deleteUser(user_id: string): Promise<void>;
  /** Création par invitation email (Edge Function — clé secrète jamais côté front). */
  inviteUser(email: string, nom: string, roles: Role[]): Promise<void>;
  /**
   * Envoie le lien « mot de passe oublié » ; la personne revient sur la page
   * de supervision qui lui propose alors d'en choisir un nouveau.
   */
  resetMotDePasse(email: string): Promise<void>;
  /**
   * Enregistre le mot de passe de la session ouverte par un lien reçu par
   * e-mail (invitation ou réinitialisation).
   */
  definirMotDePasse(mdp: string): Promise<void>;
  /** Traduction FR → EN (Edge Function DeepL ; null = service indisponible, repli local). */
  traduire(texteFr: string): Promise<string | null>;
  logPublication(resume: string): Promise<void>;
  /** Horodatage de la dernière publication, tous postes confondus (null si aucune). */
  dernierePublication(): Promise<string | null>;
  /** Journal d'exploitation : lecture seule, antéchronologique. */
  listJournal(filtre: FiltreJournal): Promise<EntreeJournal[]>;
  listEcrans(): Promise<EcranInfo[]>;
  /**
   * Déclaration préalable d'un poste (administrateur). Un écran ne peut plus
   * s'inscrire lui-même : l'INSERT anonyme est interdit par RLS. Sans
   * déclaration, son signal de vie ne touche aucune ligne.
   */
  declareEcran(e: Pick<EcranInfo, 'id' | 'gare' | 'type'>): Promise<void>;
  demanderRechargement(id: string): Promise<void>;
  /** Veille propre à un écran ; `null, null` = retour au réglage global. */
  saveVeilleEcran(id: string, debut: string | null, fin: string | null): Promise<void>;
  /** Retire un écran de la liste (poste remplacé, identifiant obsolète). */
  oublierEcran(id: string): Promise<void>;
  /**
   * Met un poste SOUS ou HORS surveillance du guetteur. Hors surveillance, son
   * silence ne déclenche plus d'alerte : c'est le cas du Nid d'Aigle l'hiver,
   * d'un poste déposé ou en atelier. Rien d'autre ne change — il reste
   * déclaré, réglable, et visible en supervision.
   */
  saveSurveillanceEcran(id: string, surveille: boolean): Promise<void>;
  /**
   * Ce que le guetteur a fait, et quand : l'heure de son dernier passage et
   * les épisodes de panne en cours. LECTURE SEULE — seule l'Edge Function
   * `alerte-ecrans` écrit ces deux tables, avec la clé secrète.
   *
   * L'heure du dernier passage est ce qui distingue un guetteur qui DORT d'un
   * guetteur qui n'a rien à dire : sans elle, une tâche planifiée inerte
   * ressemble trait pour trait à une flotte en bonne santé.
   */
  getSurveillance(): Promise<EtatGuetteur>;
  /**
   * Écart mesuré entre l'horloge du POSTE et celle du serveur, en
   * millisecondes ; positif = le poste est en avance. `null` = aucune mesure
   * depuis le chargement.
   *
   * Le Raspberry n'a pas de pile : à froid il repart sur une date
   * fantaisiste, et un compte à rebours calculé sur une horloge fausse fait
   * partir des voyageurs. La mesure ne coûte AUCUNE requête — elle lit
   * l'en-tête `Date` des réponses que l'application demande déjà.
   */
  ecartHorlogeMs(): number | null;
  /**
   * Ce que le DERNIER `getParams()` a dû CORRIGER, ou un tableau vide.
   *
   * Hors bande, comme `ecartHorlogeMs()` : la lecture des paramètres rend des
   * valeurs sûres, et cette liste dit à quel PRIX. Sans elle, l'assainissement
   * réparait la panne en silence — la cause demeurait, et le cas se
   * reproduisait sans que quiconque sache qu'il s'était produit.
   *
   * Seule la SUPERVISION la lit : un écran de gare n'a personne devant lui
   * pour corriger un paramètre, et le voyageur n'a que faire de savoir que la
   * durée d'affichage était à 9 000 s en base.
   */
  correctionsParams(): CorrectionParam[];
}
