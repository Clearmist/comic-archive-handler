import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { DuplicateEntryPathError, renameArchiveEntries } from './renameEntries.js';
import { listArchiveFiles } from './listFiles.js';
import { sha256ArchiveEntry } from './hashing/sha256.js';

describe('renameArchiveEntries', () => {
  it('renames the given entries, keeping their content, and leaves the rest alone', async () => {
    const zip = Buffer.from(
      zipSync({
        'P00001.jpg': strToU8('really a png'),
        'P00002.jpg': strToU8('a jpeg'),
        'ComicInfo.xml': strToU8('<ComicInfo/>'),
      }),
    );

    const renamed = (await renameArchiveEntries(zip, { 'P00001.jpg': 'P00001.png', 'missing.jpg': 'gone.jpg' })) as Buffer;

    expect((await listArchiveFiles(renamed)).sort()).toEqual(['ComicInfo.xml', 'P00001.png', 'P00002.jpg']);
    expect(await sha256ArchiveEntry(renamed, 'P00001.png')).toBe(await sha256ArchiveEntry(zip, 'P00001.jpg'));
  });

  it('accepts a Map', async () => {
    const zip = Buffer.from(zipSync({ 'a.jpg': strToU8('a') }));
    const renamed = (await renameArchiveEntries(zip, new Map([['a.jpg', 'a.webp']]))) as Buffer;
    expect(await listArchiveFiles(renamed)).toEqual(['a.webp']);
  });

  it('refuses a rename that would leave two entries at the same path', async () => {
    const zip = Buffer.from(zipSync({ 'a.jpg': strToU8('a'), 'a.png': strToU8('b') }));
    await expect(renameArchiveEntries(zip, { 'a.jpg': 'a.png' })).rejects.toBeInstanceOf(DuplicateEntryPathError);
  });
});
