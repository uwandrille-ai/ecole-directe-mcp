import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';
import { schoolYear } from '../schoolYear.js';

const WARNING =
  "ATTENTION : cette action envoie un vrai message sur École Directe, visible par les destinataires (professeurs, personnels…). " +
  "Ne l'appeler que si l'utilisateur a explicitement demandé d'envoyer ou de répondre à ce message. ";

export function registerSendMessage(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'send_message',
    {
      title: 'Messagerie — envoyer',
      description:
        WARNING +
        'Envoie un message, ou répond à un message existant (`replyToMessageId`). ' +
        'Les destinataires viennent de `get_message_contacts` (`id` + `type`). ' +
        'Pour une réponse, omettre `recipients` répond à l\'expéditeur. `draft: true` enregistre un brouillon sans envoyer.',
      inputSchema: {
        subject: z.string().describe('Objet du message. Pour une réponse, vide = « Re: » + objet d\'origine.'),
        body: z.string().min(1).describe('Corps du message, en texte brut'),
        recipients: z
          .array(
            z.object({
              id: z.number().int().positive(),
              type: z.string().min(1).describe('`P` professeur, `A` personnel, `E` élève…'),
              lastName: z.string().optional(),
              firstName: z.string().optional(),
              civility: z.string().optional(),
              toCcCci: z.enum(['to', 'cc', 'cci']).optional(),
            }),
          )
          .optional()
          .describe('Destinataires. Obligatoire pour un nouveau message.'),
        replyToMessageId: z.string().optional().describe('Identifiant du message auquel répondre, donné par `get_messages`'),
        draft: z.boolean().optional().describe('true : enregistrer dans Brouillons sans envoyer'),
        schoolYear: schoolYear.describe('Année scolaire AAAA-AAAA. Par défaut, l\'année en cours.'),
      },
    },
    async ({ subject, body, recipients, replyToMessageId, draft, schoolYear: year }) =>
      runTool(context.sessionBox, async (session) => {
        try {
          const result = await context.client.sendMessage(session, {
            subject,
            body,
            recipients,
            replyToMessageId,
            draft,
            schoolYear: year,
          });
          return { content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (error) {
          if (error instanceof Error && /destinataire|objet du message|n'accepte pas|expéditeur/.test(error.message)) {
            return { isError: true, content: [{ type: 'text', text: error.message }] };
          }
          throw error;
        }
      }),
  );
}
