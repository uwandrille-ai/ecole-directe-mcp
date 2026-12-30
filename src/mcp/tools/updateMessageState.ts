import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';
import { schoolYear } from '../schoolYear.js';

const WARNING =
  "ATTENTION : cette action modifie de vrais messages sur le compte École Directe (lu, archivé, supprimé). " +
  "Ne l'appeler que si l'utilisateur a explicitement demandé ce changement. ";

export function registerUpdateMessageState(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'update_message_state',
    {
      title: 'Messagerie — état des messages',
      description:
        WARNING +
        'Marque des messages comme lus ou non lus, les archive ou les désarchive, ou les supprime. ' +
        'Passe par `messages.awp?verbe=put`. `delete` est définitif côté messagerie.',
      inputSchema: {
        messageIds: z.array(z.string().min(1)).min(1).describe('Identifiants donnés par `get_messages`'),
        action: z
          .enum(['mark_read', 'mark_unread', 'archive', 'unarchive', 'delete'])
          .describe('Action à appliquer à tous les messages listés'),
        schoolYear: schoolYear.describe('Année scolaire AAAA-AAAA. Par défaut, l\'année en cours.'),
      },
    },
    async ({ messageIds, action, schoolYear: year }) =>
      runTool(context.sessionBox, async (session) => {
        await context.client.updateMessageState(session, messageIds, action, year);
        return {
          content: [{ type: 'text', text: JSON.stringify({ messageIds, action, ok: true }) }],
        };
      }),
  );
}
