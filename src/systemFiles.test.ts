import { describe, it, expect } from 'vitest';
import { isSystemFileEntry, isSystemFileName, isSystemPath } from './systemFiles.js';

describe('isSystemFileName', () => {
  it.each([
    '.DS_Store',
    '._P00001.jpg',
    '.LSOverride',
    '.VolumeIcon.icns',
    '.apdisk',
    'Thumbs.db',
    'thumbs.db',
    'Thumbs.db:encryptable',
    'ehthumbs.db',
    'ehthumbs_vista.db',
    'desktop.ini',
    'Desktop.ini',
    'P00001.jpg:Zone.Identifier',
  ])('matches %s', (name) => {
    expect(isSystemFileName(name)).toBe(true);
  });

  it.each(['P00001.jpg', 'ComicInfo.xml', '.hidden.jpg', 'Thumbs.db.jpg', 'my desktop.ini'])('does not match %s', (name) => {
    expect(isSystemFileName(name)).toBe(false);
  });
});

describe('isSystemPath', () => {
  it.each([
    '__MACOSX',
    '__MACOSX/',
    '__MACOSX/._P00001.jpg',
    '__macosx/._01.jpg',
    'Issue 1/__MACOSX/Issue 1/._01.jpg',
    '.AppleDouble/01.jpg',
    '.Spotlight-V100/Store-V2/store.db',
    '.Trashes/501/01.jpg',
    '.fseventsd/fseventsd-uuid',
    '.TemporaryItems/01.jpg',
    '.DocumentRevisions-V100/01.jpg',
    '.AppleDB/',
    '.AppleDesktop/',
    '$RECYCLE.BIN/S-1-5-21/01.jpg',
    'RECYCLER/01.jpg',
    'RECYCLED/01.jpg',
    'System Volume Information/IndexerVolumeGuid',
    'Issue 1/.DS_Store',
    'Issue 1/Thumbs.db',
    'Issue 1/01.jpg:Zone.Identifier',
  ])('matches %s', (entryPath) => {
    expect(isSystemPath(entryPath)).toBe(true);
  });

  it.each(['P00001.jpg', 'Issue 1/01.jpg', 'Issue 1/__MACOSX.jpg', 'Recycled Heroes/01.jpg', 'Issue 1/'])(
    'does not match %s',
    (entryPath) => {
      expect(isSystemPath(entryPath)).toBe(false);
    },
  );

  it('does not match a small root entry whose name only starts with a system folder name', () => {
    expect(isSystemPath('__MACOSX - ._P00001.jpg')).toBe(false);
  });
});

describe('isSystemFileEntry', () => {
  it('matches every path that isSystemPath matches, whatever its size', () => {
    expect(isSystemFileEntry('Issue 1/__MACOSX/Issue 1/01.jpg', 5000)).toBe(true);
    expect(isSystemFileEntry('Thumbs.db', 50_000)).toBe(true);
  });

  it('matches a small root entry whose name starts with a system folder name', () => {
    expect(isSystemFileEntry('__MACOSX - ._P00001.jpg', 212)).toBe(true);
    expect(isSystemFileEntry('__MACOSX - P00001.jpg', 1023)).toBe(true);
    expect(isSystemFileEntry('.AppleDouble - 01.jpg', 100)).toBe(true);
  });

  it('keeps a root entry of 1 KB or more, or of unknown size', () => {
    expect(isSystemFileEntry('__MACOSX - P00001.jpg', 1024)).toBe(false);
    expect(isSystemFileEntry('__MACOSX - P00001.jpg')).toBe(false);
  });

  it('needs a separator after the folder name', () => {
    expect(isSystemFileEntry('Recycled Heroes 01.jpg', 10)).toBe(false);
  });

  it('does not match ordinary entries', () => {
    expect(isSystemFileEntry('P00001.jpg', 10)).toBe(false);
    expect(isSystemFileEntry('Issue 1/__MACOSX.jpg', 10)).toBe(false);
  });
});
