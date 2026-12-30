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
