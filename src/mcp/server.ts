import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { SERVER_ICONS } from './icon.js';
import type { Config } from '../config.js';
import type { EcoleDirecteClient } from '../client/types.js';
import type { SessionBox } from '../client/sessionBox.js';
import type { DownloadLinks } from '../transport/downloadLinks.js';
import { registerGetGrades } from './tools/getGrades.js';
import { registerGetAverages } from './tools/getAverages.js';
import { registerGetDocuments } from './tools/getDocuments.js';
import { registerGetHomework } from './tools/getHomework.js';
import { registerGetTimetable } from './tools/getTimetable.js';
import { registerGetSchoolLife } from './tools/getSchoolLife.js';
import { registerGetClassLife } from './tools/getClassLife.js';
import { registerGetTimeline } from './tools/getTimeline.js';
import { registerGetAuthStatus } from './tools/getAuthStatus.js';
import { registerMarkHomeworkDone } from './tools/markHomeworkDone.js';
import { registerDownloadDocument } from './tools/downloadDocument.js';
import { registerGetMessages } from './tools/getMessages.js';
import { registerReadMessage } from './tools/readMessage.js';
import { registerGetWorkspaceFiles, registerGetWorkspaces } from './tools/getWorkspaces.js';
import { registerGetQcmQuestions, registerGetQcms } from './tools/getQcms.js';
import { registerAnswerQcmQuestion, registerFinishQcm, registerStartQcm } from './tools/qcmActions.js';
import { registerGetMessageContacts } from './tools/getMessageContacts.js';
import { registerSendMessage } from './tools/sendMessage.js';
import { registerUpdateMessageState } from './tools/updateMessageState.js';
import {
  registerCopyCloudItems,
  registerCreateCloudFolder,
  registerDeleteCloudItems,
  registerGetCloudFiles,
  registerMoveCloudItems,
  registerRenameCloudItem,
  registerUploadCloudFile,
} from './tools/cloudTools.js';

export interface ToolContext {
  client: EcoleDirecteClient;
  sessionBox: SessionBox;
  config: Config;
  /**
   * Set by the HTTP transport only: there the file lands on the server, so
   * `download_document` hands back a temporary link instead of a path the
   * caller cannot open. Under stdio the path is local and is returned as is.
   */
  downloadLinks?: Pick<DownloadLinks, 'issue'>;
  /** Told about every tool call once it ends: the HTTP transport feeds the admin journal with it. */
  onToolCall?: (tool: string, ok: boolean, ms: number) => void;
}

/** Times every tool registered from here on and reports how it ended. */
function reportToolCalls(server: McpServer, onToolCall: NonNullable<ToolContext['onToolCall']>): void {
  const register = server.registerTool.bind(server) as (...args: unknown[]) => unknown;
  (server as unknown as { registerTool: (...args: unknown[]) => unknown }).registerTool = (name, config, callback) =>
    register(name, config, async (...args: unknown[]) => {
      const started = Date.now();
      let ok = false;
      try {
        const result = (await (callback as (...a: unknown[]) => Promise<{ isError?: boolean }>)(...args));
        ok = !result?.isError;
        return result;
      } finally {
        onToolCall(String(name), ok, Date.now() - started);
      }
    });
}

export function buildServer(context: ToolContext): McpServer {
  const server = new McpServer({
    name: 'ecoledirecte-mcp',
    title: 'École Directe',
    version: '0.1.0',
    icons: SERVER_ICONS,
  });
  if (context.onToolCall) reportToolCalls(server, context.onToolCall);
  registerGetGrades(server, context);
  registerGetAverages(server, context);
  registerGetHomework(server, context);
  registerGetTimetable(server, context);
  registerGetSchoolLife(server, context);
  registerGetClassLife(server, context);
  registerGetTimeline(server, context);
  registerGetAuthStatus(server, context);
  registerMarkHomeworkDone(server, context);
  registerGetDocuments(server, context);
  registerDownloadDocument(server, context);
  registerGetMessages(server, context);
  registerReadMessage(server, context);
  registerGetMessageContacts(server, context);
  registerSendMessage(server, context);
  registerUpdateMessageState(server, context);
  registerGetWorkspaces(server, context);
  registerGetWorkspaceFiles(server, context);
  registerGetCloudFiles(server, context);
  registerCreateCloudFolder(server, context);
  registerUploadCloudFile(server, context);
  registerRenameCloudItem(server, context);
  registerDeleteCloudItems(server, context);
  registerCopyCloudItems(server, context);
  registerMoveCloudItems(server, context);
  registerGetQcms(server, context);
  registerGetQcmQuestions(server, context);
  registerStartQcm(server, context);
  registerAnswerQcmQuestion(server, context);
  registerFinishQcm(server, context);
  return server;
}
