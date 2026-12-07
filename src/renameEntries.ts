import type { ArchiveInput, ArchiveWriteOptions } from './types.js';
import type { ArchiveWriteEntry } from './archive/types.js';
import { getAdapter } from './archive/index.js';
import { detectArchiveType } from './detect.js';
import { carriedHeaderProperties } from './internal/asarHeader.js';
import { withOutput } from './internal/collectOutput.js';

/** Thrown when a rename would leave two entries at the same path. */
export class DuplicateEntryPathError extends Error {
  readonly entryPath: string;

  constructor(entryPath: string) {
    super(`Renaming would leave two entries at "${entryPath}"`);
    this.name = 'DuplicateEntryPathError';
    this.entryPath = entryPath;
  }
}

/**
 * Rewrites the archive with each entry named in `renames` (current path to
 * new path) under its new path, and every other entry unchanged. A path in
 * `renames` that the archive does not hold is ignored. Throws
 * `DuplicateEntryPathError`, before anything is written, when two entries
 * would end up at the same path.
 *
 * Like `renameArchiveImagesSequentially`, this lists the archive twice: once
 * to check the new paths, then again to stream the entries out.
 */
export async function renameArchiveEntries(
  input: ArchiveInput,
  renames: ReadonlyMap<string, string> | Readonly<Record<string, string>>,
  options: ArchiveWriteOptions = {},
): Promise<Buffer | void> {
  const renameMap = renames instanceof Map ? renames : new Map(Object.entries(renames));
  const type = await detectArchiveType(input);
  const adapter = getAdapter(type);

  const finalPaths = new Set<string>();
  for await (const entry of adapter.listEntries(input, { tempDir: options.tempDir })) {
    const finalPath = renameMap.get(entry.path) ?? entry.path;
    if (finalPaths.has(finalPath)) {
      throw new DuplicateEntryPathError(finalPath);
    }
    finalPaths.add(finalPath);
  }

  async function* output(): AsyncGenerator<ArchiveWriteEntry> {
    for await (const entry of adapter.listEntries(input, { tempDir: options.tempDir })) {
      yield { path: renameMap.get(entry.path) ?? entry.path, size: entry.size, content: entry.openReadStream() };
    }
  }

  // An asar archive keeps its metadata in the header, which a rewrite has to carry over.
  const carried = await carriedHeaderProperties(input, type);

  return withOutput(options.output, (destination) => adapter.write(output(), destination, { tempDir: options.tempDir, ...carried }));
}
