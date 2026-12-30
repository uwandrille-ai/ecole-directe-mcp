/**
 * The provider's raw account list, persisted verbatim in the session file.
 * Deliberately opaque here: only the client adapter knows its real shape, so
 * that no provider-specific type leaks into the tools. See `Session.accounts`.
 */
export type ProviderAccounts = readonly unknown[];

export interface Session {
  username: string;
  deviceUUID: string;
  accountId: string;
  accountKind: string;
  displayName: string;
  /**
   * Short-lived session token, sent as the `X-Token` header on every data
   * call. Rotated by every successful login or re-login.
   */
  token: string;
  /**
   * Long-lived per-device credential (École Directe's `access_token`), the
   * only thing that can mint a new `token` without the password. Distinct
   * from `token` — conflating the two is what made every call fail with
   * "Token invalide !".
   */
  accessToken: string;
  cnKey?: string;
  cvKey?: string;
  /**
   * Account payload returned at login, kept so the client can be rebuilt
   * offline on the next process start instead of burning a re-login just to
   * find out which account and modules exist.
   */
  accounts: ProviderAccounts;
  updatedAt: string;
}

export interface TwoFactorChallenge {
  token: string;
  question: string;
  propositions: string[];
}

export interface LoginCredentials {
  username: string;
  password: string;
  deviceUUID: string;
}

export interface Grade {
  id: string;
  subject: string;
  subjectCode: string;
  /** Period label ("1er Semestre"), empty when unknown. */
  period: string;
  periodCode: string;
  /** Kind of assessment as École Directe labels it ("Interrogation Ecrite"…). */
  type: string;
  label: string;
  /** Null when the mark has no numeric value — see `status`. */
  value: number | null;
  /** École Directe's own marker for an ungraded mark ("Abs", "NE", "Disp"…), null for a numeric one. */
  status: string | null;
  /** False for a mark the teacher flagged as not counting towards the average. */
  significant: boolean;
  scale: number;
  date: string;
  coefficient: number;
  classAverage: number | null;
  classMin: number | null;
  classMax: number | null;
}

export interface GradePeriodSubject {
  code: string;
  label: string;
  /** Subject coefficient in the overall average. */
  coefficient: number;
  /** Published by École Directe only once the period is closed. */
  officialAverage: number | null;
}

export interface GradePeriod {
  code: string;
  label: string;
  start: string;
  end: string;
  closed: boolean;
  /** The whole-year period, which spans every mark. */
  annual: boolean;
  subjects: GradePeriodSubject[];
  officialOverall: number | null;
}

export interface SubjectAverage {
  code: string;
  subject: string;
  coefficient: number;
  /** Computed here, on /20: École Directe withholds averages until the period closes. */
  average: number | null;
  /** Same formula over each mark's class average — an estimate, not the official figure. */
  classAverageEstimate: number | null;
  gradeCount: number;
  officialAverage: number | null;
}

export interface PeriodAverages {
  code: string;
  label: string;
  start: string;
  end: string;
  closed: boolean;
  annual: boolean;
  overall: number | null;
  officialOverall: number | null;
  subjects: SubjectAverage[];
}

export interface Attachment {
  id: string;
  filename: string;
  /** Pass as `fileType` to download_document. */
  fileType: string;
  sizeBytes: number;
}

export interface HomeworkItem {
  id: string;
  subject: string;
  teacher: string | null;
  dueDate: string;
  givenOn: string | null;
  description: string;
  done: boolean;
  /** École Directe's `interrogation` flag: a test is scheduled for this date. */
  isTest: boolean;
  /** What was done in the lesson where the homework was set. */
  lessonContent: string | null;
  attachments: Attachment[];
}

/** What was done in class on a date — often with no homework attached. */
export interface Lesson {
  date: string;
  subject: string;
  teacher: string | null;
  content: string | null;
  attachments: Attachment[];
}

export interface HomeworkReport {
  homework: HomeworkItem[];
  lessons: Lesson[];
}

export type DocumentCategory =
  | 'bulletin'
  | 'vie scolaire'
  | 'administratif'
  | 'facture'
  | 'inscription'
  | 'entreprise';

export interface SchoolDocument {
  id: string;
  category: DocumentCategory;
  label: string;
  date: string;
  /** Pass as `fileType` to download_document. */
  fileType: string;
  /** Pass as `schoolYear` to download_document; null for the current year. */
  schoolYear: string | null;
}

export interface TimetableSlot {
  id: string;
  subject: string;
  teacher: string | null;
  room: string | null;
  /**
   * Group code for a group course, null for a whole-class one. Several slots
   * at the same time with the same group are alternatives (one per teacher or
   * room), not courses the student attends simultaneously.
   */
  group: string | null;
  start: string;
  end: string;
  cancelled: boolean;
  /** École Directe's `isModifie`: time, room or teacher changed — it does not say which. */
  modified: boolean;
}

export interface SchoolLifeEntry {
  id: string;
  type: string;
  date: string;
  description: string;
  justified: boolean | null;
}

export interface ClassLifeComment {
  id: string;
  author: string;
  date: string;
  message: string;
}

export interface ClassLifeSummary {
  className: string;
  /** Null when the class has nothing published — École Directe answers `{}`. */
  content: string | null;
  updatedAt: string | null;
  comments: ClassLifeComment[];
}

export interface TimelineEntry {
  /** Null for grouped entries ("Nouvelles évaluations"), which École Directe numbers 0. */
  id: string | null;
  date: string;
  type: string;
  summary: string;
}

export type MessageFolder = 'received' | 'sent' | 'draft' | 'archived';

export interface MessageSummary {
  id: string;
  folder: MessageFolder;
  subject: string;
  /** Sender for received mail, first recipient for sent mail. */
  correspondent: string;
  date: string;
  read: boolean;
  attachmentCount: number;
}

export interface MessageDetail extends MessageSummary {
  /** Body with HTML stripped — the API returns it as an HTML fragment. */
  content: string;
  attachments: Array<{ id: string; filename: string; type: string }>;
}

export type MessageContactKind = 'professeurs' | 'personnels' | 'entreprises' | 'eleves';

export interface MessageContact {
  /** Pass as `id` in a `send_message` recipient, with `type`. */
  id: number;
  /** `P` teacher, `A` staff, `E` student — École Directe's recipient type. */
  type: string;
  lastName: string;
  firstName: string;
  civility: string;
  function: string;
  messagingActive: boolean;
}

export interface MessageRecipientInput {
  id: number;
  type: string;
  lastName?: string;
  firstName?: string;
  civility?: string;
  /** `to` (default), `cc` or `cci`. */
  toCcCci?: 'to' | 'cc' | 'cci';
}

export interface MessageAttachmentInput {
  filename: string;
  bytes: Uint8Array;
  mimeType?: string;
}

export interface SendMessageInput {
  subject: string;
  body: string;
  recipients?: MessageRecipientInput[];
  /** When set, reply to this message (`responseId` on the wire). */
  replyToMessageId?: string;
  /** Save to Brouillons instead of sending. */
  draft?: boolean;
  schoolYear?: string;
  /** Local files uploaded to temporary storage, then listed in `message.files`. */
  attachments?: MessageAttachmentInput[];
}

export interface SendMessageResult {
  id: number | null;
  draft: boolean;
}

export type MessageStateAction = 'mark_read' | 'mark_unread' | 'archive' | 'unarchive' | 'delete';

export interface CloudNodeResult {
  type: string;
  name: string;
  id: string;
  date: string | null;
  sizeBytes: number;
}

export interface Workspace {
  /** Pass as `workspaceId` to get_workspace_files and download_document. */
  id: number;
  title: string;
  summary: string;
  /** Whether the student has joined it; non-members may still see public ones. */
  member: boolean;
  hasFiles: boolean;
  createdBy: string;
}

export type WorkspaceEntry =
  | {
      type: 'folder';
      name: string;
      /** Path relative to the workspace root; pass as `folder` to list it. */
      folder: string;
      parent: string;
      date: string | null;
      sizeBytes: number;
      /** False when its contents were not returned: list it with `folder`. */
      contentsListed: boolean;
    }
  | {
      type: 'file';
      name: string;
      /** Pass as `fileId` (with fileType "CLOUD" and the workspaceId) to download_document. */
      fileId: string;
      parent: string;
      date: string | null;
      sizeBytes: number;
    };

export type QcmStatus = 'not_started' | 'in_progress' | 'finished';

export interface QcmSummary {
  /** Pass as `qcmId` to get_qcm_questions. */
  qcmId: number;
  /** Pass as `associationId` to get_qcm_questions. */
  associationId: number;
  title: string;
  /** École Directe's `debute`: set when the student pressed start. */
  startedAt: string | null;
  /** École Directe's `fini`: set when the student submitted. */
  finishedAt: string | null;
  status: QcmStatus;
}

export interface QcmImage {
  /** `https://` or relative URL, or an inline `data:image/...;base64,...` URI. */
  src: string;
  alt: string | null;
}

export interface QcmAudio {
  title: string;
  src: string;
}

export interface QcmQuestion {
  id: number;
  position: number;
  /** "radio" (one answer), "checkbox" (several), "textholes" (fill in the blanks)... */
  type: string;
  question: string;
  /** Images embedded in the decoded HTML of `question`, extracted before stripping tags. */
  questionImages: QcmImage[];
  statement: string | null;
  /** Images embedded in the decoded HTML of the statement (`enonce`). */
  statementImages: QcmImage[];
  choices: Array<{ id: number; text: string; images: QcmImage[] }>;
  /** Present when École Directe sends a non-empty `titreSon` or `srcSon`. */
  audio: QcmAudio | null;
}

export interface QcmDetail {
  qcmId: number;
  associationId: number;
  title: string;
  schoolYear: string;
  introduction: string | null;
  introductionImages: QcmImage[];
  conclusion: string | null;
  conclusionImages: QcmImage[];
  available: boolean | null;
  participant: {
    id: number | null;
    startedAt: string | null;
    finishedAt: string | null;
    status: QcmStatus;
    canSeeSolutions: boolean | null;
  } | null;
  questions: QcmQuestion[];
  /** Answers already saved by the student, if any. */
  answers: Array<{ responseId: number | null; questionId: number | null; choices: unknown; answeredAt: string | null }>;
  solutionsIncluded: boolean;
}

export interface QcmAnswerInput {
  responseId: number;
  questionId: number;
  choiceId?: number | null;
  choiceIds?: number[];
  textHoles?: Record<string, string[]>;
}

export interface QcmAnswerResult {
  answeredAt: string | null;
  result: string | null;
  points: number | null;
}

export interface DownloadResult {
  path: string;
  filename: string;
  mimeType: string;
  sizeBytes: number;
}

export interface AuthStatus {
  sessionExists: boolean;
  username: string | null;
  lastRefreshAt: string | null;
  lastErrorCode: number | null;
}

export interface EcoleDirecteClient {
  login(credentials: LoginCredentials): Promise<Session | TwoFactorChallenge>;
  completeTwoFactor(
    challenge: TwoFactorChallenge,
    answer: string,
    credentials: LoginCredentials,
  ): Promise<Session>;
  refreshSession(session: Session): Promise<Session>;
  getGrades(session: Session, schoolYear?: string): Promise<Grade[]>;
  getAverages(session: Session, schoolYear?: string): Promise<PeriodAverages[]>;
  getHomework(session: Session, fromDate: string, toDate: string): Promise<HomeworkReport>;
  markHomeworkDone(session: Session, homeworkId: string, done: boolean): Promise<void>;
  getTimetable(session: Session, fromDate: string, toDate: string): Promise<TimetableSlot[]>;
  getSchoolLife(session: Session): Promise<SchoolLifeEntry[]>;
  getClassLife(session: Session): Promise<ClassLifeSummary>;
  getTimeline(session: Session): Promise<TimelineEntry[]>;
  getMessages(session: Session, folder: MessageFolder, limit: number): Promise<MessageSummary[]>;
  getMessage(session: Session, messageId: string): Promise<MessageDetail>;
  getDocuments(session: Session, schoolYear?: string): Promise<SchoolDocument[]>;
  downloadDocument(
    session: Session,
    fileId: string,
    fileType: string,
    destinationDir: string,
    schoolYear?: string,
    workspaceId?: number,
  ): Promise<DownloadResult>;
  getWorkspaces(session: Session): Promise<Workspace[]>;
  getWorkspaceFiles(session: Session, workspaceId: number, folder?: string): Promise<WorkspaceEntry[]>;
  getCloudFiles(session: Session, folder?: string): Promise<WorkspaceEntry[]>;
  getMessageContacts(session: Session, kind: MessageContactKind): Promise<MessageContact[]>;
  sendMessage(session: Session, input: SendMessageInput): Promise<SendMessageResult>;
  updateMessageState(
    session: Session,
    messageIds: string[],
    action: MessageStateAction,
    schoolYear?: string,
  ): Promise<void>;
  createCloudFolder(session: Session, name: string, folder?: string): Promise<CloudNodeResult>;
  uploadCloudFile(
    session: Session,
    file: { filename: string; bytes: Uint8Array; mimeType?: string },
    folder?: string,
  ): Promise<CloudNodeResult>;
  renameCloudItem(session: Session, nodeId: string, newName: string): Promise<{ newId: string; newName: string }>;
  deleteCloudItems(session: Session, nodeIds: string[]): Promise<void>;
  copyCloudItems(session: Session, nodeIds: string[], destFolder?: string): Promise<void>;
  moveCloudItems(session: Session, nodeIds: string[], destFolder?: string): Promise<void>;
  getQcms(session: Session): Promise<QcmSummary[]>;
  getQcmQuestions(session: Session, qcmId: number, associationId: number, schoolYear?: string): Promise<QcmDetail>;
  startQcm(session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ startedAt: string | null }>;
  answerQcmQuestion(
    session: Session,
    qcmId: number,
    associationId: number,
    participantId: number,
    answer: QcmAnswerInput,
  ): Promise<QcmAnswerResult>;
  finishQcm(session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ finishedAt: string | null }>;
  getAuthStatus(session: Session | null): Promise<AuthStatus>;
}
