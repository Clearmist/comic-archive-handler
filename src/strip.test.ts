import { describe, it, expect } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import { stripNonEssentialFiles } from './strip.js';
import { listArchiveFiles } from './listFiles.js';

describe('stripNonEssentialFiles', () => {
  it('keeps only image and xml entries by default', async () => {
    const zip = Buffer.from(
      zipSync({
        'page1.jpg': strToU8('img'),
        'ComicInfo.xml': strToU8('<ComicInfo/>'),
        'notes.txt': strToU8('irrelevant'),
        'thumbs.db': strToU8('junk'),
      }),
    );
    const stripped = (await stripNonEssentialFiles(zip)) as Buffer;
    const files = (await listArchiveFiles(stripped)).sort();

    expect(files).toEqual(['ComicInfo.xml', 'page1.jpg']);
  });

  it('keeps additional extensions when extraKeepExtensions is given', async () => {
    const zip = Buffer.from(
      zipSync({
        'page1.jpg': strToU8('img'),
        'metadata.json': strToU8('{}'),
      }),
    );
    const stripped = (await stripNonEssentialFiles(zip, { extraKeepExtensions: ['json'] })) as Buffer;
    const files = (await listArchiveFiles(stripped)).sort();

    expect(files).toEqual(['metadata.json', 'page1.jpg']);
  });

  it('drops the __MACOSX folder and small root __MACOSX files even when they are images', async () => {
    const zip = Buffer.from(
      zipSync({
        'P00001.jpg': strToU8('img'),
        '__MACOSX/': new Uint8Array(),
        '__MACOSX/._P00001.jpg': strToU8('fork'),
        '__MACOSX - ._P00002.jpg': strToU8('fork'),
        '__MACOSX - big.jpg': new Uint8Array(2048),
      }),
    );
    const stripped = (await stripNonEssentialFiles(zip)) as Buffer;

    expect((await listArchiveFiles(stripped)).sort()).toEqual(['P00001.jpg', '__MACOSX - big.jpg']);
  });

  it('drops other macOS and Windows system files even when their extension is kept', async () => {
    const zip = Buffer.from(
      zipSync({
        'P00001.jpg': strToU8('img'),
        'ComicInfo.xml': strToU8('<ComicInfo/>'),
        '._P00001.jpg': strToU8('fork'),
        '.DS_Store': strToU8('finder'),
        'Desktop.ini': strToU8('[.ShellClassInfo]'),
        'Thumbs.db': strToU8('thumbs'),
        'P00001.jpg:Zone.Identifier': strToU8('[ZoneTransfer]'),
        '.AppleDouble/P00001.jpg': strToU8('fork'),
        '$RECYCLE.BIN/old.jpg': strToU8('img'),
        'System Volume Information/ComicInfo.xml': strToU8('<ComicInfo/>'),
      }),
    );
    const stripped = (await stripNonEssentialFiles(zip, { extraKeepExtensions: ['ini', 'db', 'identifier'] })) as Buffer;

    expect((await listArchiveFiles(stripped)).sort()).toEqual(['ComicInfo.xml', 'P00001.jpg']);
  });
});
