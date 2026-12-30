import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { ToolContext } from '../server.js';
import { runTool } from '../runTool.js';
import { schoolYear } from '../schoolYear.js';

export function registerGetQcms(server: McpServer, context: ToolContext): void {
  server.registerTool(
    'get_qcms',
    {
      title: 'QCM',
      description:
        "Liste les QCM de l'élève : `qcmId`, `associationId`, `title`, et l'état `status` " +
        "(`not_started`, `in_progress`, `finished`) avec `startedAt` / `finishedAt`. Lecture seule. " +
        'Pour lire les questions, passer `qcmId` et `associationId` à `get_qcm_questions`.',
      inputSchema: {},
    },
    async () =>
      runTool(context.sessionBox, async (session) => {
        const qcms = await context.client.getQcms(session);
        return { content: [{ type: 'text', text: JSON.stringify(qcms) }] };
      }),
  );
}

export function registerGetQcmQuestions(server: McpServer, context: ToolContext): void {
  server.registerTool(
    'get_qcm_questions',
    {
      title: "Questions d'un QCM",
      description:
        "Lit les questions et les choix d'un QCM (textes décodés, HTML retiré), avec l'introduction, " +
        "la conclusion et l'état du participant (`participant.status`). Les images du HTML " +
        "(`questionImages`, `statementImages`, `choices[].images`, `introductionImages`, `conclusionImages`) " +
        "sont conservées à part : URL `https://` ou relative, ou data URI `data:image/...`, avec `alt` si présent. " +
        "L'audio d'une question est dans `audio: { title, src }` (depuis `titreSon` / `srcSon`), ou `null`. " +
        "Ne démarre jamais le QCM et n'enregistre aucune réponse. Attention : c'est la même requête que celle envoyée par École " +
        "Directe quand l'élève ouvre la fenêtre du QCM (avant de cliquer sur « commencer ») ; le " +
        "serveur peut donc créer ou renvoyer la participation. Pour un QCM pas encore terminé, " +
        "préférer ne l'appeler que si l'élève l'accepte.",
      inputSchema: {
        qcmId: z.number().int().positive().describe('`qcmId` donné par `get_qcms`'),
        associationId: z.number().int().positive().describe('`associationId` donné par `get_qcms`'),
        schoolYear: schoolYear.describe('Année scolaire AAAA-AAAA (`anneeQCMs`). Par défaut, l\'année en cours.'),
      },
    },
    async ({ qcmId, associationId, schoolYear: year }) =>
      runTool(context.sessionBox, async (session) => {
        const detail = await context.client.getQcmQuestions(session, qcmId, associationId, year);
        return { content: [{ type: 'text', text: JSON.stringify(detail) }] };
      }),
  );
}
