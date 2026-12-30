import { describe, expect, it } from 'vitest';
import { afterEach, vi } from 'vitest';
import {
  answerQcmQuestion,
  currentSchoolYear,
  encodeQcmChoice,
  finishQcm,
  extractHtmlImages,
  mapQcmDetail,
  mapQcmList,
  startQcm,
} from '../../src/client/qcms.js';
import { makeSession } from '../fakes/FakeEcoleDirecteClient.js';


interface Call {
  url: URL;
  payload: unknown;
}

function stub(...bodies: unknown[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL, init: RequestInit) => {
      const data = new URLSearchParams(String(init.body)).get('data');
      calls.push({ url, payload: data ? JSON.parse(data) : null });
      return new Response(JSON.stringify(bodies[Math.min(calls.length - 1, bodies.length - 1)]));
    }),
  );
  return calls;
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');

describe('QCM mapping', () => {
  it('maps the list with start/finish state', () => {
    expect(
      mapQcmList([
        { idQCM: 149, titre: ' Le tourisme ', idAssociation: 237 },
        { idQCM: 1, titre: 'B', idAssociation: 2, debute: '2026-12-01 10:00:00' },
        { idQCM: 3, titre: 'C', idAssociation: 4, debute: '2026-12-01 10:00:00', fini: '2026-12-01 10:10:00' },
      ]),
    ).toEqual([
      { qcmId: 149, associationId: 237, title: 'Le tourisme', startedAt: null, finishedAt: null, status: 'not_started' },
      { qcmId: 1, associationId: 2, title: 'B', startedAt: '2026-12-01 10:00:00', finishedAt: null, status: 'in_progress' },
      { qcmId: 3, associationId: 4, title: 'C', startedAt: '2026-12-01 10:00:00', finishedAt: '2026-12-01 10:10:00', status: 'finished' },
    ]);
  });

  it('decodes base64 HTML questions and choices', () => {
    const detail = mapQcmDetail(
      {
        questions: [
          {
            id: 2819,
            question: b64('Quels sont les effets n\u00e9gatifs ?'),
            enonce: b64('<p>2 r&#233;ponses attendues</p>'),
            typeQ: 'checkbox',
            propositions: [{ id: 12922, enonce: b64('Les fonds marins') }],
          },
        ],
        reponses: [{ id: 1, idQuestion: 2819, choix: [] }],
        solutions: [],
        qcm: { id: 149, titre: 'T', introduction: b64('<p>Bonjour</p>') },
        association: { id: 237, disponible: true },
        participant: { idParticipant: 5904, peutVoirSolutions: false },
      },
      149,
      237,
      '2026-2027',
    );
    expect(detail.questions[0]).toEqual({
      id: 2819,
      position: 1,
      type: 'checkbox',
      question: 'Quels sont les effets n\u00e9gatifs ?',
      questionImages: [],
      statement: '2 r\u00e9ponses attendues',
      statementImages: [],
      choices: [{ id: 12922, text: 'Les fonds marins', images: [] }],
      audio: null,
    });
    expect(detail.introduction).toBe('Bonjour');
    expect(detail.introductionImages).toEqual([]);
    expect(detail.conclusion).toBeNull();
    expect(detail.conclusionImages).toEqual([]);
    expect(detail.participant).toEqual({ id: 5904, startedAt: null, finishedAt: null, status: 'not_started', canSeeSolutions: false });
    expect(detail.solutionsIncluded).toBe(false);
  });

  it('keeps URL and data-URI images, alt text, and question audio after stripping HTML', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    const detail = mapQcmDetail(
      {
        questions: [
          {
            id: 1,
            question: b64(`Observe <img src="https://cdn.example/q.png" alt="Carte &amp; l&#233;gende"> puis r&#233;ponds.`),
            enonce: b64(`<p>Figure</p><img src='${png}' alt="Schéma">`),
            titreSon: 'Consigne audio',
            srcSon: 'https://cdn.example/q.mp3',
            typeQ: 'radio',
            propositions: [{ id: 9, enonce: b64('<img src="/media/choice.png"> Choix A') }],
          },
        ],
        qcm: {
          id: 149,
          titre: 'T',
          introduction: b64('<p>Intro</p><img src="intro.jpg" alt="Bienvenue">'),
          conclusion: b64(`<img src="${png}">`),
        },
        association: { id: 237, disponible: true },
        participant: { idParticipant: 1 },
      },
      149,
      237,
      '2026-2027',
    );

    expect(detail.questions[0].question).toBe('Observe puis réponds.');
    expect(detail.questions[0].questionImages).toEqual([{ src: 'https://cdn.example/q.png', alt: 'Carte & légende' }]);
    expect(detail.questions[0].statement).toBe('Figure');
    expect(detail.questions[0].statementImages).toEqual([{ src: png, alt: 'Schéma' }]);
    expect(detail.questions[0].choices[0]).toEqual({
      id: 9,
      text: 'Choix A',
      images: [{ src: '/media/choice.png', alt: null }],
    });
    expect(detail.questions[0].audio).toEqual({ title: 'Consigne audio', src: 'https://cdn.example/q.mp3' });
    expect(detail.introduction).toBe('Intro');
    expect(detail.introductionImages).toEqual([{ src: 'intro.jpg', alt: 'Bienvenue' }]);
    expect(detail.conclusion).toBeNull();
    expect(detail.conclusionImages).toEqual([{ src: png, alt: null }]);
  });

  it('extracts images from raw HTML without dropping data URIs', () => {
    expect(extractHtmlImages('<img src="https://cdn.example/a.png" alt="A"><img src="data:image/jpeg;base64,/9j/4AAQ">')).toEqual([
      { src: 'https://cdn.example/a.png', alt: 'A' },
      { src: 'data:image/jpeg;base64,/9j/4AAQ', alt: null },
    ]);
  });

  it('computes the school year from September', () => {
    expect(currentSchoolYear(new Date(2026, 11, 24))).toBe('2026-2027');
    expect(currentSchoolYear(new Date(2027, 5, 1))).toBe('2026-2027');
    expect(currentSchoolYear(new Date(2027, 8, 1))).toBe('2027-2028');
  });
});

describe('QCM writes (stubbed HTTP, never live)', () => {
  const session = makeSession({ accountId: '5618', accountKind: 'E', token: 'tok' });
  afterEach(() => vi.unstubAllGlobals());

  it('startQcm patches the participant with updateStartDate', async () => {
    const calls = stub({ code: 200, data: { debute: '2026-12-24 10:00:00' } });
    await expect(startQcm(session, 149, 237, 5904)).resolves.toEqual({ startedAt: '2026-12-24 10:00:00' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/qcms/149/associations/237/participants/5904.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('patch');
    expect(calls[0].payload).toEqual({ action: 'updateStartDate' });
  });

  it('finishQcm patches the participant with updateEndDate', async () => {
    const calls = stub({ code: 200, data: { fini: '2026-12-24 10:10:00' } });
    await expect(finishQcm(session, 149, 237, 5904)).resolves.toEqual({ finishedAt: '2026-12-24 10:10:00' });
    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/qcms/149/associations/237/participants/5904.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('patch');
    expect(calls[0].payload).toEqual({ action: 'updateEndDate' });
  });

  it('answerQcmQuestion sends a single id for radio and maps the result', async () => {
    const calls = stub({ code: 200, data: { repondu: '2026-12-24 10:05:00', resultat: '', points: 0 } });
    await expect(
      answerQcmQuestion(session, 149, 237, 5904, { responseId: 91943, questionId: 2819, choiceId: 12922 }),
    ).resolves.toEqual({ answeredAt: '2026-12-24 10:05:00', result: '', points: 0 });
    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/qcms/149/associations/237/participants/5904/reponse/91943.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('patch');
    expect(calls[0].payload).toEqual({ reponse: { id: 91943, idQuestion: 2819, idParticipant: 5904, choix: 12922 } });
  });

  it('answerQcmQuestion sends a sorted array for checkbox', async () => {
    const calls = stub({ code: 200, data: { repondu: '2026-12-24 10:06:00' } });
    await answerQcmQuestion(session, 149, 237, 5904, { responseId: 91943, questionId: 2819, choiceIds: [12923, 12922] });
    expect((calls[0].payload as { reponse: { choix: unknown } }).reponse.choix).toEqual([12922, 12923]);
  });

  it('answerQcmQuestion encodes text holes like the web client', async () => {
    const calls = stub({ code: 200, data: {} });
    await answerQcmQuestion(session, 149, 237, 5904, {
      responseId: 1,
      questionId: 2,
      textHoles: { '10': [' Paris ', 'Lyon'], '11': ['', ''] },
    });
    expect((calls[0].payload as { reponse: { choix: unknown } }).reponse.choix).toEqual({
      '10': Buffer.from('paris\u00a4lyon', 'utf8').toString('base64'),
      '11': '',
    });
  });

  it('refuses an answer that gives no choice or several kinds', () => {
    expect(() => encodeQcmChoice({ responseId: 1, questionId: 2 })).toThrow(/exactement un/);
    expect(() => encodeQcmChoice({ responseId: 1, questionId: 2, choiceId: 3, choiceIds: [3] })).toThrow(/exactement un/);
  });
});
