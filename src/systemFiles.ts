/**
 * Folders that macOS and Windows add to a drive or a zip for their own
 * bookkeeping. Nothing inside one is part of a comic. `__MACOSX` holds the
 * resource forks and Finder attributes that macOS's Archive Utility adds to
 * a zip. The others hold Finder, Spotlight, Time Machine and Recycle Bin
 * data.
 */
export const SYSTEM_FOLDER_NAMES: readonly string[] = [
  '__MACOSX',
  '.AppleDouble',
  '.Spotlight-V100',
  '.Trashes',
  '.fseventsd',
  '.TemporaryItems',
  '.DocumentRevisions-V100',
  '.AppleDB',
  '.AppleDesktop',
  '$RECYCLE.BIN',
  'RECYCLER',
  'RECYCLED',
  'System Volume Information',
];

/** Files that macOS and Windows add next to a folder's contents, such as Finder settings and thumbnail caches. */
export const SYSTEM_FILE_NAMES: readonly string[] = [
  '.DS_Store',
  '.LSOverride',
  '.VolumeIcon.icns',
  '.apdisk',
  'Thumbs.db',
  'Thumbs.db:encryptable',
  'ehthumbs.db',
  'ehthumbs_vista.db',
  'desktop.ini',
];

/** The name prefix of an AppleDouble file, which holds another file's resource fork (`._01.jpg` for `01.jpg`). */
export const APPLE_DOUBLE_PREFIX = '._';

/** The name suffix of the NTFS stream that Windows adds to a downloaded file to mark where it came from. */
export const ZONE_IDENTIFIER_SUFFIX = ':Zone.Identifier';

/**
 * A root entry whose name starts with a system folder's name counts as a
 * system file only when it is smaller than this many bytes. Such an entry is
 * usually a resource fork that was moved out of its `__MACOSX` folder when
 * the archive was flattened, and those are a few hundred bytes. The limit
 * keeps a real page that happens to have such a name.
 */
export const SYSTEM_FILE_MAX_ROOT_SIZE = 1024;

const FOLDER_NAMES = new Set(SYSTEM_FOLDER_NAMES.map((name) => name.toLowerCase()));
const FILE_NAMES = new Set(SYSTEM_FILE_NAMES.map((name) => name.toLowerCase()));

/**
 * Whether a file name (without its folders) is one that macOS or Windows
 * adds: a name in `SYSTEM_FILE_NAMES`, an AppleDouble file (`._*`), or a
 * `*:Zone.Identifier` stream. Names are compared ignoring case.
 */
export function isSystemFileName(name: string): boolean {
  const lower = name.toLowerCase();

  return FILE_NAMES.has(lower) || lower.startsWith(APPLE_DOUBLE_PREFIX) || lower.endsWith(ZONE_IDENTIFIER_SUFFIX.toLowerCase());
}

/**
 * Whether `entryPath` alone shows it to be a system file: any of its
 * segments is a name in `SYSTEM_FOLDER_NAMES` (so a system folder's own
 * entry counts as well as everything inside it), or its file name passes
 * `isSystemFileName`. Names are compared ignoring case. This needs no size,
 * so it misses the small root entries that `isSystemFileEntry` also counts.
 */
export function isSystemPath(entryPath: string): boolean {
  const segments = entryPath.split('/').filter((segment) => segment.length > 0);

  if (segments.some((segment) => FOLDER_NAMES.has(segment.toLowerCase()))) {
    return true;
  }

  return entryPath.endsWith('/') ? false : isSystemFileName(segments.at(-1) ?? '');
}

/** After a system folder's name, the end of the name or punctuation (optionally after spaces), as in `__MACOSX - ._01.jpg`. */
const AFTER_FOLDER_NAME = /^(?:$|\s*[^\p{L}\p{N}\s])/u;

/** Whether a root entry's name starts with a system folder's name that a flatten could have joined to the rest with a separator. */
function startsWithSystemFolderName(name: string): boolean {
  const lower = name.toLowerCase();

  for (const folder of FOLDER_NAMES) {
    if (lower.startsWith(folder) && AFTER_FOLDER_NAME.test(lower.slice(folder.length))) {
      return true;
    }
  }

  return false;
}

/**
 * Whether an entry is a file that macOS or Windows added rather than part
 * of the comic. That is every entry that passes `isSystemPath`. It is also
 * a root entry whose name starts with a system folder's name (such as
 * `__MACOSX - ._01.jpg`) and is smaller than `SYSTEM_FILE_MAX_ROOT_SIZE`
 * bytes. A root entry whose size is unknown is not counted by that second
 * rule.
 */
export function isSystemFileEntry(entryPath: string, size?: number): boolean {
  if (isSystemPath(entryPath)) {
    return true;
  }

  return !entryPath.includes('/') && size !== undefined && size < SYSTEM_FILE_MAX_ROOT_SIZE && startsWithSystemFolderName(entryPath);
}
