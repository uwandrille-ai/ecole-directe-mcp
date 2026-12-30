/**
 * École Directe messaging, over direct HTTP.
 *
 * `@blockshub/blocksdirecte` has no messaging module at all, so there is
 * nothing to adapt here — this is the whole implementation.
 *
 * The request contract below was verified against the live API with a real
 * account rather than inferred from documentation, and two of the plan's
 * original assumptions turned out to be wrong:
 *
 *  - `subject` is **plain text**, not base64 — but `content` *is* base64,
 *    MIME-wrapped across lines. Every text field goes through
 *    `decodeMaybeBase64`, which handles both and leaves plain text alone.
 *  - The list endpoint returns `content: ''` for every message. Bodies exist
 *    only on the per-message endpoint, which is why reading a message is a
 *    separate call (and a separate tool) rather than a flag on the list.
 *
 * Write endpoints, checked against Scolup/docsdirecte (`docs/messages/envoi.md`,
 * `docs/messages/liste.md`), wrapdirecte's MessagingModule, ecoledirecte-cli,
 * and Ecole Directe Plus:
 *
 *  - contacts: `POST /v3/messagerie/contacts/{professeurs|personnels|entreprises}.awp?verbe=get`
 *  - contacts: `POST /v3/messagerie/contacts/eleves.awp?verbe=get` lists
 *    students (informatique-lycee-sainte-famille/sac, same `data.contacts`
 *    shape as the other directories)
 *  - attachments: `POST /v3/televersement.awp?verbe=post` multipart `file`
 *    returns `{ unc, libelle }` (EduWireApps docs, ecoledirecte-cli); that
 *    descriptor goes into `message.files` (Scolup `docs/messages/envoi.md`)
 *  - send / reply: `POST /v3/eleves/{id}/messages.awp?verbe=post` with
 *    `{ message: { subject, content (HTML in base64), groupesDestinataires,
 *    files, transfertFiles, from, brouillon, responseId? }, anneeMessages }`
 *  - state: `POST /v3/eleves/{id}/messages.awp?verbe=put` with
 *    `{ action, ids, anneeMessages }` — `marquerCommeLu` / `marquerCommeNonLu` /
 *    `archiver` / `desarchiver` / `supprimer` (`idDossier: -5` for delete)
 */
import { PossiblyExpiredSessionError } from './errors.js';
import { post, upload } from './edHttp.js';
import { decodeMaybeBase64 } from './base64.js';
import { stripHtml } from './mappers.js';
import type { RawAccount } from './edRaw.js';
import { currentSchoolYear } from './qcms.js';
import type {
  MessageContact,
  MessageContactKind,
  MessageDetail,
  MessageFolder,
  MessageRecipientInput,
  MessageStateAction,
  MessageSummary,
  SendMessageInput,
  SendMessageResult,
  Session,
} from './types.js';

interface RawPerson {
  id?: number;
  nom?: string;
  prenom?: string;
  civilite?: string;
  particule?: string;
  role?: string;
  type?: string;
  fonctionPersonnel?: string;
  fonction?: { id?: number; libelle?: string };
  classe?: { id?: number; code?: string; libelle?: string };
}

interface RawFile {
  id?: number | string;
  libelle?: string;
  type?: string;
}

interface RawMessage {
  id: number | string;
  subject?: string;
  content?: string;
  date?: string;
  read?: boolean;
  canAnswer?: boolean;
  from?: RawPerson;
  to?: RawPerson[];
  files?: RawFile[];
}

interface RawContact {
  id?: number;
  type?: string;
  nom?: string;
  prenom?: string;
  civilite?: string;
  messagerieActive?: boolean;
  fonction?: { libelle?: string };
  classes?: Array<{ matiere?: string; libelle?: string }>;
}

function personName(person: RawPerson | undefined): string {
  if (!person) return '';
  return [person.civilite, person.prenom, person.nom].filter(Boolean).join(' ').trim();
}

export function mapMessageSummary(raw: RawMessage, folder: MessageFolder): MessageSummary {
  return {
    id: String(raw.id),
    folder,
    subject: decodeMaybeBase64(raw.subject),
    correspondent: folder === 'received' ? personName(raw.from) : personName(raw.to?.[0]),
    date: raw.date ?? '',
    read: raw.read ?? false,
    attachmentCount: raw.files?.length ?? 0,
  };
}

export function mapMessageDetail(raw: RawMessage, folder: MessageFolder): MessageDetail {
  return {
    ...mapMessageSummary(raw, folder),
    content: stripHtml(decodeMaybeBase64(raw.content)),
    attachments: (raw.files ?? []).map((file) => ({
      id: String(file.id ?? ''),
      filename: decodeMaybeBase64(file.libelle),
      type: file.type ?? 'PIECE_JOINTE',
    })),
  };
}

export async function fetchMessages(
  session: Session,
  folder: MessageFolder,
  limit: number,
): Promise<MessageSummary[]> {
  // Without typeRecuperation/order/itemsPerPage the API answers with a first
  // page of 20 messages, oldest first: with 40 received, the newest 20 were
  // unreachable. `limit` is capped by the tool, so one page is enough.
  const query = new URLSearchParams({
    verbe: 'get',
    mode: 'destinataire',
    typeRecuperation: folder,
    orderBy: 'date',
    order: 'desc',
    page: '0',
    itemsPerPage: String(limit),
    getAll: '0',
  });
  const data = (await post(session, `/v3/eleves/${session.accountId}/messages.awp?${query}`, {})) as { messages?: Partial<Record<MessageFolder, RawMessage[]>> } | undefined;
  const raw = data?.messages?.[folder];
  if (!Array.isArray(raw)) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a renvoyé aucune liste de messages pour le dossier « ${folder} » — session probablement expirée.`,
    );
  }
  // Sorted here too, rather than trusting `order=desc` alone: "AAAA-MM-JJ
  // HH:MM:SS" sorts lexically in chronological order.
  return [...raw]
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
    .slice(0, limit)
    .map((message) => mapMessageSummary(message, folder));
}

export async function fetchMessage(session: Session, messageId: string): Promise<MessageDetail> {
  // `mode=destinataire` is what makes the API return the body of a message the
  // account received; the folder is reported as `received` accordingly.
  return mapMessageDetail(await fetchRawMessage(session, messageId), 'received');
}

async function fetchRawMessage(session: Session, messageId: string): Promise<RawMessage> {
  const data = (await post(
    session,
    `/v3/eleves/${session.accountId}/messages/${encodeURIComponent(messageId)}.awp?verbe=get&mode=destinataire`,
    {},
  )) as RawMessage | undefined;
  if (!data || data.id === undefined) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a renvoyé aucun contenu pour le message ${messageId} — session probablement expirée.`,
    );
  }
  return data;
}

function contactFunction(raw: RawContact): string {
  return raw.fonction?.libelle || raw.classes?.[0]?.matiere || raw.classes?.[0]?.libelle || '';
}

export function mapContact(raw: RawContact): MessageContact {
  return {
    id: raw.id ?? 0,
    type: raw.type ?? '',
    lastName: raw.nom ?? '',
    firstName: raw.prenom ?? '',
    civility: raw.civilite ?? '',
    function: contactFunction(raw),
    messagingActive: raw.messagerieActive !== false,
  };
}

export async function fetchMessageContacts(session: Session, kind: MessageContactKind): Promise<MessageContact[]> {
  const query = new URLSearchParams({ verbe: 'get', nom: '' });
  if (kind === 'professeurs') query.set('idEleve', session.accountId);
  if (kind === 'eleves') {
    const classId = (session.accounts[0] as RawAccount | undefined)?.profile?.classe?.id;
    if (classId) query.set('idClasse', String(classId));
  }
  const data = (await post(session, `/v3/messagerie/contacts/${kind}.awp?${query}`, {})) as
    | { contacts?: RawContact[] }
    | undefined;
  if (!data || !Array.isArray(data.contacts)) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a renvoyé aucun contact « ${kind} » — session probablement expirée, ou messagerie fermée pour ce type.`,
    );
  }
  return data.contacts.map(mapContact);
}

/** HTML body as the web composer stores it: escaped text, accents as numeric entities, then base64. */
export function encodeMessageContent(text: string): string {
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const paragraphs = escaped.replace(/\r\n/g, '\n').trim().split(/\n\s*\n/);
  const html = paragraphs
    .filter((paragraph) => paragraph.trim() !== '')
    .map((paragraph) => `<p>${paragraph.replace(/\n/g, '<br/>')}</p>`)
    .join('');
  const entities = [...html].map((char) => (char === '$' || char === '%' || char.charCodeAt(0) > 126 ? `&#${char.charCodeAt(0)};` : char)).join('');
  return Buffer.from(entities, 'ascii').toString('base64');
}

function replySubject(subject: string): string {
  const trimmed = subject.trim();
  return /^re\s*:/i.test(trimmed) ? trimmed : `Re: ${trimmed}`;
}

function recipientPayload(recipient: MessageRecipientInput): Record<string, unknown> {
  return {
    id: recipient.id,
    type: recipient.type,
    isSelected: true,
    nom: recipient.lastName ?? '',
    prenom: recipient.firstName ?? '',
    civilite: recipient.civility ?? '',
    particule: '',
    to_cc_cci: recipient.toCcCci ?? 'to',
    fonction: { id: 0, libelle: '' },
    classes: [],
    classe: { id: 0, code: '', libelle: '' },
    isPP: false,
    responsable: {},
  };
}

function groupRecipients(recipients: MessageRecipientInput[]): Array<{ destinataires: Record<string, unknown>[]; selection: { type: string } }> {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const recipient of recipients) {
    const list = groups.get(recipient.type) ?? [];
    list.push(recipientPayload(recipient));
    groups.set(recipient.type, list);
  }
  return [...groups.entries()].map(([type, destinataires]) => ({ destinataires, selection: { type } }));
}

function senderAsRecipient(from: RawPerson | undefined): MessageRecipientInput {
  if (!from || from.id === undefined) {
    throw new Error("Le message d'origine n'a pas d'expéditeur utilisable pour une réponse.");
  }
  return {
    id: from.id,
    type: from.role || from.type || 'P',
    lastName: from.nom,
    firstName: from.prenom,
    civility: from.civilite,
  };
}

export async function sendMessage(session: Session, input: SendMessageInput): Promise<SendMessageResult> {
  let recipients = input.recipients ?? [];
  let subject = input.subject;
  let responseId: number | undefined;
  if (input.replyToMessageId) {
    const original = await fetchRawMessage(session, input.replyToMessageId);
    if (original.canAnswer === false) {
      throw new Error(`Le message ${input.replyToMessageId} n'accepte pas de réponse.`);
    }
    if (recipients.length === 0) recipients = [senderAsRecipient(original.from)];
    if (!subject.trim()) subject = replySubject(decodeMaybeBase64(original.subject));
    responseId = Number(original.id);
  }
  if (recipients.length === 0) {
    throw new Error('Indiquer au moins un destinataire, ou `replyToMessageId` pour répondre à l\'expéditeur.');
  }
  if (!subject.trim()) {
    throw new Error("L'objet du message est vide.");
  }
  const files = [];
  for (const attachment of input.attachments ?? []) {
    files.push(await uploadMessageAttachment(session, attachment));
  }
  const message: Record<string, unknown> = {
    subject,
    content: encodeMessageContent(input.body),
    groupesDestinataires: groupRecipients(recipients),
    files,
    transfertFiles: [],
    read: true,
    from: { role: session.accountKind, id: Number(session.accountId), read: true },
    brouillon: input.draft === true,
  };
  if (responseId !== undefined) message.responseId = responseId;
  const data = (await post(session, `/v3/eleves/${session.accountId}/messages.awp?verbe=post`, {
    message,
    anneeMessages: input.schoolYear ?? currentSchoolYear(),
  })) as { id?: number } | undefined;
  return { id: typeof data?.id === 'number' ? data.id : null, draft: input.draft === true };
}

const STATE_ACTIONS: Record<MessageStateAction, string> = {
  mark_read: 'marquerCommeLu',
  mark_unread: 'marquerCommeNonLu',
  archive: 'archiver',
  unarchive: 'desarchiver',
  delete: 'supprimer',
};

export async function updateMessageState(
  session: Session,
  messageIds: string[],
  action: MessageStateAction,
  schoolYear?: string,
): Promise<void> {
  const ids = messageIds.map((id) => Number(id));
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    throw new Error('Chaque identifiant de message doit être un entier positif.');
  }
  const payload: Record<string, unknown> = {
    action: STATE_ACTIONS[action],
    ids,
    anneeMessages: schoolYear ?? currentSchoolYear(),
  };
  if (action === 'delete') payload.idDossier = -5;
  await post(session, `/v3/eleves/${session.accountId}/messages.awp?verbe=put`, payload);
}

async function uploadMessageAttachment(
  session: Session,
  attachment: { filename: string; bytes: Uint8Array; mimeType?: string },
): Promise<Record<string, unknown>> {
  const data = (await upload(session, '/v3/televersement.awp?verbe=post', attachment)) as
    | { unc?: string; libelle?: string }
    | undefined;
  if (!data?.unc) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a pas confirmé le téléversement de « ${attachment.filename} » — session probablement expirée.`,
    );
  }
  const libelle = data.libelle || attachment.filename;
  return { id: '0', libelle, displayText: libelle, unc: data.unc };
}
