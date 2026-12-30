import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  encodeMessageContent,
  fetchMessageContacts,
  sendMessage,
  updateMessageState,
} from '../../src/client/messaging.js';
import { currentSchoolYear } from '../../src/client/qcms.js';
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

afterEach(() => {
  vi.unstubAllGlobals();
});

const session = makeSession({ accountId: '5618', accountKind: 'E', token: 'tok' });

describe('encodeMessageContent', () => {
  it('wraps plain text as HTML paragraphs and base64-encodes accents as entities', () => {
    const encoded = encodeMessageContent('Bonjour,\n\nÀ demain.');
    const html = Buffer.from(encoded, 'base64').toString('ascii');
    expect(html).toBe('<p>Bonjour,</p><p>&#192; demain.</p>');
  });
});

describe('fetchMessageContacts', () => {
  it('lists classmates from contacts/eleves', async () => {
    const calls = stub({
      code: 200,
      data: { contacts: [{ id: 88, type: 'E', nom: 'DURAND', prenom: 'Lea', civilite: '', messagerieActive: true }] },
    });

    const contacts = await fetchMessageContacts(
      makeSession({ accountId: '5618', accounts: [{ id: 5618, profile: { classe: { id: 17, libelle: 'TG3' } } }] }),
      'eleves',
    );

    expect(calls[0].url.pathname).toBe('/v3/messagerie/contacts/eleves.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('get');
    expect(calls[0].url.searchParams.get('idClasse')).toBe('17');
    expect(contacts[0]).toMatchObject({ id: 88, type: 'E', lastName: 'DURAND', firstName: 'Lea' });
  });

  it('asks the documented contacts endpoint and maps id/type', async () => {
    const calls = stub({
      code: 200,
      data: {
        contacts: [{ id: 231, type: 'P', nom: 'PICHON', prenom: 'Korin', civilite: 'Mme', messagerieActive: true, classes: [{ matiere: 'ANGLAIS' }] }],
      },
    });

    const contacts = await fetchMessageContacts(session, 'professeurs');

    expect(calls[0].url.pathname).toBe('/v3/messagerie/contacts/professeurs.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('get');
    expect(calls[0].url.searchParams.get('idEleve')).toBe('5618');
    expect(contacts).toEqual([
      { id: 231, type: 'P', lastName: 'PICHON', firstName: 'Korin', civility: 'Mme', function: 'ANGLAIS', messagingActive: true },
    ]);
  });
});

describe('sendMessage', () => {
  it('posts a new message with verbe=post and the documented payload', async () => {
    const calls = stub({ code: 200, data: { id: 32953 } });

    await expect(
      sendMessage(session, {
        subject: 'Message important',
        body: 'Bonjour',
        recipients: [{ id: 231, type: 'P', lastName: 'PICHON', firstName: 'Korin', civility: 'Mme' }],
      }),
    ).resolves.toEqual({ id: 32953, draft: false });

    expect(calls).toHaveLength(1);
    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/messages.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('post');
    const payload = calls[0].payload as {
      anneeMessages: string;
      message: { subject: string; content: string; brouillon: boolean; from: unknown; groupesDestinataires: unknown };
    };
    expect(payload.anneeMessages).toBe(currentSchoolYear());
    expect(payload.message.subject).toBe('Message important');
    expect(payload.message.brouillon).toBe(false);
    expect(payload.message.from).toEqual({ role: 'E', id: 5618, read: true });
    expect(payload.message.content).toBe(encodeMessageContent('Bonjour'));
    expect(payload.message.groupesDestinataires).toEqual([
      {
        selection: { type: 'P' },
        destinataires: [
          expect.objectContaining({ id: 231, type: 'P', nom: 'PICHON', prenom: 'Korin', to_cc_cci: 'to', isSelected: true }),
        ],
      },
    ]);
  });

  it('replies with responseId and the original sender when recipients are omitted', async () => {
    const calls = stub(
      {
        code: 200,
        data: {
          id: 4242,
          subject: 'Réunion',
          canAnswer: true,
          from: { id: 152, role: 'A', nom: 'DUPONT', prenom: 'K.', civilite: 'Mme' },
        },
      },
      { code: 200, data: { id: 5000 } },
    );

    await sendMessage(session, { subject: '', body: 'Bien reçu', replyToMessageId: '4242' });

    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/messages/4242.awp');
    expect(calls[1].url.searchParams.get('verbe')).toBe('post');
    const payload = calls[1].payload as { message: { subject: string; responseId: number; groupesDestinataires: Array<{ destinataires: Array<{ id: number; type: string }> }> } };
    expect(payload.message.responseId).toBe(4242);
    expect(payload.message.subject).toBe('Re: Réunion');
    expect(payload.message.groupesDestinataires[0].destinataires[0]).toMatchObject({ id: 152, type: 'A' });
  });

  it('uploads attachments to temporary storage then lists them in message.files', async () => {
    const calls: Array<{ url: URL; payload: unknown; body: RequestInit['body'] }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: URL, init: RequestInit) => {
        let payload: unknown = null;
        if (typeof init.body === 'string') {
          const data = new URLSearchParams(init.body).get('data');
          payload = data ? JSON.parse(data) : null;
        }
        calls.push({ url, payload, body: init.body });
        if (url.pathname === '/v3/televersement.awp') {
          return new Response(JSON.stringify({ code: 200, data: { unc: '\\\\STOCK-TMP\\tmp\\devoir.pdf', libelle: 'devoir.pdf' } }));
        }
        return new Response(JSON.stringify({ code: 200, data: { id: 77 } }));
      }),
    );

    await sendMessage(session, {
      subject: 'Devoir',
      body: 'Ci-joint',
      recipients: [{ id: 231, type: 'P' }],
      attachments: [{ filename: 'devoir.pdf', bytes: new TextEncoder().encode('%PDF') }],
    });

    expect(calls[0].url.pathname).toBe('/v3/televersement.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('post');
    expect(calls[0].url.searchParams.get('mode')).toBeNull();
    expect(calls[0].body).toBeInstanceOf(FormData);
    expect(calls[1].url.searchParams.get('verbe')).toBe('post');
    expect((calls[1].payload as { message: { files: unknown } }).message.files).toEqual([
      { id: '0', libelle: 'devoir.pdf', displayText: 'devoir.pdf', unc: '\\\\STOCK-TMP\\tmp\\devoir.pdf' },
    ]);
  });

  it('saves a draft without sending', async () => {
    const calls = stub({ code: 200, data: { id: 9 } });

    await expect(
      sendMessage(session, {
        subject: 'Brouillon',
        body: 'Pas encore',
        recipients: [{ id: 1, type: 'A' }],
        draft: true,
      }),
    ).resolves.toEqual({ id: 9, draft: true });

    expect((calls[0].payload as { message: { brouillon: boolean } }).message.brouillon).toBe(true);
  });
});

describe('updateMessageState', () => {
  it.each([
    ['mark_read', 'marquerCommeLu'],
    ['mark_unread', 'marquerCommeNonLu'],
    ['archive', 'archiver'],
    ['unarchive', 'desarchiver'],
  ] as const)('puts %s as action %s', async (action, wire) => {
    const calls = stub({ code: 200, data: {} });

    await updateMessageState(session, ['39354', '39355'], action, '2025-2026');

    expect(calls[0].url.pathname).toBe('/v3/eleves/5618/messages.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('put');
    expect(calls[0].payload).toEqual({ action: wire, ids: [39354, 39355], anneeMessages: '2025-2026' });
  });

  it('deletes with action supprimer and idDossier -5', async () => {
    const calls = stub({ code: 200, data: {} });

    await updateMessageState(session, ['16199'], 'delete', '2024-2025');

    expect(calls[0].url.searchParams.get('verbe')).toBe('put');
    expect(calls[0].payload).toEqual({
      action: 'supprimer',
      ids: [16199],
      anneeMessages: '2024-2025',
      idDossier: -5,
    });
  });
});
