import { Writable } from 'node:stream';
import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { hasComicMetadata, readArchiveMetadata, addMetadataToArchive, addMetadataSetToArchive } from './index.js';
import { convertArchive } from '../convertArchive.js';
import { listArchiveFiles } from '../listFiles.js';
import { ArchiveFormatError } from '../errors.js';

function sampleZip(): Buffer {
  return Buffer.from(zipSync({ 'page1.jpg': strToU8('fake-image-bytes') }));
}

describe('metadata detection and insertion', () => {
  it('reports absent metadata for a plain archive', async () => {
    const result = await hasComicMetadata(sampleZip());

    expect(result).toEqual({ present: false });
    expect(await readArchiveMetadata(sampleZip())).toBeNull();
  });

  it('adds a ComicInfo.xml when none exists', async () => {
    const withMeta = (await addMetadataToArchive(sampleZip(), { title: 'Added' }, 'ComicInfo')) as Buffer;
    const files = await listArchiveFiles(withMeta);

    expect(files).toContain('ComicInfo.xml');

    const detected = await hasComicMetadata(withMeta);

    expect(detected).toEqual({ present: true, schema: 'ComicInfo', path: 'ComicInfo.xml' });

    const read = await readArchiveMetadata(withMeta);

    expect(read?.schema).toBe('ComicInfo');
    expect(read?.metadata.title).toBe('Added');
  });

  it('readArchiveMetadata reads a specific non-preferred schema when both are present', async () => {
    const withComicInfo = (await addMetadataToArchive(sampleZip(), { title: 'CI' }, 'ComicInfo')) as Buffer;
    const withBoth = (await addMetadataToArchive(withComicInfo, { series: 'MI' }, 'MetronInfo')) as Buffer;

    const preferred = await readArchiveMetadata(withBoth);
    expect(preferred?.schema).toBe('ComicInfo');

    const metronInfo = await readArchiveMetadata(withBoth, 'MetronInfo');
    expect(metronInfo?.schema).toBe('MetronInfo');
    expect(metronInfo?.metadata.series).toBe('MI');
  });

  it('addMetadataSetToArchive writes several schemas in one rewrite, replacing the ones already there', async () => {
    const withComicInfo = (await addMetadataToArchive(sampleZip(), { title: 'Old' }, 'ComicInfo')) as Buffer;

    await expect(addMetadataSetToArchive(withComicInfo, { ComicInfo: { title: 'New' }, MetronInfo: { series: 'MI' } })).rejects.toThrow(
      'already contains ComicInfo.xml',
    );

    const withBoth = (await addMetadataSetToArchive(
      withComicInfo,
      { ComicInfo: { title: 'New' }, MetronInfo: { series: 'MI' } },
      { overwrite: true },
    )) as Buffer;
    const files = await listArchiveFiles(withBoth);

    expect(files.filter((file) => file.endsWith('.xml'))).toEqual(['ComicInfo.xml', 'MetronInfo.xml']);
    expect(files).toHaveLength((await listArchiveFiles(withComicInfo)).length + 1);
    expect((await readArchiveMetadata(withBoth, 'ComicInfo'))?.metadata.title).toBe('New');
    expect((await readArchiveMetadata(withBoth, 'MetronInfo'))?.metadata.series).toBe('MI');
  });

  it('writes metadata at the root and drops a copy inside a folder', async () => {
    const zip = Buffer.from(
      zipSync({
        'ComicInfo.xml': strToU8('<ComicInfo><Title>Root</Title></ComicInfo>'),
        'Issue 1/ComicInfo.xml': strToU8('<ComicInfo><Title>Nested</Title></ComicInfo>'),
        'Issue 1/01.jpg': strToU8('one'),
      }),
    );

    const written = (await addMetadataToArchive(zip, { title: 'New' }, 'ComicInfo', { overwrite: true })) as Buffer;

    expect((await listArchiveFiles(written)).sort()).toEqual(['ComicInfo.xml', 'Issue 1/01.jpg']);
    expect((await readArchiveMetadata(written))?.metadata.title).toBe('New');
  });

  it('replaces a ComicInfo.xml that only exists inside a folder with one at the root', async () => {
    const zip = Buffer.from(
      zipSync({ 'Issue 1/ComicInfo.xml': strToU8('<ComicInfo><Title>Nested</Title></ComicInfo>'), 'Issue 1/01.jpg': strToU8('one') }),
    );

    await expect(addMetadataToArchive(zip, { title: 'New' }, 'ComicInfo')).rejects.toThrow('already contains ComicInfo.xml');

    const written = (await addMetadataToArchive(zip, { title: 'New' }, 'ComicInfo', { overwrite: true })) as Buffer;

    expect((await listArchiveFiles(written)).sort()).toEqual(['ComicInfo.xml', 'Issue 1/01.jpg']);
    expect((await readArchiveMetadata(written))?.metadata.title).toBe('New');
  });

  it('addMetadataSetToArchive sets every schema in an asar header at once', async () => {
    const asar = (await convertArchive(sampleZip(), 'asar')) as Buffer;
    const withBoth = (await addMetadataSetToArchive(asar, { ComicInfo: { title: 'CI' }, MetronInfo: { series: 'MI' } })) as Buffer;

    expect((await readArchiveMetadata(withBoth, 'ComicInfo'))?.metadata.title).toBe('CI');
    expect((await readArchiveMetadata(withBoth, 'MetronInfo'))?.metadata.series).toBe('MI');
  });

  it('has flushed the whole archive to its output by the time it resolves', async () => {
    const chunks: Buffer[] = [];
    // A destination that takes a while to accept each write, as a file on disk does.
    const output = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        setTimeout(() => {
          chunks.push(chunk);
          callback();
        }, 5);
      },
    });

    await addMetadataToArchive(sampleZip(), { title: 'Added' }, 'ComicInfo', { output });

    expect(output.writableFinished).toBe(true);
    expect(await listArchiveFiles(Buffer.concat(chunks))).toContain('ComicInfo.xml');
  });

  it('adds a MetronInfo.xml when requested', async () => {
    const withMeta = (await addMetadataToArchive(sampleZip(), { series: 'Added Series' }, 'MetronInfo')) as Buffer;
    const detected = await hasComicMetadata(withMeta);

    expect(detected.schema).toBe('MetronInfo');
    expect(detected.path).toBe('MetronInfo.xml');
  });

  it('refuses to overwrite existing metadata unless { overwrite: true } is passed', async () => {
    const withMeta = (await addMetadataToArchive(sampleZip(), { title: 'First' }, 'ComicInfo')) as Buffer;

    await expect(addMetadataToArchive(withMeta, { title: 'Second' }, 'ComicInfo')).rejects.toThrow(ArchiveFormatError);

    const overwritten = (await addMetadataToArchive(withMeta, { title: 'Second' }, 'ComicInfo', {
      overwrite: true,
    })) as Buffer;
    const read = await readArchiveMetadata(overwritten);

    expect(read?.metadata.title).toBe('Second');
  });

  it('cross-schema conversion is intentionally lossy', async () => {
    const withComicInfo = (await addMetadataToArchive(
      sampleZip(),
      { title: 'ComicInfo-only field', series: 'Shared', blackAndWhite: true },
      'ComicInfo',
    )) as Buffer;
    const read = await readArchiveMetadata(withComicInfo);

    expect(read?.metadata.series).toBe('Shared');

    // Converting the same canonical object to MetronInfo drops ComicInfo-only fields.
    const { metadataToMetronInfoXml, metronInfoXmlToMetadata } = await import('./metronInfo.js');
    const asMetron = metronInfoXmlToMetadata(metadataToMetronInfoXml(read!.metadata));

    expect(asMetron.series).toBe('Shared');
    expect(asMetron.blackAndWhite).toBeUndefined();
  });
});
