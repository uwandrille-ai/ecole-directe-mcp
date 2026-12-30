/**
 * Student cloud (not workspace clouds), over direct HTTP.
 *
 * Read listing matches the workspace cloud already used by this server
 * (`/v3/cloud/W/{id}`), on the student path `/v3/cloud/E/{id}`. Writes are
 * limited to contracts documented by Scolup/docsdirecte (`docs/cloud.md`),
 * EduWireApps/ecoledirecte-api-docs, and wrapdirecte's CloudModule:
 *
 *  - list: `POST /v3/cloud/E/{id}.awp?verbe=get` with `{ profondeur: 3 }`,
 *    and `idFolder` for a nested folder (same query key as workspace listing);
 *  - create folder: `POST /v3/cloud/E/{id}.awp?verbe=post` with
 *    `{ parentNode: { id, type: "folder" }, libelle, typeRessource: "folder" }`;
 *  - upload: `POST /v3/televersement.awp?verbe=post&mode=CLOUD&dest={folder}`
 *    as multipart `file`.
 *
 * Further student-cloud writes:
 *  - rename: `POST /v3/cloud/E/{id}.awp?verbe=put` `{ node, newLibelle }`
 *    (EduWireApps/ecoledirecte-api-docs);
 *  - copy: `POST /v3/cloud/E/{id}.awp?verbe=copy` `{ parentNode, clipboard }`
 *    (Scolup/docsdirecte, wrapdirecte);
 *  - delete: `POST /v3/cloud/E/{id}/visibility.awp?verbe=delete` `{ tabNodes }`
 *    (Scolup/docsdirecte, wrapdirecte). EduWireApps documents a different
 *    delete route with TODOs; the visibility route is the one two sources agree on;
 *  - move: wrapdirecte copies, then deletes.
 *
 * Workspace cloud writes (`/v3/cloud/W/{id}`) stay unimplemented: community
 * docs only say that route is "very probably" the same as the student cloud.
 */
import { upload, post } from './edHttp.js';
import { PossiblyExpiredSessionError } from './errors.js';
import type { CloudNodeResult, Session, WorkspaceEntry } from './types.js';

interface RawCloudNode {
  type: string;
  libelle: string;
  date?: string;
  taille?: number;
  id: string;
  isLoaded?: boolean;
  children?: RawCloudNode[];
}

/** `\RNE\E\12345\Cours` → `\Cours`; the root becomes "". */
export function relativeStudentFolder(nodeId: string, accountId: string): string {
  const marker = `\\E\\${accountId}`;
  const at = nodeId.indexOf(marker);
  return at === -1 ? nodeId : nodeId.slice(at + marker.length);
}

export function flattenStudentCloud(root: RawCloudNode, accountId: string): WorkspaceEntry[] {
  const entries: WorkspaceEntry[] = [];
  const walk = (folder: RawCloudNode) => {
    const parent = relativeStudentFolder(folder.id, accountId);
    for (const node of folder.children ?? []) {
      if (node.type === 'folder') {
        const loaded = node.isLoaded !== false;
        entries.push({
          type: 'folder',
          name: node.libelle,
          folder: relativeStudentFolder(node.id, accountId),
          parent,
          date: node.date ?? null,
          sizeBytes: node.taille ?? 0,
          contentsListed: loaded,
        });
        if (loaded) walk(node);
      } else if (node.type === 'file') {
        entries.push({
          type: 'file',
          name: node.libelle,
          fileId: node.id,
          parent,
          date: node.date ?? null,
          sizeBytes: node.taille ?? 0,
        });
      }
    }
  };
  walk(root);
  return entries;
}

function folderQuery(folder?: string): string {
  const query = new URLSearchParams({ verbe: 'get' });
  if (folder) query.set('idFolder', folder.startsWith('\\') ? folder : `\\${folder}`);
  return query.toString();
}

async function fetchCloudRoot(session: Session, folder?: string): Promise<RawCloudNode> {
  const data = await post(session, `/v3/cloud/E/${session.accountId}.awp?${folderQuery(folder)}`, { profondeur: 3 });
  const root = Array.isArray(data) ? (data[0] as RawCloudNode | undefined) : undefined;
  if (!root) {
    throw new PossiblyExpiredSessionError(
      "École Directe n'a renvoyé aucun contenu pour le cloud de l'élève — session probablement expirée.",
    );
  }
  return root;
}

export async function fetchCloudFiles(session: Session, folder?: string): Promise<WorkspaceEntry[]> {
  return flattenStudentCloud(await fetchCloudRoot(session, folder), session.accountId);
}

function mapNode(node: RawCloudNode): CloudNodeResult {
  return {
    type: node.type,
    name: node.libelle,
    id: node.id,
    date: node.date ?? null,
    sizeBytes: node.taille ?? 0,
  };
}

export async function createCloudFolder(session: Session, name: string, folder?: string): Promise<CloudNodeResult> {
  const parent = await fetchCloudRoot(session, folder);
  const data = (await post(session, `/v3/cloud/E/${session.accountId}.awp?verbe=post`, {
    parentNode: { id: parent.id, type: 'folder' },
    libelle: name,
    typeRessource: 'folder',
  })) as RawCloudNode | undefined;
  if (!data || !data.id) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a pas confirmé la création du dossier « ${name} » — session probablement expirée.`,
    );
  }
  return mapNode(data);
}

export async function uploadCloudFile(
  session: Session,
  file: { filename: string; bytes: Uint8Array; mimeType?: string },
  folder?: string,
): Promise<CloudNodeResult> {
  const parent = await fetchCloudRoot(session, folder);
  const query = new URLSearchParams({ verbe: 'post', mode: 'CLOUD', dest: parent.id });
  const data = (await upload(session, `/v3/televersement.awp?${query}`, file)) as RawCloudNode | undefined;
  if (!data || !data.id) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a pas confirmé le téléversement de « ${file.filename} » — session probablement expirée.`,
    );
  }
  return mapNode(data);
}

function walkNodes(root: RawCloudNode): RawCloudNode[] {
  const nodes: RawCloudNode[] = [root];
  for (const child of root.children ?? []) nodes.push(...walkNodes(child));
  return nodes;
}

async function resolveNodes(session: Session, nodeIds: string[]): Promise<RawCloudNode[]> {
  const root = await fetchCloudRoot(session);
  const byId = new Map(walkNodes(root).map((node) => [node.id, node]));
  return nodeIds.map((id) => byId.get(id) ?? { type: 'file', libelle: id.split('\\').pop() || id, id });
}

export async function renameCloudItem(
  session: Session,
  nodeId: string,
  newName: string,
): Promise<{ newId: string; newName: string }> {
  const [node] = await resolveNodes(session, [nodeId]);
  const data = (await post(session, `/v3/cloud/E/${session.accountId}.awp?verbe=put`, {
    node,
    newLibelle: newName,
  })) as { newId?: string; newLibelle?: string } | undefined;
  return { newId: data?.newId ?? nodeId, newName: data?.newLibelle ?? newName };
}

export async function deleteCloudItems(session: Session, nodeIds: string[]): Promise<void> {
  const tabNodes = await resolveNodes(session, nodeIds);
  await post(session, `/v3/cloud/E/${session.accountId}/visibility.awp?verbe=delete`, { tabNodes });
}

export async function copyCloudItems(session: Session, nodeIds: string[], destFolder?: string): Promise<void> {
  const parent = await fetchCloudRoot(session, destFolder);
  const clipboard = await resolveNodes(session, nodeIds);
  await post(session, `/v3/cloud/E/${session.accountId}.awp?verbe=copy`, {
    parentNode: { id: parent.id, type: 'folder' },
    clipboard,
  });
}

export async function moveCloudItems(session: Session, nodeIds: string[], destFolder?: string): Promise<void> {
  await copyCloudItems(session, nodeIds, destFolder);
  await deleteCloudItems(session, nodeIds);
}
