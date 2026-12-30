import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';

const WRITE_WARNING =
  "ATTENTION : cette action modifie le vrai cloud École Directe de l'élève. " +
  "Ne l'appeler que si l'utilisateur a explicitement demandé cette modification. ";

export function registerGetCloudFiles(server: McpServer, context: ToolContext): void {
  server.registerTool(
    'get_cloud_files',
    {
      title: 'Cloud élève',
      description:
        "Liste les dossiers et fichiers du cloud personnel de l'élève. Les dossiers profonds ont `contentsListed: false` : " +
        'rappeler l\'outil avec leur `folder`. Pour télécharger un fichier, passer son `fileId` à `download_document` avec `fileType: "CLOUD"`. Lecture seule.',
      inputSchema: {
        folder: z
          .string()
          .optional()
          .describe('Dossier à lister, tel que donné par `folder` (ex: "\\\\Cours"). Par défaut, la racine.'),
      },
    },
    async ({ folder }) =>
      runTool(context.sessionBox, async (session) => {
        const entries = await context.client.getCloudFiles(session, folder);
        return { content: [{ type: 'text', text: JSON.stringify(entries) }] };
      }),
  );
}

export function registerCreateCloudFolder(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'create_cloud_folder',
    {
      title: 'Cloud — créer un dossier',
      description:
        WRITE_WARNING +
        "Crée un dossier dans le cloud personnel de l'élève. `folder` est le dossier parent (`get_cloud_files`) ; omis = racine.",
      inputSchema: {
        name: z.string().min(1).describe('Nom du nouveau dossier'),
        folder: z.string().optional().describe('Dossier parent, tel que donné par `get_cloud_files`. Par défaut, la racine.'),
      },
    },
    async ({ name, folder }) =>
      runTool(context.sessionBox, async (session) => {
        const created = await context.client.createCloudFolder(session, name, folder);
        return { content: [{ type: 'text', text: JSON.stringify(created) }] };
      }),
  );
}

export function registerUploadCloudFile(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'upload_cloud_file',
    {
      title: 'Cloud — téléverser un fichier',
      description:
        WRITE_WARNING +
        "Téléverse un fichier dans le cloud personnel de l'élève. Fournir `contentBase64` + `filename`, ou `path` vers un fichier local. " +
        '`folder` est le dossier de destination (`get_cloud_files`) ; omis = racine.',
      inputSchema: {
        filename: z.string().optional().describe('Nom du fichier côté École Directe. Obligatoire avec `contentBase64`.'),
        contentBase64: z.string().optional().describe('Contenu du fichier, encodé en base64'),
        path: z.string().optional().describe('Chemin local d\'un fichier à téléverser (stdio)'),
        folder: z.string().optional().describe('Dossier de destination. Par défaut, la racine.'),
        mimeType: z.string().optional(),
      },
    },
    async ({ filename, contentBase64, path, folder, mimeType }) =>
      runTool(context.sessionBox, async (session) => {
        try {
          const file = await resolveUpload(filename, contentBase64, path, mimeType);
          const uploaded = await context.client.uploadCloudFile(session, file, folder);
          return { content: [{ type: 'text', text: JSON.stringify(uploaded) }] };
        } catch (error) {
          if (error instanceof Error && /Fournir|fichier local|filename/.test(error.message)) {
            return { isError: true, content: [{ type: 'text', text: error.message }] };
          }
          throw error;
        }
      }),
  );
}

export function registerRenameCloudItem(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'rename_cloud_item',
    {
      title: 'Cloud — renommer',
      description:
        WRITE_WARNING +
        "Renomme un fichier ou un dossier du cloud personnel. `nodeId` est l'`id` / `fileId` renvoyé par `get_cloud_files`.",
      inputSchema: {
        nodeId: z.string().min(1).describe('Chemin UNC du nœud (`fileId` ou id de dossier)'),
        newName: z.string().min(1).describe('Nouveau nom'),
      },
    },
    async ({ nodeId, newName }) =>
      runTool(context.sessionBox, async (session) => {
        const result = await context.client.renameCloudItem(session, nodeId, newName);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      }),
  );
}

export function registerDeleteCloudItems(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'delete_cloud_items',
    {
      title: 'Cloud — supprimer',
      description:
        WRITE_WARNING +
        "Envoie des fichiers ou dossiers du cloud personnel à la corbeille (`visibility.awp?verbe=delete`).",
      inputSchema: {
        nodeIds: z.array(z.string().min(1)).min(1).describe('Chemins UNC des nœuds à supprimer'),
      },
    },
    async ({ nodeIds }) =>
      runTool(context.sessionBox, async (session) => {
        await context.client.deleteCloudItems(session, nodeIds);
        return { content: [{ type: 'text', text: JSON.stringify({ nodeIds, ok: true }) }] };
      }),
  );
}

export function registerCopyCloudItems(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'copy_cloud_items',
    {
      title: 'Cloud — copier',
      description:
        WRITE_WARNING +
        "Copie des nœuds du cloud personnel vers `destFolder` (racine si omis).",
      inputSchema: {
        nodeIds: z.array(z.string().min(1)).min(1),
        destFolder: z.string().optional().describe('Dossier de destination relatif. Par défaut, la racine.'),
      },
    },
    async ({ nodeIds, destFolder }) =>
      runTool(context.sessionBox, async (session) => {
        await context.client.copyCloudItems(session, nodeIds, destFolder);
        return { content: [{ type: 'text', text: JSON.stringify({ nodeIds, destFolder: destFolder ?? '', ok: true }) }] };
      }),
  );
}

export function registerMoveCloudItems(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'move_cloud_items',
    {
      title: 'Cloud — déplacer',
      description:
        WRITE_WARNING +
        "Déplace des nœuds du cloud personnel : copie vers `destFolder`, puis suppression de l'original.",
      inputSchema: {
        nodeIds: z.array(z.string().min(1)).min(1),
        destFolder: z.string().optional().describe('Dossier de destination relatif. Par défaut, la racine.'),
      },
    },
    async ({ nodeIds, destFolder }) =>
      runTool(context.sessionBox, async (session) => {
        await context.client.moveCloudItems(session, nodeIds, destFolder);
        return { content: [{ type: 'text', text: JSON.stringify({ nodeIds, destFolder: destFolder ?? '', ok: true }) }] };
      }),
  );
}

async function resolveUpload(
  filename: string | undefined,
  contentBase64: string | undefined,
  path: string | undefined,
  mimeType: string | undefined,
): Promise<{ filename: string; bytes: Uint8Array; mimeType?: string }> {
  const hasBase64 = contentBase64 !== undefined;
  const hasPath = path !== undefined;
  if (hasBase64 === hasPath) {
    throw new Error('Fournir exactement un parmi `contentBase64` ou `path`.');
  }
  if (hasBase64) {
    if (!filename) throw new Error('`filename` est obligatoire avec `contentBase64`.');
    return { filename, bytes: Uint8Array.from(Buffer.from(contentBase64, 'base64')), mimeType };
  }
  const bytes = new Uint8Array(await readFile(path!));
  return { filename: filename || basename(path!), bytes, mimeType };
}
