import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';

export function registerGetMessageContacts(server: McpServer, context: ToolContext): void {
  server.registerTool(
    'get_message_contacts',
    {
      title: 'Messagerie — contacts',
      description:
        "Liste les destinataires autorisés par l'établissement pour la messagerie : professeurs, personnels ou entreprises. " +
        'Chaque contact a un `id` et un `type` (`P`, `A`…) à passer à `send_message`. Lecture seule. ' +
        "Les camarades (`eleves`) ne sont pas listés : le contrat de cet annuaire n'est pas documenté de façon assez précise.",
      inputSchema: {
        kind: z
          .enum(['professeurs', 'personnels', 'entreprises'])
          .default('professeurs')
          .describe('Annuaire à lister'),
      },
    },
    async ({ kind }) =>
      runTool(context.sessionBox, async (session) => {
        const contacts = await context.client.getMessageContacts(session, kind);
        return { content: [{ type: 'text', text: JSON.stringify(contacts) }] };
      }),
  );
}
