import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  copyCloudItems,
  createCloudFolder,
  deleteCloudItems,
  fetchCloudFiles,
  flattenStudentCloud,
  moveCloudItems,
  relativeStudentFolder,
  renameCloudItem,
  uploadCloudFile,
} from '../../src/client/cloud.js';
import { makeSession } from '../fakes/FakeEcoleDirecteClient.js';

interface Call {
  url: URL;
  payload: unknown;
  body: RequestInit['body'];
}

function stubJson(...bodies: unknown[]) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: URL, init: RequestInit) => {
      let payload: unknown = null;
      if (typeof init.body === 'string') {
        const data = new URLSearchParams(init.body).get('data');
        payload = data ? JSON.parse(data) : null;
      }
      calls.push({ url, payload, body: init.body });
      return new Response(JSON.stringify(bodies[Math.min(calls.length - 1, bodies.length - 1)]));
    }),
  );
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const session = makeSession({ accountId: '1234', accountKind: 'E' });

const root = {
  type: 'folder',
  libelle: '/',
  id: '\\0750123A\\E\\1234',
  isLoaded: true,
  children: [
    {
      type: 'folder',
      libelle: 'Cours',
      id: '\\0750123A\\E\\1234\\Cours',
      isLoaded: true,
      taille: 10,
      children: [{ type: 'file', libelle: 'notes.pdf', id: '\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf', taille: 42, date: '2026-03-23 16:24:00' }],
    },
  ],
};

describe('student cloud listing', () => {
  it('turns node ids into paths relative to the student root', () => {
    expect(relativeStudentFolder('\\0750123A\\E\\1234', '1234')).toBe('');
    expect(relativeStudentFolder('\\0750123A\\E\\1234\\Cours', '1234')).toBe('\\Cours');
  });

  it('flattens folders and files', () => {
    expect(flattenStudentCloud(root, '1234')).toEqual([
      { type: 'folder', name: 'Cours', folder: '\\Cours', parent: '', date: null, sizeBytes: 10, contentsListed: true },
      { type: 'file', name: 'notes.pdf', fileId: '\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf', parent: '\\Cours', date: '2026-03-23 16:24:00', sizeBytes: 42 },
    ]);
  });

  it('lists the student cloud with profondeur 3', async () => {
    const calls = stubJson({ code: 200, data: [root] });

    await fetchCloudFiles(session);

    expect(calls[0].url.pathname).toBe('/v3/cloud/E/1234.awp');
    expect(calls[0].url.searchParams.get('verbe')).toBe('get');
    expect(calls[0].payload).toEqual({ profondeur: 3 });
  });
});

describe('student cloud writes', () => {
  it('creates a folder with the documented post payload', async () => {
    const calls = stubJson(
      { code: 200, data: [root] },
      { code: 200, data: { type: 'folder', libelle: 'Test', id: '\\0750123A\\E\\1234\\Test', taille: 0, date: '2026-03-26 20:24:00' } },
    );

    await expect(createCloudFolder(session, 'Test')).resolves.toEqual({
      type: 'folder',
      name: 'Test',
      id: '\\0750123A\\E\\1234\\Test',
      date: '2026-03-26 20:24:00',
      sizeBytes: 0,
    });

    expect(calls[1].url.pathname).toBe('/v3/cloud/E/1234.awp');
    expect(calls[1].url.searchParams.get('verbe')).toBe('post');
    expect(calls[1].payload).toEqual({
      parentNode: { id: '\\0750123A\\E\\1234', type: 'folder' },
      libelle: 'Test',
      typeRessource: 'folder',
    });
  });

  it('uploads with mode=CLOUD and dest set to the folder path', async () => {
    const calls = stubJson(
      { code: 200, data: [root] },
      { code: 200, data: { type: 'file', libelle: 'note.txt', id: '\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\note.txt', taille: 4 } },
    );

    await uploadCloudFile(session, { filename: 'note.txt', bytes: new TextEncoder().encode('note') });

    expect(calls[1].url.pathname).toBe('/v3/televersement.awp');
    expect(calls[1].url.searchParams.get('verbe')).toBe('post');
    expect(calls[1].url.searchParams.get('mode')).toBe('CLOUD');
    expect(calls[1].url.searchParams.get('dest')).toBe('\\0750123A\\E\\1234');
    expect(calls[1].body).toBeInstanceOf(FormData);
    expect((calls[1].body as FormData).get('file')).toBeTruthy();
  });

  it('renames with verbe=put and newLibelle', async () => {
    const calls = stubJson(
      { code: 200, data: [root] },
      { code: 200, data: { newId: '\\0750123A\\E\\1234\\Cours', newLibelle: 'Archives' } },
    );

    await expect(renameCloudItem(session, '\\0750123A\\E\\1234\\Cours', 'Archives')).resolves.toEqual({
      newId: '\\0750123A\\E\\1234\\Cours',
      newName: 'Archives',
    });
    expect(calls[1].url.pathname).toBe('/v3/cloud/E/1234.awp');
    expect(calls[1].url.searchParams.get('verbe')).toBe('put');
    expect(calls[1].payload).toMatchObject({ newLibelle: 'Archives', node: { id: '\\0750123A\\E\\1234\\Cours' } });
  });

  it('deletes through visibility.awp verbe=delete', async () => {
    const calls = stubJson({ code: 200, data: [root] }, { code: 200, data: {} });

    await deleteCloudItems(session, ['\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf']);

    expect(calls[1].url.pathname).toBe('/v3/cloud/E/1234/visibility.awp');
    expect(calls[1].url.searchParams.get('verbe')).toBe('delete');
    expect((calls[1].payload as { tabNodes: Array<{ id: string }> }).tabNodes[0].id).toBe(
      '\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf',
    );
  });

  it('copies with verbe=copy into the destination folder', async () => {
    const calls = stubJson(
      { code: 200, data: [root] },
      { code: 200, data: [root] },
      { code: 200, data: [root] },
    );

    await copyCloudItems(session, ['\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf'], '\\Cours');

    expect(calls[2].url.searchParams.get('verbe')).toBe('copy');
    expect(calls[2].payload).toMatchObject({
      parentNode: { id: '\\0750123A\\E\\1234', type: 'folder' },
    });
  });

  it('moves by copying then deleting', async () => {
    const calls = stubJson(
      { code: 200, data: [root] },
      { code: 200, data: [root] },
      { code: 200, data: [root] },
      { code: 200, data: [root] },
      { code: 200, data: {} },
    );

    await moveCloudItems(session, ['\\\\CLOUD09\\cloud\\0750123A\\E\\1234\\Cours\\notes.pdf']);

    expect(calls.map((call) => call.url.searchParams.get('verbe'))).toEqual(['get', 'get', 'copy', 'get', 'delete']);
  });
});
