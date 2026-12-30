/**
 * QCMs (questionnaires) assigned to the student, over direct HTTP. Read-only.
 *
 * Endpoints, checked against École Directe's own web client (the QCM module
 * bundle) and the community docs (Scolup/docsdirecte, docs/qcm.md):
 *
 *  - `POST /v3/eleves/{id}/qcms/0/associations.awp?verbe=get` lists the QCMs
 *    (`getQCMSEleveEvalues` in the web client). Items carry `idQCM`,
 *    `idAssociation`, `titre`, and `debute` / `fini` when set.
 *  - `POST /v3/eleves/{id}/qcms/{idQCM}/associations/{idAssociation}.awp?verbe=get`
 *    with `{ anneeQCMs }` returns the questions (`getParticipantQuestionnaire`).
 *    The web client calls it when the answer window opens, on the
 *    introduction slide, *before* the student presses "start": the start is a
 *    separate `PATCH .../participants/{idParticipant}` with
 *    `{"action": "updateStartDate"}`, sent only when leaving the intro slide.
 *
 * The read functions only issue the two `verbe=get` reads above. The write
 * functions below reproduce what the web client sends when the student
 * answers (checked in the same bundle):
 *
 *  - start: `POST .../participants/{idParticipant}.awp?verbe=patch`
 *    `{ action: "updateStartDate" }` -> `{ debute }`;
 *  - answer: `POST .../participants/{idParticipant}/reponse/{idReponse}.awp?verbe=patch`
 *    `{ reponse: { id, idQuestion, idParticipant, choix } }`, where `choix` is
 *    a single proposition id (or null) for `radio`, a sorted array of ids for
 *    `checkbox`, and for `textholes` an object keyed by proposition id whose
 *    values are base64 of the blanks joined by U+00A4 ("" when all blank). The
 *    web client saves an answer when leaving the question, and on the last
 *    question then calls updateEndDate itself;
 *  - finish: same URL as start, `{ action: "updateEndDate" }` -> `{ fini }`.
 *
 *  `textarea` ("Texte libre") exists in the type list but the teacher QCM
 *  editor removes it and the student answer form has no case for it.
 *
 * Question texts, statements, choices, introduction and conclusion are
 * base64-encoded HTML.
 */
import { decodeMaybeBase64 } from './base64.js';
import { post } from './edHttp.js';
import { PossiblyExpiredSessionError } from './errors.js';
import { stripHtml } from './mappers.js';
import type { QcmAudio, QcmDetail, QcmImage, QcmQuestion, QcmSummary, Session } from './types.js';

const EMPTY = { emptyCodes: [210] };

interface RawQcmListItem {
  idQCM: number;
  idAssociation: number;
  titre?: string;
  debute?: string;
  fini?: string;
  [key: string]: unknown;
}

interface RawQcmProposition {
  id: number;
  enonce?: string;
  valide?: boolean;
  correctif?: string;
}

interface RawQcmQuestion {
  id: number;
  question?: string;
  enonce?: string;
  titreSon?: string;
  srcSon?: string;
  typeQ?: string;
  ordre?: number;
  propositions?: RawQcmProposition[];
}

interface RawQcmDetail {
  questions?: RawQcmQuestion[];
  reponses?: Array<{ id?: number; idQuestion?: number; choix?: unknown; repondu?: string; resultat?: string; points?: number }>;
  solutions?: unknown[];
  qcm?: {
    id?: number;
    titre?: string;
    introduction?: string;
    conclusion?: string;
    baremeBR?: number;
    baremeAR?: number;
    baremeMR?: number;
    qAleatoire?: boolean;
    [key: string]: unknown;
  };
  association?: { id?: number; disponible?: boolean; [key: string]: unknown };
  participant?: { idParticipant?: number; peutVoirSolutions?: boolean; debute?: string; fini?: string; [key: string]: unknown };
}

function text(value: string | undefined): string {
  return stripHtml(decodeMaybeBase64(value));
}

const IMG_TAG = /<img\b([^>]*)\/?>/gi;
const ATTR = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

/**
 * Pulls `<img>` sources out of decoded QCM HTML before `stripHtml` drops the
 * tags. Keeps `https://` / relative URLs and inline `data:image/...` URIs,
 * plus `alt` when the tag has one.
 */
export function extractHtmlImages(html: string): QcmImage[] {
  const images: QcmImage[] = [];
  for (const match of html.matchAll(IMG_TAG)) {
    let src = '';
    let alt: string | null = null;
    for (const attr of (match[1] ?? '').matchAll(ATTR)) {
      const name = attr[1].toLowerCase();
      const value = stripHtml(attr[2] ?? attr[3] ?? attr[4] ?? '');
      if (name === 'src') src = value;
      if (name === 'alt') alt = value || null;
    }
    if (src) images.push({ src, alt });
  }
  return images;
}

function richText(value: string | undefined): { text: string; images: QcmImage[] } {
  const html = decodeMaybeBase64(value);
  return { text: stripHtml(html), images: extractHtmlImages(html) };
}

function mapAudio(title: string | undefined, src: string | undefined): QcmAudio | null {
  const mappedTitle = decodeMaybeBase64(title).trim();
  const mappedSrc = decodeMaybeBase64(src).trim();
  if (!mappedTitle && !mappedSrc) return null;
  return { title: mappedTitle, src: mappedSrc };
}

function dateOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

export type QcmStatus = 'not_started' | 'in_progress' | 'finished';

export function qcmStatus(startedAt: string | null, finishedAt: string | null): QcmStatus {
  if (finishedAt) return 'finished';
  if (startedAt) return 'in_progress';
  return 'not_started';
}

/** School year as École Directe writes it, e.g. "2026-2027" (September start). */
export function currentSchoolYear(now = new Date()): string {
  const year = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
  return `${year}-${year + 1}`;
}

export function mapQcmList(data: RawQcmListItem[]): QcmSummary[] {
  return data.map((item) => {
    const startedAt = dateOrNull(item.debute);
    const finishedAt = dateOrNull(item.fini);
    return {
      qcmId: item.idQCM,
      associationId: item.idAssociation,
      title: (item.titre ?? '').trim(),
      startedAt,
      finishedAt,
      status: qcmStatus(startedAt, finishedAt),
    };
  });
}

export async function fetchQcms(session: Session): Promise<QcmSummary[]> {
  const data = await post(session, `/v3/eleves/${session.accountId}/qcms/0/associations.awp?verbe=get`, {}, EMPTY);
  if (data === null) return [];
  if (!Array.isArray(data)) {
    throw new PossiblyExpiredSessionError(
      "École Directe n'a renvoyé aucune liste de QCM — session probablement expirée.",
    );
  }
  return mapQcmList(data as RawQcmListItem[]);
}

function mapQuestion(q: RawQcmQuestion, index: number): QcmQuestion {
  const question = richText(q.question);
  const statement = richText(q.enonce);
  return {
    id: q.id,
    position: typeof q.ordre === 'number' ? q.ordre : index + 1,
    type: q.typeQ ?? '',
    question: question.text,
    questionImages: question.images,
    statement: statement.text || null,
    statementImages: statement.images,
    choices: (q.propositions ?? []).map((p) => {
      const choice = richText(p.enonce);
      return { id: p.id, text: choice.text, images: choice.images };
    }),
    audio: mapAudio(q.titreSon, q.srcSon),
  };
}

export function mapQcmDetail(data: RawQcmDetail, qcmId: number, associationId: number, schoolYear: string): QcmDetail {
  const startedAt = dateOrNull(data.participant?.debute);
  const finishedAt = dateOrNull(data.participant?.fini);
  const introduction = richText(data.qcm?.introduction);
  const conclusion = richText(data.qcm?.conclusion);
  return {
    qcmId: data.qcm?.id ?? qcmId,
    associationId: data.association?.id ?? associationId,
    title: (data.qcm?.titre ?? '').trim(),
    schoolYear,
    introduction: introduction.text || null,
    introductionImages: introduction.images,
    conclusion: conclusion.text || null,
    conclusionImages: conclusion.images,
    available: data.association?.disponible ?? null,
    participant: data.participant
      ? {
          id: data.participant.idParticipant ?? null,
          startedAt,
          finishedAt,
          status: qcmStatus(startedAt, finishedAt),
          canSeeSolutions: data.participant.peutVoirSolutions ?? null,
        }
      : null,
    questions: (data.questions ?? []).map(mapQuestion),
    answers: (data.reponses ?? []).map((r) => ({
      /** Pass as `responseId` to answer_qcm_question. */
      responseId: r.id ?? null,
      questionId: r.idQuestion ?? null,
      choices: r.choix ?? null,
      answeredAt: dateOrNull(r.repondu),
    })),
    solutionsIncluded: Array.isArray(data.solutions) && data.solutions.length > 0,
  };
}

export async function fetchQcmQuestions(
  session: Session,
  qcmId: number,
  associationId: number,
  schoolYear?: string,
): Promise<QcmDetail> {
  const year = schoolYear ?? currentSchoolYear();
  const data = await post(
    session,
    `/v3/eleves/${session.accountId}/qcms/${qcmId}/associations/${associationId}.awp?verbe=get`,
    { anneeQCMs: year },
  );
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new PossiblyExpiredSessionError(
      `École Directe n'a renvoyé aucun détail pour le QCM ${qcmId} — session probablement expirée, ou QCM indisponible.`,
    );
  }
  return mapQcmDetail(data as RawQcmDetail, qcmId, associationId, year);
}

export interface QcmAnswerInput {
  responseId: number;
  questionId: number;
  /** radio: one proposition id, or null for no answer. */
  choiceId?: number | null;
  /** checkbox: the selected proposition ids. */
  choiceIds?: number[];
  /** textholes: proposition id → the text typed in each blank, in order. */
  textHoles?: Record<string, string[]>;
}

export interface QcmAnswerResult {
  answeredAt: string | null;
  result: string | null;
  points: number | null;
}

const TEXT_HOLE_SEPARATOR = '\u00a4';

function participantPath(session: Session, qcmId: number, associationId: number, participantId: number): string {
  return `/v3/eleves/${session.accountId}/qcms/${qcmId}/associations/${associationId}/participants/${participantId}`;
}

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

/** Builds `choix` exactly as the web client's saveQ does for each question type. */
export function encodeQcmChoice(answer: QcmAnswerInput): number | null | number[] | Record<string, string> {
  const given = [answer.choiceId !== undefined, answer.choiceIds !== undefined, answer.textHoles !== undefined].filter(Boolean).length;
  if (given !== 1) {
    throw new Error('Fournir exactement un parmi `choiceId` (question radio), `choiceIds` (checkbox) ou `textHoles` (texte à trous).');
  }
  if (answer.choiceId !== undefined) return answer.choiceId;
  if (answer.choiceIds !== undefined) return [...answer.choiceIds].sort((a, b) => a - b);
  const out: Record<string, string> = {};
  for (const [propositionId, blanks] of Object.entries(answer.textHoles ?? {})) {
    const cleaned = blanks.map((value) => value.trim().toLowerCase());
    out[propositionId] = blanks.every((value) => value === '')
      ? ''
      : Buffer.from(cleaned.join(TEXT_HOLE_SEPARATOR), 'utf8').toString('base64');
  }
  return out;
}

export async function startQcm(session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ startedAt: string | null }> {
  const data = await post(session, `${participantPath(session, qcmId, associationId, participantId)}.awp?verbe=patch`, {
    action: 'updateStartDate',
  });
  return { startedAt: dateOrNull(record(data).debute) };
}

export async function answerQcmQuestion(
  session: Session,
  qcmId: number,
  associationId: number,
  participantId: number,
  answer: QcmAnswerInput,
): Promise<QcmAnswerResult> {
  const choix = encodeQcmChoice(answer);
  const data = record(
    await post(
      session,
      `${participantPath(session, qcmId, associationId, participantId)}/reponse/${answer.responseId}.awp?verbe=patch`,
      {
        reponse: {
          id: answer.responseId,
          idQuestion: answer.questionId,
          idParticipant: participantId,
          choix,
        },
      },
    ),
  );
  return {
    answeredAt: dateOrNull(data.repondu),
    result: typeof data.resultat === 'string' ? data.resultat : null,
    points: typeof data.points === 'number' ? data.points : null,
  };
}

export async function finishQcm(session: Session, qcmId: number, associationId: number, participantId: number): Promise<{ finishedAt: string | null }> {
  const data = await post(session, `${participantPath(session, qcmId, associationId, participantId)}.awp?verbe=patch`, {
    action: 'updateEndDate',
  });
  return { finishedAt: dateOrNull(record(data).fini) };
}
