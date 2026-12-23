import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { flattenArchiveFolders, flattenedEntryPaths } from './flatten.js';
import { convertArchive } from './convertArchive.js';
import { listArchiveFiles, listArchiveFolders } from './listFiles.js';
import { sha256ArchiveEntry } from './hashing/sha256.js';

describe('flattenedEntryPaths', () => {
  it('keeps root names and prefixes nested names with their folders', () => {
    const names = flattenedEntryPaths(['ComicInfo.xml', 'Issue 1/01.jpg', 'Issue 1/Extras/02.jpg']);

    expect([...names]).toEqual([
      ['ComicInfo.xml', 'ComicInfo.xml'],
      ['Issue 1/01.jpg', 'Issue 1 - 01.jpg'],
      ['Issue 1/Extras/02.jpg', 'Issue 1 - Extras - 02.jpg'],
    ]);
  });

  it('numbers a name that clashes, ignoring case, and never renames a root entry', () => {
    const names = flattenedEntryPaths(['a/b.jpg', 'A - B.jpg', 'a/B.jpg', 'noext/README']);

    expect(names.get('A - B.jpg')).toBe('A - B.jpg');
    expect(names.get('a/b.jpg')).toBe('a - b (2).jpg');
    expect(names.get('a/B.jpg')).toBe('a - B (3).jpg');
    expect(names.get('noext/README')).toBe('noext - README');
  });

  it('moves a nested metadata file to the root when the root has none, and drops every other copy', () => {
    const names = flattenedEntryPaths(['Issue 1/ComicInfo.xml', 'Issue 2/ComicInfo.xml', 'Issue 1/MetronInfo.xml', 'Issue 1/01.jpg']);

    expect([...names]).toEqual([
      ['Issue 1/ComicInfo.xml', 'ComicInfo.xml'],
      ['Issue 1/MetronInfo.xml', 'MetronInfo.xml'],
      ['Issue 1/01.jpg', 'Issue 1 - 01.jpg'],
    ]);
  });

  it('drops a nested metadata file when the root already has one, ignoring case', () => {
    const names = flattenedEntryPaths(['comicinfo.xml', 'Issue 1/ComicInfo.xml', 'Issue 1/01.jpg']);

    expect(names.has('Issue 1/ComicInfo.xml')).toBe(false);
    expect(names.get('comicinfo.xml')).toBe('comicinfo.xml');
  });

  it('leaves out every entry inside a __MACOSX folder', () => {
    const names = flattenedEntryPaths(['01.jpg', '__MACOSX/._01.jpg', '__MACOSX/ComicInfo.xml', 'Part 1/__MACOSX/._02.jpg']);

    expect([...names]).toEqual([['01.jpg', '01.jpg']]);
  });

  it('leaves out other macOS and Windows system files', () => {
    const names = flattenedEntryPaths([
      '01.jpg',
      'Part 1/.DS_Store',
      'Part 1/._02.jpg',
      'Part 1/Thumbs.db',
      '.Trashes/03.jpg',
      'RECYCLER/04.jpg',
      'Part 1/02.jpg',
    ]);

    expect([...names]).toEqual([
      ['01.jpg', '01.jpg'],
      ['Part 1/02.jpg', 'Part 1 - 02.jpg'],
    ]);
  });

  it('honors a custom separator', () => {
    expect(flattenedEntryPaths(['x/y.png'], '_').get('x/y.png')).toBe('x_y.png');
  });
});

describe('flattenArchiveFolders', () => {
  it('moves every nested entry of a zip to the root, keeping its content', async () => {
    const zip = Buffer.from(
      zipSync({
        'Part 1/': new Uint8Array(),
        'Part 1/01.jpg': strToU8('one'),
        'Part 2/01.jpg': strToU8('two'),
        'ComicInfo.xml': strToU8('<ComicInfo/>'),
      }),
    );

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;
    const files = (await listArchiveFiles(flattened)).sort();

    expect(files).toEqual(['ComicInfo.xml', 'Part 1 - 01.jpg', 'Part 2 - 01.jpg']);
    expect(await sha256ArchiveEntry(flattened, 'Part 1 - 01.jpg')).toBe(await sha256ArchiveEntry(zip, 'Part 1/01.jpg'));
    expect(await sha256ArchiveEntry(flattened, 'Part 2 - 01.jpg')).toBe(await sha256ArchiveEntry(zip, 'Part 2/01.jpg'));
  });

  it('drops system folders, system files and small root __MACOSX files', async () => {
    const zip = Buffer.from(
      zipSync({
        'Part 1/01.jpg': strToU8('one'),
        '__MACOSX/': new Uint8Array(),
        '__MACOSX/Part 1/._01.jpg': strToU8('fork'),
        '__MACOSX - ._02.jpg': strToU8('fork'),
        'Part 1/._01.jpg': strToU8('fork'),
        'Part 1/desktop.ini': strToU8('[.ShellClassInfo]'),
        '.DS_Store': strToU8('finder'),
      }),
    );

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;

    expect(await listArchiveFiles(flattened)).toEqual(['Part 1 - 01.jpg']);
    expect(await listArchiveFolders(flattened)).toEqual([]);
  });

  it('keeps only the root ComicInfo.xml when a folder has another', async () => {
    const zip = Buffer.from(
      zipSync({
        'ComicInfo.xml': strToU8('<ComicInfo>root</ComicInfo>'),
        'Part 1/ComicInfo.xml': strToU8('<ComicInfo>nested</ComicInfo>'),
        'Part 1/01.jpg': strToU8('one'),
      }),
    );

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;

    expect((await listArchiveFiles(flattened)).sort()).toEqual(['ComicInfo.xml', 'Part 1 - 01.jpg']);
    expect(await sha256ArchiveEntry(flattened, 'ComicInfo.xml')).toBe(await sha256ArchiveEntry(zip, 'ComicInfo.xml'));
  });

  it('moves a nested ComicInfo.xml to the root when the root has none', async () => {
    const zip = Buffer.from(zipSync({ 'Part 1/ComicInfo.xml': strToU8('<ComicInfo/>'), 'Part 1/01.jpg': strToU8('one') }));

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;

    expect((await listArchiveFiles(flattened)).sort()).toEqual(['ComicInfo.xml', 'Part 1 - 01.jpg']);
    expect(await sha256ArchiveEntry(flattened, 'ComicInfo.xml')).toBe(await sha256ArchiveEntry(zip, 'Part 1/ComicInfo.xml'));
  });

  it('flattens a tar archive', async () => {
    const zip = Buffer.from(zipSync({ 'dir/sub/p.png': strToU8('p'), 'root.png': strToU8('r') }));
    const tar = (await convertArchive(zip, 'tar')) as Buffer;

    const flattened = (await flattenArchiveFolders(tar)) as Buffer;

    expect((await listArchiveFiles(flattened)).sort()).toEqual(['dir - sub - p.png', 'root.png']);
  });

  it('drops empty folders, leaving no folders at all', async () => {
    const zip = Buffer.from(zipSync({ 'Empty/': new Uint8Array(), 'Empty/Deeper/': new Uint8Array(), 'P00001.jpg': strToU8('a') }));

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;

    expect(await listArchiveFiles(flattened)).toEqual(['P00001.jpg']);
    expect(await listArchiveFolders(flattened)).toEqual([]);
  });

  it('leaves an archive with no folders unchanged in content', async () => {
    const zip = Buffer.from(zipSync({ 'P00001.jpg': strToU8('a') }));

    const flattened = (await flattenArchiveFolders(zip)) as Buffer;

    expect(await listArchiveFiles(flattened)).toEqual(['P00001.jpg']);
  });
});
