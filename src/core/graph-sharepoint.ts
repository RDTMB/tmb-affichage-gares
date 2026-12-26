// Accès au SharePoint par Microsoft Graph, au nom d'une APPLICATION Entra ID
// limitée à deux dossiers (Files.SelectedOperations.Selected) : écriture dans
// les bulletins, lecture dans les plannings. `fetch` est injecté : le module
// se teste sans réseau. Aucun corps de réponse n'entre dans un message
// d'erreur : il pourrait porter un jeton.
export interface AccesGraph {
  locataire: string;
  application: string;
  secret: string;
  drive: string;
}

export interface ElementGraph {
  id: string;
  nom: string;
  dossier: boolean;
  modifie_le: string | null;
}

const GRAPH = 'https://graph.microsoft.com/v1.0';

export class ClientGraph {
  private jeton: string | null = null;

  constructor(
    private readonly acces: AccesGraph,
    private readonly aller: typeof fetch,
  ) {}

  private async entetes(): Promise<Record<string, string>> {
    if (this.jeton === null) {
      const r = await this.aller(
        `https://login.microsoftonline.com/${encodeURIComponent(this.acces.locataire)}/oauth2/v2.0/token`,
        {
          method: 'POST',
          body: new URLSearchParams({
            client_id: this.acces.application,
            client_secret: this.acces.secret,
            scope: 'https://graph.microsoft.com/.default',
            grant_type: 'client_credentials',
          }),
        },
      );
      if (!r.ok) throw new Error(`Microsoft refuse la connexion (${r.status}) : secret expiré ?`);
      const jeton = ((await r.json()) as { access_token?: unknown }).access_token;
      if (typeof jeton !== 'string') throw new Error('Microsoft n’a pas rendu de jeton.');
      this.jeton = jeton;
    }
    return { Authorization: `Bearer ${this.jeton}` };
  }

  private element(id: string): string {
    return `${GRAPH}/drives/${encodeURIComponent(this.acces.drive)}/items/${encodeURIComponent(id)}`;
  }

  /** Contenu d'un dossier, TOUTES pages lues. */
  async liste(dossier: string): Promise<ElementGraph[]> {
    const elements: ElementGraph[] = [];
    let url: string | null = `${this.element(dossier)}/children?$top=200`;
    while (url !== null) {
      const r = await this.aller(url, { headers: await this.entetes() });
      if (!r.ok) throw new Error(`Dossier du SharePoint illisible (${r.status}).`);
      const page = (await r.json()) as {
        value?: { id: string; name: string; folder?: object; lastModifiedDateTime?: string }[];
        '@odata.nextLink'?: string;
      };
      for (const e of page.value ?? []) {
        elements.push({
          id: e.id,
          nom: e.name,
          dossier: e.folder !== undefined,
          modifie_le: e.lastModifiedDateTime ?? null,
        });
      }
      url = page['@odata.nextLink'] ?? null;
    }
    return elements;
  }

  async telecharge(id: string): Promise<Uint8Array> {
    const r = await this.aller(`${this.element(id)}/content`, { headers: await this.entetes() });
    if (!r.ok) throw new Error(`Fichier du SharePoint illisible (${r.status}).`);
    return new Uint8Array(await r.arrayBuffer());
  }

  /** Dépose un NOUVEAU fichier. Un fichier du même nom n'est jamais écrasé. */
  async depose(dossier: string, nom: string, octets: Uint8Array): Promise<void> {
    const r = await this.aller(
      `${this.element(dossier)}:/${encodeURIComponent(nom)}:/content?@microsoft.graph.conflictBehavior=fail`,
      {
        method: 'PUT',
        headers: {
          ...(await this.entetes()),
          'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        },
        body: octets as BodyInit,
      },
    );
    if (r.status === 409) {
      throw new Error(`Un autre fichier « ${nom} » existe déjà et n’est pas la version signée.`);
    }
    if (!r.ok) throw new Error(`Dépôt refusé par le SharePoint (${r.status}).`);
    const taille = ((await r.json()) as { size?: unknown }).size;
    if (taille === 0) throw new Error('Dépôt incomplet : le fichier est vide.');
  }
}
