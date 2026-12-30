import type {
  AuthStatus,
  ClassLifeSummary,
  DownloadResult,
  EcoleDirecteClient,
  Grade,
  HomeworkReport,
  PeriodAverages,
  SchoolDocument,
  LoginCredentials,
  MessageDetail,
  MessageFolder,
  MessageSummary,
  SchoolLifeEntry,
  Session,
  TimelineEntry,
  TimetableSlot,
  TwoFactorChallenge,
  Workspace,
  QcmSummary,
  QcmDetail,
  QcmAnswerInput,
  QcmAnswerResult,
  WorkspaceEntry,
  MessageContact,
  MessageContactKind,
  SendMessageInput,
  SendMessageResult,
  MessageStateAction,
  CloudNodeResult,
} from '../../src/client/types.js';

export function makeSession(overrides: Partial<Session> = {}): Session {
  return {
    username: 'jdupont',
    deviceUUID: 'device-uuid-1',
    accountId: '12345',
    accountKind: 'E',
    displayName: 'Jean Dupont',
    token: 'fake-session-token',
    accessToken: 'fake-access-token',
    cnKey: undefined,
    cvKey: undefined,
    accounts: [{ id: 12345 }],
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

type MethodName = keyof EcoleDirecteClient;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class FakeEcoleDirecteClient implements EcoleDirecteClient {
  session: Session = makeSession();
  twoFactorChallenge: TwoFactorChallenge | null = null;
  refreshedSession: Session | null = null;
  grades: Grade[] = [];
  averages: PeriodAverages[] = [];
  homework: HomeworkReport = { homework: [], lessons: [] };
  documents: SchoolDocument[] = [];
  timetable: TimetableSlot[] = [];
  schoolLife: SchoolLifeEntry[] = [];
  classLife: ClassLifeSummary = { className: '', content: null, updatedAt: null, comments: [] };
  timeline: TimelineEntry[] = [];
  messages: MessageSummary[] = [];
  message: MessageDetail = {
    id: '1',
    folder: 'received',
    subject: 'Sujet',
    correspondent: 'M. Martin',
    date: '2026-01-09 08:00:00',
    read: false,
    attachmentCount: 0,
    content: 'Bonjour',
    attachments: [],
  };
  workspaces: Workspace[] = [];
  qcms: QcmSummary[] = [];
  qcmDetail: QcmDetail | null = null;
  qcmStart: { startedAt: string | null } = { startedAt: null };
  qcmAnswer: QcmAnswerResult = { answeredAt: null, result: null, points: null };
  qcmFinish: { finishedAt: string | null } = { finishedAt: null };
  workspaceEntries: WorkspaceEntry[] = [];
  cloudEntries: WorkspaceEntry[] = [];
  contacts: MessageContact[] = [];
  sendResult: SendMessageResult = { id: 1, draft: false };
  cloudNode: CloudNodeResult = { type: 'folder', name: '', id: '', date: null, sizeBytes: 0 };
  downloadResult: DownloadResult = { path: '', filename: '', mimeType: '', sizeBytes: 0 };
  callDelayMs = 0;

  callCounts: Partial<Record<MethodName, number>> = {};
  /** Arguments of the latest call to each method, session and destination directory aside. */
  lastArgs: Partial<Record<MethodName, unknown[]>> = {};
  globalInFlight = 0;
  globalMaxConcurrent = 0;
  private failQueues: Partial<Record<MethodName, Error[]>> = {};

  queueFailure(method: MethodName, error: Error): void {
    (this.failQueues[method] ??= []).push(error);
  }

  private async record<T>(method: MethodName, fn: () => T | Promise<T>): Promise<T> {
    this.callCounts[method] = (this.callCounts[method] ?? 0) + 1;
    this.globalInFlight += 1;
    this.globalMaxConcurrent = Math.max(this.globalMaxConcurrent, this.globalInFlight);
    try {
      if (this.callDelayMs > 0) await sleep(this.callDelayMs);
      const queue = this.failQueues[method];
      if (queue && queue.length > 0) {
        throw queue.shift() as Error;
      }
      return await fn();
    } finally {
      this.globalInFlight -= 1;
    }
  }

  login(_credentials: LoginCredentials): Promise<Session | TwoFactorChallenge> {
    return this.record('login', () => this.twoFactorChallenge ?? this.session);
  }

  completeTwoFactor(
    _challenge: TwoFactorChallenge,
    _answer: string,
    _credentials: LoginCredentials,
  ): Promise<Session> {
    return this.record('completeTwoFactor', () => this.session);
  }

  refreshSession(session: Session): Promise<Session> {
    return this.record('refreshSession', () => this.refreshedSession ?? session);
  }

  getGrades(_session: Session, _schoolYear?: string): Promise<Grade[]> {
    return this.record('getGrades', () => this.grades);
  }

  getAverages(_session: Session, schoolYear?: string): Promise<PeriodAverages[]> {
    this.lastArgs.getAverages = [schoolYear];
    return this.record('getAverages', () => this.averages);
  }

  getHomework(_session: Session, _fromDate: string, _toDate: string): Promise<HomeworkReport> {
    return this.record('getHomework', () => this.homework);
  }

  markHomeworkDone(_session: Session, _homeworkId: string, _done: boolean): Promise<void> {
    return this.record('markHomeworkDone', () => undefined);
  }

  getTimetable(_session: Session, _fromDate: string, _toDate: string): Promise<TimetableSlot[]> {
    return this.record('getTimetable', () => this.timetable);
  }

  getSchoolLife(_session: Session): Promise<SchoolLifeEntry[]> {
    return this.record('getSchoolLife', () => this.schoolLife);
  }

  getClassLife(_session: Session): Promise<ClassLifeSummary> {
    return this.record('getClassLife', () => this.classLife);
  }

  getTimeline(_session: Session): Promise<TimelineEntry[]> {
    return this.record('getTimeline', () => this.timeline);
  }

  getMessages(_session: Session, _folder: MessageFolder, _limit: number): Promise<MessageSummary[]> {
    return this.record('getMessages', () => this.messages);
  }

  getMessage(_session: Session, _messageId: string): Promise<MessageDetail> {
    return this.record('getMessage', () => this.message);
  }

  getDocuments(_session: Session, schoolYear?: string): Promise<SchoolDocument[]> {
    this.lastArgs.getDocuments = [schoolYear];
    return this.record('getDocuments', () => this.documents);
  }

  downloadDocument(
    _session: Session,
    fileId: string,
    fileType: string,
    destinationDir: string,
    schoolYear?: string,
    workspaceId?: number,
  ): Promise<DownloadResult> {
    this.lastArgs.downloadDocument = [fileId, fileType, destinationDir, schoolYear, workspaceId];
    return this.record('downloadDocument', () => this.downloadResult);
  }

  getWorkspaces(_session: Session): Promise<Workspace[]> {
    return this.record('getWorkspaces', () => this.workspaces);
  }

  getWorkspaceFiles(_session: Session, workspaceId: number, folder?: string): Promise<WorkspaceEntry[]> {
    this.lastArgs.getWorkspaceFiles = [workspaceId, folder];
    return this.record('getWorkspaceFiles', () => this.workspaceEntries);
  }

  getCloudFiles(_session: Session, folder?: string): Promise<WorkspaceEntry[]> {
    this.lastArgs.getCloudFiles = [folder];
    return this.record('getCloudFiles', () => this.cloudEntries);
  }

  getMessageContacts(_session: Session, kind: MessageContactKind): Promise<MessageContact[]> {
    this.lastArgs.getMessageContacts = [kind];
    return this.record('getMessageContacts', () => this.contacts);
  }

  sendMessage(_session: Session, input: SendMessageInput): Promise<SendMessageResult> {
    this.lastArgs.sendMessage = [input];
    return this.record('sendMessage', () => this.sendResult);
  }

  updateMessageState(
    _session: Session,
    messageIds: string[],
    action: MessageStateAction,
    schoolYear?: string,
  ): Promise<void> {
    this.lastArgs.updateMessageState = [messageIds, action, schoolYear];
    return this.record('updateMessageState', () => undefined);
  }

  createCloudFolder(_session: Session, name: string, folder?: string): Promise<CloudNodeResult> {
    this.lastArgs.createCloudFolder = [name, folder];
    return this.record('createCloudFolder', () => this.cloudNode);
  }

  uploadCloudFile(
    _session: Session,
    file: { filename: string; bytes: Uint8Array; mimeType?: string },
    folder?: string,
  ): Promise<CloudNodeResult> {
    this.lastArgs.uploadCloudFile = [file.filename, folder, file.bytes.byteLength];
    return this.record('uploadCloudFile', () => this.cloudNode);
  }

  renameCloudItem(_session: Session, nodeId: string, newName: string): Promise<{ newId: string; newName: string }> {
    this.lastArgs.renameCloudItem = [nodeId, newName];
    return this.record('renameCloudItem', () => ({ newId: nodeId, newName }));
  }

  deleteCloudItems(_session: Session, nodeIds: string[]): Promise<void> {
    this.lastArgs.deleteCloudItems = [nodeIds];
    return this.record('deleteCloudItems', () => undefined);
  }

  copyCloudItems(_session: Session, nodeIds: string[], destFolder?: string): Promise<void> {
    this.lastArgs.copyCloudItems = [nodeIds, destFolder];
    return this.record('copyCloudItems', () => undefined);
  }

  moveCloudItems(_session: Session, nodeIds: string[], destFolder?: string): Promise<void> {
    this.lastArgs.moveCloudItems = [nodeIds, destFolder];
    return this.record('moveCloudItems', () => undefined);
  }

  getQcms(_session: Session): Promise<QcmSummary[]> {
    return this.record('getQcms', () => this.qcms);
  }

  getQcmQuestions(_session: Session, qcmId: number, associationId: number, schoolYear?: string): Promise<QcmDetail> {
    this.lastArgs.getQcmQuestions = [qcmId, associationId, schoolYear];
    return this.record('getQcmQuestions', () => this.qcmDetail as QcmDetail);
  }

  startQcm(_session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ startedAt: string | null }> {
    this.lastArgs.startQcm = [qcmId, associationId, participantId];
    return this.record('startQcm', () => this.qcmStart);
  }

  answerQcmQuestion(
    _session: Session,
    qcmId: number,
    associationId: number,
    participantId: number,
    answer: QcmAnswerInput,
  ): Promise<QcmAnswerResult> {
    this.lastArgs.answerQcmQuestion = [qcmId, associationId, participantId, answer];
    return this.record('answerQcmQuestion', () => this.qcmAnswer);
  }

  finishQcm(_session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ finishedAt: string | null }> {
    this.lastArgs.finishQcm = [qcmId, associationId, participantId];
    return this.record('finishQcm', () => this.qcmFinish);
  }

  getAuthStatus(session: Session | null): Promise<AuthStatus> {
    return this.record('getAuthStatus', () => ({
      sessionExists: session !== null,
      username: session?.username ?? null,
      lastRefreshAt: session?.updatedAt ?? null,
      lastErrorCode: null,
    }));
  }
}
