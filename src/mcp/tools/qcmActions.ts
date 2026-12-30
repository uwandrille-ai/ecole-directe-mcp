import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';

const WARNING =
  "ATTENTION : cette action modifie un vrai QCM sur École Directe (visible par le professeur). " +
  "Ne l'appeler que si l'utilisateur a explicitement demandé de ";

const qcmId = z.number().int().positive().describe('`qcmId` donné par `get_qcms` ou `get_qcm_questions`');
const associationId = z.number().int().positive().describe('`associationId` donné par `get_qcms`');
const participantId = z
  .number()
  .int()
  .positive()
  .describe('`participantId` donné par `get_qcm_questions` (`participant.id`)');

export function registerStartQcm(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'start_qcm',
    {
      title: 'Démarrer un QCM',
      description:
        WARNING +
        "démarrer ce QCM. Enregistre la date de début (`debute`), comme quand l'élève clique pour commencer : " +
        'le professeur voit alors « Commencé le ». Renvoie `startedAt`.',
      inputSchema: { qcmId, associationId, participantId },
    },
    async ({ qcmId, associationId, participantId }) =>
      runTool(context.sessionBox, async (session) => {
        const result = await context.client.startQcm(session, qcmId, associationId, participantId);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      }),
  );
}

export function registerAnswerQcmQuestion(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'answer_qcm_question',
    {
      title: 'Répondre à une question de QCM',
      description:
        WARNING +
        'répondre à cette question. Enregistre la réponse à une question. Fournir exactement un parmi : ' +
        '`choiceId` (question `radio`, choix unique ; null pour aucune réponse), `choiceIds` (question `checkbox`, choix multiples), ' +
        'ou `textHoles` (question `textholes`, texte à trous : id de proposition → textes des trous dans l\'ordre). ' +
        '`responseId`, `questionId` et `participantId` viennent de `get_qcm_questions`. Ne termine pas le QCM : appeler `finish_qcm` ensuite. ' +
        'Renvoie `answeredAt`, `result` et `points`.',
      inputSchema: {
        qcmId,
        associationId,
        participantId,
        responseId: z.number().int().positive().describe('`responseId` de la réponse, dans `answers` de `get_qcm_questions`'),
        questionId: z.number().int().positive().describe('`id` de la question (`questions` de `get_qcm_questions`)'),
        choiceId: z.number().int().positive().nullable().optional().describe('Question `radio` : id de la proposition choisie, ou null'),
        choiceIds: z.array(z.number().int().positive()).optional().describe('Question `checkbox` : ids des propositions choisies'),
        textHoles: z
          .record(z.string(), z.array(z.string()))
          .optional()
          .describe('Question `textholes` : id de proposition → textes saisis dans ses trous, dans l\'ordre'),
      },
    },
    async ({ qcmId, associationId, participantId, responseId, questionId, choiceId, choiceIds, textHoles }) =>
      runTool(context.sessionBox, async (session) => {
        try {
          const result = await context.client.answerQcmQuestion(session, qcmId, associationId, participantId, {
            responseId,
            questionId,
            choiceId,
            choiceIds,
            textHoles,
          });
          return { content: [{ type: 'text', text: JSON.stringify(result) }] };
        } catch (error) {
          if (error instanceof Error && error.message.startsWith('Fournir exactement un')) {
            return { isError: true, content: [{ type: 'text', text: error.message }] };
          }
          throw error;
        }
      }),
  );
}

export function registerFinishQcm(server: McpServer, context: ToolContext): void {
  if (context.config.readOnly) return;
  server.registerTool(
    'finish_qcm',
    {
      title: 'Terminer un QCM',
      description:
        WARNING +
        "terminer / rendre ce QCM. Enregistre la date de fin (`fini`) : le QCM est alors rendu et le professeur voit « Terminé le ». " +
        'Renvoie `finishedAt`.',
      inputSchema: { qcmId, associationId, participantId },
    },
    async ({ qcmId, associationId, participantId }) =>
      runTool(context.sessionBox, async (session) => {
        const result = await context.client.finishQcm(session, qcmId, associationId, participantId);
        return { content: [{ type: 'text', text: JSON.stringify(result) }] };
      }),
  );
}
