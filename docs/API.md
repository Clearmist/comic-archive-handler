# API Reference

Package: `@clearmist-labs/comic-archive-handler`

The package is ESM-only and requires Node.js 18 or newer. Archive inputs are either a filesystem path or a `Buffer`. Functions that produce archives return a `Buffer` by default. Pass an `output` path or writable stream to stream the result and receive `void` instead.

Most runtime functions are available as named exports and as properties of the default export. Type-only exports are available to TypeScript consumers but are not runtime properties of the default export.

## Archive detection

### `detectArchiveType(input)`

Detects an archive from its magic bytes and returns `'zip'`, `'rar'`, `'tar'`, `'asar'`, `'7z'`, `'ace'`, or `'unknown'`.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
import { detectArchiveType } from '@clearmist-labs/comic-archive-handler';

const type = await detectArchiveType('/books/example.cbz');
console.log(type); // 'zip'
```

### `isZip(input)`, `isRar(input)`, `isTar(input)`, `isAsar(input)`, `is7z(input)`, `isAce(input)`

Convenience predicates that detect an archive and return whether it matches the named format. `isAce` detects ACE (`.cba`) archives, but every actual ACE operation (read, write, or conversion) throws `UnsupportedOperationError`. See [`UnsupportedOperationError`](#unsupportedoperationerror).

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
import { isZip } from '@clearmist-labs/comic-archive-handler';

if (await isZip(comicBuffer)) {
  console.log('This is a CBZ-style ZIP archive.');
}
```

## Archive operations

### `convertArchive(input, targetType, options?)`

Converts an archive to `zip`, `rar`, `tar`, `asar`, or `7z`. Entries are copied as-is unless image conversion is requested. Every function that writes a zip stores `jpg`, `jpeg`, `png`, `gif`, `webp` and `avif` entries uncompressed, since their data is already compressed, and deflates everything else. Writing RAR is unsupported and throws `UnsupportedOperationError`. ACE is not supported in either direction: converting an ACE archive to another format, or converting to `'ace'`, both throw `UnsupportedOperationError`. With `options.image`, a page that can't be converted cleanly rejects the whole conversion with a [`CorruptImageError`](#corruptimageerror) naming the page; see [`convertImageBuffer`](#convertimagebuffer).

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `targetType: 'zip' | 'rar' | 'tar' | 'asar' | '7z' | 'ace'` - The output container format.
- `options.tempDir?: string` - Directory for staging operations that need real files, notably ASAR writes, all 7z operations, and RAR reads.
- `options.output?: string | Writable` - Output file path or writable stream. Without it, the function returns `Promise<Buffer>`.
- `options.image?: { format: ImageOutputFormat; options?: ImageConvertOptions }` - Re-encode image entries while converting the archive.
- `options.image.format` - `'webp'`, `'avif'`, `'jpg'`, or `'png'`.
- `options.image.options` - Image format options described under [`convertImageBuffer`](#convertimagebuffer).
- `options.image.concurrency?: number | (() => number)` - How many images to convert at once. Defaults to `1`. A function is called again before each conversion starts, so the limit can follow the caller's load while the archive is converted. Entry order in the output is unchanged. Image work runs on libuv's threadpool, which is shared by every worker thread in the process and defaults to 4 threads, and each image in flight holds one threadpool thread until it finishes. To run more than 4 images at once, raise `UV_THREADPOOL_SIZE` before the process first uses the threadpool.
- `options.metadata?: Partial<Record<MetadataSchema, ComicMetadata>>` - Replaces the source's embedded comic metadata. The source's `ComicInfo.xml`/`MetronInfo.xml` entries are dropped (an ASAR source's header metadata is never copied), then each given schema is written as an ASAR header key when the target is `asar`, or as a root-level `ComicInfo.xml`/`MetronInfo.xml` entry otherwise. Without it, an ASAR source's header metadata is not carried into the output.
- `options.strip?: boolean | { extraKeepExtensions?: string[] }` - Also drops every entry that is not an image or an XML file, and every file that macOS or Windows added, as [`stripNonEssentialFiles`](#stripnonessentialfilesinput-options) would, without a second rewrite of the archive.
- `options.renameImages?: boolean | { start?: number; pad?: number }` - Also renames the image entries to `P#####.<extension>`, as [`renameArchiveImagesSequentially`](#renamearchiveimagessequentiallyinput-options) would, without a second rewrite of the archive. Pages are numbered in natural sort order of their names in the source, and a re-encoded page gets its new extension.
- `options.onEntry?: (entry: ConvertedArchiveEntry) => void` - Called with each entry as it is handed to the target archive, in the order written. `entry.path` is its path in the target and `entry.sourcePath` its path in the source, absent for a metadata file written from `options.metadata`. `entry.reencoded` is `{ size, sha256 }` of the new content for an image the conversion re-encoded, and absent for an entry copied unchanged. This tells a caller what the output holds without reading it back.

**Example**

```js
import { convertArchive } from '@clearmist-labs/comic-archive-handler';

const output = await convertArchive('/books/example.cbr', 'zip', {
  output: '/books/example.cbz',
  image: { format: 'webp', options: { webp: { quality: 92 } } },
});

// Move a ComicInfo.xml entry into the ASAR header
const { metadata } = await readArchiveMetadata('/books/example.cbz', 'ComicInfo');
await convertArchive('/books/example.cbz', 'asar', { output: '/books/example.cbas', metadata: { ComicInfo: metadata } });

// Convert, clean and renumber in one rewrite, collecting what was written
const written = [];
await convertArchive('/books/example.cbr', 'zip', {
  output: '/books/example.cbz',
  image: { format: 'webp' },
  strip: true,
  renameImages: true,
  onEntry: (entry) => written.push(entry),
});
// [{ path: 'P00001.webp', sourcePath: 'scan 1.jpg', reencoded: { size: 606890, sha256: '...' } }, ...]
```

### `listArchiveFiles(input)`

Lists every file entry path in an archive, in archive iteration order. It returns paths only; entry contents are not read. Folders are never listed; see [`listArchiveFolders`](#listarchivefoldersinput).

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
const files = await cah.listArchiveFiles(comicBuffer);
console.log(files); // ['P00001.jpg', 'ComicInfo.xml', ...]
```

### `listArchiveFolders(input)`

Lists the path of every folder in an archive, without a trailing `/`, empty folders included where the container records them. Zip, tar, and RAR store a folder as an entry of its own, so an archive written without folder entries only shows its folders through the paths of the files in them. ASAR and 7z always know every folder. For 7z this extracts the archive, as any 7z listing does.

**Example**

```js
const folders = await cah.listArchiveFolders(comicBuffer);
console.log(folders); // ['Issue 1', 'Issue 1/Extras', 'Empty']
```

### `readArchiveEntry(input, entryPath)`

Reads one archive entry and returns its contents as a `Buffer`. Throws `MetadataNotFoundError` when the entry does not exist.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `entryPath: string` - Exact archive entry path.

**Example**

```js
const page = await cah.readArchiveEntry(comicBuffer, 'P00001.jpg');
```

### `readArchiveEntries(input, options?)`

Reads every entry's contents and SHA256 in a single pass over the archive, yielding `{ path, size?, buffer, sha256 }` in archive iteration order. Prefer this over calling `readArchiveEntry`/`sha256ArchiveEntry` once per entry: zip and asar support real random access, but the sequential/CLI-driven formats (rar, 7z, ace, tar) re-scan the archive from the start on every such call: reading every entry that way costs O(n^2) instead of O(n) for those formats. It also avoids reading each entry's data twice (once for the hash, once for the buffer).

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `options.onEntryError?: (entryPath: string, error: unknown) => void` - When given, an entry whose data can't be read is reported here and skipped instead of ending the pass, so the entries after it are still read. An error from the listing itself still ends the pass (see [`findCorruptArchiveImages`](#findcorruptarchiveimagesinput-options)).
- `options.onFolder?: (folderPath: string) => void` - Called with each folder's path during the same pass, since folders are never yielded as entries. It reports the same folders as [`listArchiveFolders`](#listarchivefoldersinput).

**Example**

```js
for await (const entry of cah.readArchiveEntries(comicBuffer)) {
  console.log(entry.path, entry.sha256);
}
```

### `readArchiveImageInfo(input)`

Returns `{ name, path, width, height, type }` for every image entry in an archive, in archive iteration order. Image entries are identified by extension (see `isImagePath`), and non-image entries are skipped without being read. `name` is the file name without its directory, and `type` is the format detected from the entry's contents rather than its extension (`jpeg`, `png`, `gif`, `webp`, `tiff`, `bmp`, and so on). When an entry's contents are not a readable image, `width`, `height`, and `type` are `null`.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
const images = await cah.readArchiveImageInfo(comicBuffer);
console.log(images[0]); // { name: 'P00001.jpg', path: 'pages/P00001.jpg', width: 1988, height: 3056, type: 'jpeg' }
```

### `findCorruptArchiveImages(input, options?)`

Runs [`findImageStructureProblem`](#findimagestructureproblemimage) over every image entry in an archive and returns `{ path, reason }` for each entry with a problem, in archive iteration order. An empty array means every image passed. Image entries are identified by extension (see `isImagePath`), and non-image entries are skipped without being read. Without `options.decode` it doesn't decode any pixels, so it is cheap enough to run before accepting an archive for image conversion. Damage inside a JPEG's image data is only found by decoding.

An entry whose data can't be read out of the archive, such as a zip entry that fails to decompress, is reported with a reason starting `unreadable: ` (see `unreadableEntryReason`), and the entries after it are still checked. An error from the archive's listing itself is thrown: 7z extracts the whole archive before listing it, and a damaged tar header stops the stream, so neither can skip past a bad entry.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `options.decode?: boolean` - Also decode every image that passes the structure check (see [`findDecodedImageProblem`](#finddecodedimageproblemimage-decoder)), which finds damage inside the image data too. Much slower.

**Example**

```js
const corrupt = await cah.findCorruptArchiveImages('/books/example.cbz');
console.log(corrupt); // [{ path: 'P00002.jpg', reason: 'truncated: the file ends before its end-of-image marker' }]
```

### `renameArchiveImagesSequentially(input, options?)`

Renames image entries in natural-sort order to `P#####.<extension>`, while leaving other entries unchanged.

**Options**

- `options.start?: number` - First page number. Defaults to `1`.
- `options.pad?: number` - Number of digits in the page number. Defaults to `5`.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const renamed = await cah.renameArchiveImagesSequentially(comicBuffer, {
  start: 0,
  pad: 4,
});
// Images become P0000.jpg, P0001.jpg, ...
```

### `renameArchiveEntries(input, renames, options?)`

Renames the entries named in `renames`, a `Map` or plain object from an entry's current path to its new path, and copies every other entry unchanged. A path the archive does not hold is ignored. Throws `DuplicateEntryPathError` (with the clashing `entryPath`) before anything is written when two entries would end up at the same path.

**Options**

- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
// A PNG page that was saved with a .jpg extension
await cah.renameArchiveEntries('/books/example.cbz', { 'P00001.jpg': 'P00001.png' }, { output: '/books/example.fixed.cbz' });
```

### `combineArchives(target, source, options)`

Builds one archive from the pages of two. The pages listed in `options.pages` are written in that order, each renamed to `P#####.<extension>`, followed by every non-image entry of `target` (its `ComicInfo.xml`, for example) unchanged. An image of either archive that `options.pages` doesn't list is left out, as is every non-image entry of `source`. Throws `ArchiveFormatError` when a listed page is missing, is listed twice, or isn't an image.

**Options**

- `target: ArchiveInput` - The archive whose metadata and other entries are kept.
- `source: ArchiveInput` - The archive pages are taken from as well.
- `options.pages: { from: 'target' | 'source'; path: string }[]` - Every page of the output, in order.
- `options.targetType?: ArchiveType` - The container to write. Defaults to the type of `target`. An asar target written as asar keeps its header properties.
- `options.start?: number` - First page number. Defaults to `1`.
- `options.pad?: number` - Number of digits in the page number. Defaults to `5`.
- `options.tempDir?: string` - Temporary staging directory. Both archives' kept entries are staged here before the output is written.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
await cah.combineArchives('/books/part1.cbz', '/books/part2.cbr', {
  pages: [
    { from: 'target', path: 'P00001.jpg' },
    { from: 'source', path: '001.jpg' },
  ],
  output: '/books/combined.cbz',
});
```

### `extractArchive(input, destDir, options?)`

Extracts every entry in an archive to real files under `destDir`, preserving relative paths. `destDir` is created if it doesn't exist. Throws `ArchiveFormatError` for an undetectable format, or `UnsupportedOperationError` for ACE.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `destDir: string` - Destination directory entries are written under.
- `options.tempDir?: string` - Temporary staging directory for 7z or RAR reads.

**Example**

```js
const files = await cah.extractArchive('/books/example.cbz', '/tmp/extracted');
console.log(files); // ['ComicInfo.xml', 'P00001.jpg', ...]
```

### `stripNonEssentialFiles(input, options?)`

Keeps image files and XML files, removing other archive entries such as thumbnails or desktop metadata. Files that macOS or Windows added are removed even when they have a kept extension (see [`isSystemFileEntry`](#issystemfileentryentrypath-size)).

**Options**

- `options.extraKeepExtensions?: string[]` - Additional extensions to preserve, without leading dots. Matching is case-insensitive.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const cleaned = await cah.stripNonEssentialFiles(comicBuffer, {
  extraKeepExtensions: ['json'],
});
```

### `flattenArchiveFolders(input, options?)`

Moves every entry inside a folder to the root of the archive and leaves root entries unchanged. A nested entry's new name is its folder names and file name joined with `options.separator`, so `Part 1/01.jpg` becomes `Part 1 - 01.jpg` and pages keep their order when sorted by name. When a new name clashes with another entry's name (ignoring case), ` (2)`, ` (3)`, and so on are added before its extension. Root entries are never renamed. A `ComicInfo.xml` or `MetronInfo.xml` inside a folder is not prefixed, since metadata is only read from the root: the first one of each name moves to the root under its own name when no root entry has that name (ignoring case), and any other copy is dropped. Files that macOS or Windows added are not written either (see [`isSystemFileEntry`](#issystemfileentryentrypath-size)). Folder entries are not written, so the result has no folders, empty ones included.

**Options**

- `options.separator?: string` - Joins the folder names and file name. Defaults to `' - '`.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const flattened = await cah.flattenArchiveFolders(comicBuffer);
// 'Issue 1/01.jpg' becomes 'Issue 1 - 01.jpg'
```

### `flattenedEntryPaths(entryPaths, separator?)`

Returns a `Map` from each entry path to the root-level name `flattenArchiveFolders` gives it, without reading or writing an archive. A nested metadata file that `flattenArchiveFolders` drops is left out of the map, and so is every entry that [`isSystemPath`](#issystemfileentryentrypath-size) matches.

```js
cah.flattenedEntryPaths(['ComicInfo.xml', 'Issue 1/01.jpg']);
// Map { 'ComicInfo.xml' => 'ComicInfo.xml', 'Issue 1/01.jpg' => 'Issue 1 - 01.jpg' }
```

### `isSystemFileEntry(entryPath, size?)`

Returns whether an entry is a file that macOS or Windows added rather than part of the comic. Names are compared ignoring case. An entry counts when any of these is true:

- Any folder in its path, or the entry itself, is named `__MACOSX`, `.AppleDouble`, `.Spotlight-V100`, `.Trashes`, `.fseventsd`, `.TemporaryItems`, `.DocumentRevisions-V100`, `.AppleDB`, `.AppleDesktop`, `$RECYCLE.BIN`, `RECYCLER`, `RECYCLED` or `System Volume Information` (`SYSTEM_FOLDER_NAMES`).
- Its file name is `.DS_Store`, `.LSOverride`, `.VolumeIcon.icns`, `.apdisk`, `Thumbs.db`, `Thumbs.db:encryptable`, `ehthumbs.db`, `ehthumbs_vista.db` or `desktop.ini` (`SYSTEM_FILE_NAMES`).
- Its file name starts with `._` (an AppleDouble resource fork) or ends with `:Zone.Identifier` (a Windows download marker).
- It sits at the archive's root, its name starts with one of the folder names above followed by punctuation, and it is smaller than `SYSTEM_FILE_MAX_ROOT_SIZE` (1024) bytes. This is usually a resource fork that an earlier flatten moved out of its folder, such as `__MACOSX - ._P00001.jpg`. A root entry whose `size` is not given is not counted by this rule.

`isSystemPath(entryPath)` checks every rule except the last one, so it needs no size. `isSystemFileName(name)` checks only a file name against the second and third rules.

```js
cah.isSystemFileEntry('__MACOSX/._P00001.jpg'); // true
cah.isSystemFileEntry('Issue 1/Thumbs.db'); // true
cah.isSystemFileEntry('__MACOSX - ._P00001.jpg', 212); // true
cah.isSystemFileEntry('__MACOSX - ._P00001.jpg', 4096); // false
cah.isSystemPath('$RECYCLE.BIN/P00001.jpg'); // true
cah.isSystemFileName('Desktop.ini'); // true
```

### `removeArchiveEntry(input, entryPath, options?)`

Removes a single named entry from an archive, leaving every other entry unchanged. Throws `MetadataNotFoundError` when no entry matches `entryPath`.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `entryPath: string` - Exact archive entry path to remove.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const trimmed = await cah.removeArchiveEntry(comicBuffer, 'thumbs.db');
```

## Metadata

`ComicMetadata` is the canonical metadata shape, covering every field defined by both bundled schemas (`schemas/ComicInfo v2.1.xsd` and `schemas/MetronInfo v1.1.xsd`). See [`schemaVersions.ts`](../src/metadata/schemaVersions.ts) if those XSDs are ever upgraded. Conversion between ComicInfo.xml and MetronInfo.xml is intentionally lossy when a field has no equivalent in the target schema; the complete field mapping is maintained in `src/metadata/schema.ts`.

List fields that MetronInfo represents as an element with an optional `id` attribute (`genres`, `tags`, `characters`, `teams`, `locations`, `stories`, `reprints`) accept either a plain string or a `{ name, id? }` object (see [`MetronResource`](#types)); the `id` is preserved on round-trip through MetronInfo.xml and dropped when writing ComicInfo.xml, which has no equivalent concept.

### `metadataToComicInfoXml(metadata)`

Serializes canonical metadata to a ComicInfo.xml document string. Elements are written in the exact order required by the schema's `xs:sequence`.

**Options**

- `metadata: ComicMetadata` - Canonical metadata. In addition to the common fields (`title`, `series`, `number`, `summary`, `genres`, `tags`, `credits`, `pages`), this writes ComicInfo-specific fields: `blackAndWhite`, `manga`, `alternateSeries`, `alternateNumber`, `alternateCount`, `scanInformation`, `seriesGroup`, `mainCharacterOrTeam`, and `review`.

**Example**

```js
const xml = cah.metadataToComicInfoXml({
  title: 'The Example',
  series: 'Examples',
  number: '1',
  genres: ['Adventure'],
  credits: [{ name: 'Jane Doe', role: 'Writer' }],
});
```

### `comicInfoXmlToMetadata(xml)`

Parses a ComicInfo.xml string or `Buffer` into canonical metadata.

**Options**

- `xml: string | Buffer` - ComicInfo.xml content.

**Example**

```js
const metadata = cah.comicInfoXmlToMetadata(xml);
console.log(metadata.series);
```

### `metadataToMetronInfoXml(metadata)`

Serializes canonical metadata to a MetronInfo.xml document string.

**Options**

- `metadata: ComicMetadata` - Canonical metadata. In addition to the common fields, MetronInfo supports fields with no ComicInfo equivalent: `identifiers` (external database links), `publisherId`, `imprintId`, `seriesId`, `seriesLang`, `seriesStartYear`, `seriesIssueCount`, `seriesVolumeCount`, `seriesAlternativeNames`, `mangaVolume`, `collectionTitle`, `stories`, `prices`, `universes`, `reprints`, `communityRatingCount`, `gtinUpc`, and `lastModified`. Credits accept optional `creatorId`/`roleId`, and story arcs accept an optional `id`.

**Example**

```js
const xml = cah.metadataToMetronInfoXml({
  series: 'Examples',
  seriesSort: 'Examples',
  number: '1',
  coverDate: { year: 2026, month: 9, day: 12 },
  identifiers: [{ source: 'Metron', value: '12345', primary: true }],
});
```

### `metronInfoXmlToMetadata(xml)`

Parses a MetronInfo.xml string or `Buffer` into canonical metadata.

**Options**

- `xml: string | Buffer` - MetronInfo.xml content.

**Example**

```js
const metadata = cah.metronInfoXmlToMetadata(metronXml);
console.log(metadata.coverDate);
```

### `metadataToXml(metadata, schema)` and `xmlToMetadata(xml, schema)`

Schema-selecting wrappers around the format-specific metadata converters.

**Options**

- `metadata: ComicMetadata` or `xml: string | Buffer` - Metadata object or XML document.
- `schema: 'ComicInfo' | 'MetronInfo'` - XML schema to write or parse.

**Example**

```js
const xml = cah.metadataToXml({ title: 'Example' }, 'ComicInfo');
const metadata = cah.xmlToMetadata(xml, 'ComicInfo');
```

### `validateMetadataXml(xml, schema)`

Validates an XML document against the bundled XSD for `'ComicInfo'` or `'MetronInfo'`, using [`xmllint-wasm`](https://www.npmjs.com/package/xmllint-wasm) (a WASM build of libxml2; no native or Java dependency). Returns `{ valid, issues }`; `issues` is empty when the document conforms, otherwise it has one entry per schema violation with the offending element/attribute in `message` and, where available, a `line` number.

Because the validator implements XSD 1.0, it cannot check the two `<xs:assert>` business rules in MetronInfo.xml v1.1 (at most one primary `URL`, at most one primary `ID`); everything else in both schemas is enforced.

**Options**

- `xml: string | Buffer` - XML document to validate.
- `schema: 'ComicInfo' | 'MetronInfo'` - Schema to validate against.

**Example**

```js
const xml = cah.metadataToComicInfoXml({ title: 'The Example' });
const { valid, issues } = await cah.validateMetadataXml(xml, 'ComicInfo');

if (!valid) {
  // Find out why your schema is invalid.
  for (const issue of issues) {
    console.log(issue.line, issue.message);
  }
}
```

**ASAR is the one exception to everything below**: an asar archive never
stores metadata as a `ComicInfo.xml`/`MetronInfo.xml` entry. Instead,
`hasComicMetadata`/`readArchiveMetadata`/`addMetadataToArchive`/
`removeComicMetadata` all read/write a `comicMetadata` key embedded directly
in the asar container's own header (the small JSON block at the start of
every `.asar` file, alongside the header's existing `files` key), as plain
JSON; no XML involved. This is transparent to callers: the same four
functions work identically regardless of archive type, and `schema` still
selects `'ComicInfo'` vs `'MetronInfo'` field semantics either way. A
`ComicInfo.xml`/`MetronInfo.xml` _entry_ inside an asar archive is never
read as metadata by any of these functions.

### `hasComicMetadata(input)`

Checks for a root-level or nested `ComicInfo.xml` or `MetronInfo.xml` entry without parsing it (or, for asar, a `comicMetadata` header key). Returns `{ present, schema?, path?, bothPresent? }`. `path` is only set for a real archive entry (never for asar); `bothPresent` (asar only) is `true` when both `ComicInfo` and `MetronInfo` are present in the header.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
const result = await cah.hasComicMetadata(comicBuffer);
if (result.present) {
  console.log(result.schema, result.path);
}
```

### `readArchiveMetadata(input, schema?)`

Finds and parses metadata. With no `schema`, returns whichever is found first (asar checks ComicInfo before MetronInfo). Pass `schema` to read that one specifically regardless of preference. The only way to read a non-preferred schema back out of an asar archive that has both, since asar metadata isn't addressable by path. Returns `{ schema, metadata }`, or `null` when that metadata isn't present.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `schema?: 'ComicInfo' | 'MetronInfo'` - Read this specific schema instead of whichever is preferred.

**Example**

```js
const result = await cah.readArchiveMetadata(comicBuffer);
console.log(result?.metadata.title);
```

### `addMetadataToArchive(input, metadata, schema, options?)`

Adds a `ComicInfo.xml` or `MetronInfo.xml` entry to the root of an archive (or, for asar, sets the `comicMetadata.{schema}` header key). Existing metadata is rejected unless `overwrite: true` is supplied. With it, a root entry of that name is replaced where it stands and any entry of that name inside a folder is removed, so the archive ends with exactly one.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `metadata: ComicMetadata` - Metadata to serialize.
- `schema: 'ComicInfo' | 'MetronInfo'` - Metadata file to create or replace.
- `options.overwrite?: boolean` - Replace an existing matching file. Defaults to `false`.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const withMetadata = await cah.addMetadataToArchive(
  comicBuffer,
  {
    title: 'The Example',
    series: 'Examples',
    number: '1',
  },
  'ComicInfo',
  { overwrite: true },
);
```

### `addMetadataSetToArchive(input, metadata, options?)`

Does what [`addMetadataToArchive`](#addmetadatatoarchiveinput-metadata-schema-options) does for several schemas in one rewrite of the archive. Adding `ComicInfo` and `MetronInfo` one at a time rewrites the archive twice; this writes both at once.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `metadata: Partial<Record<MetadataSchema, ComicMetadata>>` - The metadata to write, by schema. A schema left out is not touched.
- `options.overwrite?: boolean` - Replace existing metadata of the given schemas. Defaults to `false`, which rejects when any of them is already present.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
await cah.addMetadataSetToArchive(
  '/books/example.cbz',
  { ComicInfo: comicInfo, MetronInfo: metronInfo },
  { overwrite: true, output: '/books/example.new.cbz' },
);
```

### `removeComicMetadata(input, schema, options?)`

Removes the embedded `schema` metadata (a `ComicInfo.xml`/`MetronInfo.xml` entry, or, for asar, the `comicMetadata.{schema}` header key). Throws `ArchiveFormatError` if that schema isn't present. Check `hasComicMetadata` first if you want a no-op instead.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `schema: 'ComicInfo' | 'MetronInfo'` - Metadata to remove.
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.

**Example**

```js
const withoutMetronInfo = await cah.removeComicMetadata(comicBuffer, 'MetronInfo');
```

## Image conversion and detection

### `convertImageBuffer(image, format, options?)`

Re-encodes an image `Buffer` as WebP, AVIF, JPEG, or PNG. Throws [`CorruptImageError`](#corruptimageerror) instead of writing a damaged page when a JPEG source is corrupt: when [`findImageStructureProblem`](#findimagestructureproblemimage) or [`findDecodedImageProblem`](#finddecodedimageproblemimage-decoder) reports a problem. The decoded check and the encode share one decode of the page.

**Options**

- `image: Buffer` - Input image bytes.
- `format: 'webp' | 'avif' | 'jpg' | 'png'` - Output format.
- `options.webp.quality?: number` - WebP quality. Defaults to `92`.
- `options.avif.quality?: number` - AVIF quality from `0` to `100`, where `100` is lossless. Defaults to `90`.
- `options.avif.alphaQuality?: number` - AVIF alpha channel quality from `0` to `100`. Defaults to `quality`.
- `options.avif.speed?: number` - AVIF encoder speed from `1` (slowest, smallest) to `10` (fastest). Defaults to `4`.
- `options.avif.chromaSubsampling?: '4:4:4' | '4:2:2' | '4:2:0' | '4:0:0'` - AVIF chroma subsampling. Defaults to `'4:4:4'`, which keeps colored line art sharp; `'4:2:0'` gives smaller files.
- `options.avif.threads?: number` - AVIF encoder threads per image, where `0` uses every core. Defaults to `0`. Pass `1` when converting several images at once with `concurrency`.
- `options.jpeg.quality?: number` - JPEG quality. Defaults to `90`.
- `options.png.quality?: number` - PNG palette quality from `0` to `100`; only effective when `palette` is `true`. Defaults to `100`.
- `options.png.compressionLevel?: number` - PNG compression level from `0` to `9`: `0` to `3` is fast, `4` to `6` is normal, and `7` to `9` is best. Default `8`.
- `options.png.palette?: boolean` - Enable lossy palette quantization.

**Example**

```js
const webp = await cah.convertImageBuffer(jpegBytes, 'webp', {
  webp: { quality: 90 },
});
```

### `convertArchiveImages(input, format, options?)`

Re-encodes image entries in an archive and updates their extensions. Non-image entries are copied unchanged.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `format: 'webp' | 'avif' | 'jpg' | 'png'` - Output image format.
- `options.webp`, `options.avif`, `options.jpeg`, `options.png` - Format-specific options listed under [`convertImageBuffer`](#convertimagebuffer).
- `options.tempDir?: string` - Temporary staging directory for ASAR, 7z, or RAR operations.
- `options.output?: string | Writable` - Output destination. Without it, returns a `Buffer`.
- `options.concurrency?: number | (() => number)` - How many images to convert at once, as for `convertArchive`'s `options.image.concurrency`. Defaults to `1`.

A page that can't be converted cleanly rejects the whole conversion with a [`CorruptImageError`](#corruptimageerror) whose `entryPath` names the page.

**Example**

```js
const webpArchive = await cah.convertArchiveImages(comicBuffer, 'webp', {
  webp: { quality: 92 },
  output: '/books/example-webp.cbz',
});
```

### `IMAGE_EXTENSIONS`

Readonly list of recognized image extensions: `jpg`, `jpeg`, `png`, `gif`, `webp`, `avif`, `bmp`, `tiff`, and `tif`.

**Options**

This constant has no options.

**Example**

```js
console.log(cah.IMAGE_EXTENSIONS.includes('webp')); // true
```

### `getExtension(entryPath)`

Returns the lower-case extension from an archive entry path, without the leading dot. Returns an empty string when there is no extension.

**Options**

- `entryPath: string` - Archive entry path.

**Example**

```js
console.log(cah.getExtension('pages/P00001.JPEG')); // 'jpeg'
```

### `isImagePath(entryPath)`

Returns whether an archive entry path has an extension in `IMAGE_EXTENSIONS`.

**Options**

- `entryPath: string` - Archive entry path.

**Example**

```js
if (cah.isImagePath('P00001.jpg')) console.log('page image');
```

### `readImageInfo(image)`

Reads an image's format and pixel dimensions from its header without decoding it, returning `{ width, height, type }`. Returns `null` when the buffer is not a readable image.

**Options**

- `image: Buffer` - Image bytes.

**Example**

```js
const info = await cah.readImageInfo(imageBytes); // { width: 1988, height: 3056, type: 'jpeg' }
```

### `findImageStructureProblem(image)`

Checks an image's structure without decoding any pixels, and returns a description of the first problem found, or `null` when there is none. Only JPEG is checked: a file that ends before its end-of-image marker (a truncated download or copy), a segment that runs past the end of the file, or a Huffman table the decoder would reject. Other formats return `null`. Stray bytes between segments and data after the end-of-image marker are tolerated, as decoders do. Takes a few milliseconds per page, so it is cheap enough to run over a whole archive; see [`findCorruptArchiveImages`](#findcorruptarchiveimagesinput-options). `findJpegStructureProblem(image)` is the same check under its JPEG-specific name.

**Options**

- `image: Buffer | Uint8Array` - Image bytes.

**Example**

```js
cah.findImageStructureProblem(truncatedJpeg); // 'truncated: the file ends before its end-of-image marker'
```

### `findDecodedImageProblem(image, decoder?)`

Fully decodes a JPEG and returns a description of the problem, or `null` when there is none. It finds damage that the structure check can't see, such as a bad Huffman code partway through the page. The JPEG decoder doesn't fail on image data it can't decode. It stops and fills the rest of the page with a band that tiles exactly: flat grey (`128`) when the file uses restart markers, or one repeated block otherwise. This function reports a JPEG that can't be decoded at all, a flat grey band of at least 16 rows at the bottom, or a repeated-block band of at least 32 rows. A flat band of any other color isn't reported, since it is as likely to be a page margin, and neither is a page that is flat grey from top to bottom. A page whose genuine artwork ends in a full-width flat `#808080` band, or in a pattern that repeats exactly every 16 pixels both across and down, is reported too. Other formats return `null` without being decoded. Costs a full decode, so it belongs where a page is being decoded anyway; `convertImageBuffer` runs it.

**Options**

- `image: Buffer | Uint8Array` - Image bytes.
- `decoder?: Transformer` - A `@napi-rs/image` `Transformer` made from `image`. It keeps the image it decodes here, so encoding with the same `Transformer` afterwards does not decode the page again.

**Example**

```js
await cah.findDecodedImageProblem(damagedJpeg);
// "the bottom 1599 of 2951 pixel rows are flat grey, the decoder's fill for missing or corrupt image data"
```

`isJpegBuffer(image)` reports whether a buffer starts with the JPEG start-of-image marker, regardless of any file extension.

### `readImageDimensions(image)`

Like `readImageInfo`, but returns only `{ width, height }`.

**Options**

- `image: Buffer` - Image bytes.

**Example**

```js
const { width, height } = await cah.readImageDimensions(imageBytes);
```

## Perceptual hashing

### `computeImagePHash(image)`

Computes a standard 64-bit DCT perceptual hash from an image `Buffer`. The result is a `bigint`.

**Options**

- `image: Buffer` - Input image bytes.

**Example**

```js
const hash = await cah.computeImagePHash(imageBytes);
const hex = cah.phashToHex(hash);
```

### `computeArchiveImagePHash(input, entryPath)`

Reads one archive entry and computes its image perceptual hash. Throws `MetadataNotFoundError` when the entry does not exist.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `entryPath: string` - Exact archive entry path.

**Example**

```js
const hash = await cah.computeArchiveImagePHash(comicBuffer, 'P00001.jpg');
```

### `phashToHex(hash)`

Formats a 64-bit perceptual hash as a zero-padded 16-character hexadecimal string.

**Options**

- `hash: bigint` - Perceptual hash returned by `computeImagePHash` or `computeArchiveImagePHash`.

**Example**

```js
console.log(cah.phashToHex(15n)); // '000000000000000f'
```

### `hammingDistance(a, b)`

Counts the differing bits between two perceptual hashes. Lower values indicate greater similarity.

**Options**

- `a: bigint` - First 64-bit hash.
- `b: bigint` - Second 64-bit hash.

**Example**

```js
const distance = cah.hammingDistance(hashA, hashB);
if (distance <= 5) console.log('Likely similar pages');
```

## SHA-256 hashing

### `sha256ArchiveEntry(input, entryPath)`

Returns the lower-case SHA-256 digest of one archive entry's uncompressed content. Throws `MetadataNotFoundError` when the entry does not exist.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.
- `entryPath: string` - Exact archive entry path.

**Example**

```js
const digest = await cah.sha256ArchiveEntry(comicBuffer, 'P00001.jpg');
```

### `sha256Archive(input)`

Returns the lower-case SHA-256 digest of the entire archive. For ASAR, only the content region is hashed, excluding the header and file index.

**Options**

- `input: ArchiveInput` - A filesystem path or archive `Buffer`.

**Example**

```js
const digest = await cah.sha256Archive('/books/example.cbz');
```

## Benchmarking

### `benchmarkArchive(filePath, options?)`

Extracts a comic archive into the report's `source/` subdirectory, validates it contains image files, then generates one archive per benchmarked writable container format (`zip`, `tar`, `asar`, `7z` by default, or a subset via `options.archiveTypes`) times benchmarked page image format (`webp`, `avif`, `png`, `jpg` by default, or a subset via `options.imageFormats`). 16 variants in total by default, each containing only the original's XML and image entries, always re-encoded from the untouched source pages (never from a previously-converted variant). Benchmarks each variant's average archive-creation time (packaging only; images are re-encoded once per format before timing starts) and average random single-entry read time, writes the generated archives, each format's converted pages (under `images/<format>/`), and a markdown report to a timestamped subdirectory, and returns the results.

Throws `ArchiveFormatError` (undetectable format) or `UnsupportedOperationError` (ACE) if `filePath` isn't extractable, `NoImagesFoundError` if the archive has no image files, `FilesystemAccessError` if `filePath` doesn't exist, and `RangeError` if `options.archiveTypes` or `options.imageFormats` is empty or names an unsupported value.

**Options**

- `filePath: string` - Filesystem path to the source archive.
- `options.tempDir?: string` - Staging directory for extraction and any asar/7z/rar operations. Defaults to a fresh directory under the OS temp dir.
- `options.reportsDir?: string` - Directory the dated report subdirectory is created under. Defaults to `./reports` (relative to `process.cwd()`).
- `options.creationIterations?: number` - Timed creation runs to average per variant. Defaults to `3`, minimum `1`.
- `options.seekSamples?: number` - Random single-entry reads to average per variant. Defaults to `10`, minimum `1`.
- `options.archiveTypes?: WritableArchiveType[]` - Archive container formats to benchmark. Defaults to all of `WRITABLE_ARCHIVE_TYPES` (`zip`, `tar`, `asar`, `7z`). Must be non-empty and only name supported types.
- `options.imageFormats?: ImageOutputFormat[]` - Image formats to benchmark. Defaults to all of `BENCHMARK_IMAGE_FORMATS` (`webp`, `avif`, `png`, `jpg`). Must be non-empty and only name supported formats.
- `options.image?: ImageConvertOptions` - Image encode options (`webp`, `avif`, `jpeg`, `png`) applied uniformly across every generated variant.

**Example**

```js
const result = await cah.benchmarkArchive('/books/example.cbz', {
  reportsDir: './reports',
  creationIterations: 5,
  seekSamples: 20,
});

console.log(result.reportPath); // ./reports/2026-09-12T19-47-00Z/report.md
for (const variant of result.variants) {
  console.log(variant.archiveType, variant.imageFormat, variant.fileSizeBytes, variant.avgSeekMs);
}
```

### `renderBenchmarkReportMarkdown(result)`

Renders a `BenchmarkArchiveResult` (as returned by `benchmarkArchive`) to the markdown report text, including the results table and the ranked summary sections. `benchmarkArchive` calls this internally to write `report.md`; exported for callers that want the markdown without re-running the benchmark (e.g. to regenerate a report from a saved result).

**Options**

- `result: BenchmarkArchiveResult`

**Example**

```js
const markdown = cah.renderBenchmarkReportMarkdown(result);
```

### `WRITABLE_ARCHIVE_TYPES`, `BENCHMARK_IMAGE_FORMATS`, `ARCHIVE_TYPE_EXTENSIONS`

Constants describing the combinations `benchmarkArchive` generates: the writable container formats (`'zip' | 'tar' | 'asar' | '7z'`), the benchmarked image formats (`'webp' | 'avif' | 'png' | 'jpg'`), and the conventional comic-archive extension for each container format (`{ zip: 'cbz', tar: 'cbt', asar: 'cbas', '7z': 'cb7' }`).

**Options**

These constants have no options.

**Example**

```js
console.log(cah.WRITABLE_ARCHIVE_TYPES); // ['zip', 'tar', 'asar', '7z']
```

## Types

The following types are exported for TypeScript consumers.

- `ArchiveType` - `'zip' | 'rar' | 'tar' | 'asar' | '7z' | 'ace' | 'unknown'`.
- `ArchiveInput` - `Buffer | string`.
- `MetadataSchema` - `'ComicInfo' | 'MetronInfo'`.
- `ImageOutputFormat` - `'webp' | 'avif' | 'jpg' | 'png'`.
- `ArchiveWriteOptions` - Shared `tempDir?` and `output?` options.
- `ConvertArchiveOptions` - Archive write options plus `image?: { format, options?, concurrency? }`, `metadata?`, `strip?`, `renameImages?`, and `onEntry?`.
- `ConvertedArchiveEntry` - `path`, `sourcePath?`, and `reencoded?: { size, sha256 }`; what `onEntry` receives.
- `AddMetadataOptions` - Archive write options plus `overwrite?: boolean`.
- `RenameOptions` - Archive write options plus `start?: number` and `pad?: number`.
- `StripOptions` - Archive write options plus `extraKeepExtensions?: string[]`.
- `FlattenOptions` - Archive write options plus `separator?: string`.
- `RemoveEntryOptions` - Archive write options (no additional fields).
- `ImageConvertOptions` - `webp?`, `avif?`, `jpeg?`, and `png?` format option groups.
- `WebpOptions` - `quality?`.
- `AvifOptions` - `quality?`, `alphaQuality?`, `speed?`, `chromaSubsampling?`, and `threads?`.
- `JpegOptions` - `quality?`.
- `PngOptions` - `quality?`, `compressionLevel?`, and `palette?`.
- `ComicMetadata` - Canonical metadata object; see the metadata section above.
- `ComicCredit` - `{ name: string; role: string; creatorId?: string; roleId?: string }`. The `*Id` fields are MetronInfo-only (`Creator`/`Role` `id` attributes).
- `ComicStoryArc` - `{ name: string; number?: number; id?: string }`. `id` is MetronInfo-only (`Arc` `id` attribute).
- `ComicPage` - Page index and optional page attributes such as `type`, `doublePage`, dimensions, `key`, and `bookmark`.
- `ComicDate` - Optional numeric `year`, `month`, and `day`.
- `ComicInfoCreditRole` - One of the roles in `COMIC_INFO_CREDIT_ROLES`.
- `MetronResource` - `{ name: string; id?: string }`. Used for MetronInfo list items (`genres`, `tags`, `characters`, `teams`, `locations`, `stories`, `reprints`) that carry an optional database `id`; a plain `string` is accepted anywhere this type is expected.
- `ComicAlternativeName` - `MetronResource & { lang?: string }`. Used for `seriesAlternativeNames`.
- `ComicUniverse` - `{ name: string; designation?: string; id?: string }`. Used for `universes`.
- `ComicPrice` - `{ amount: number; country: string }`. Used for `prices`.
- `ComicUrl` - `{ url: string; primary?: boolean }`. Used for `web` entries when a MetronInfo `primary` flag is needed; a plain `string` is accepted too.
- `ComicIdentifier` - `{ source: string; value: string; primary?: boolean }`. Used for `identifiers` (MetronInfo `IDS > ID`).
- `MetadataValidationResult` - `{ valid: boolean; issues: MetadataValidationIssue[] }`, returned by `validateMetadataXml`.
- `MetadataValidationIssue` - `{ message: string; line?: number }`.
- `ExtractArchiveOptions` - `{ tempDir?: string }`.
- `ArchiveImageInfo` - `{ name, path, width, height, type }`, returned by `readArchiveImageInfo`. `width`, `height`, and `type` are `null` for unreadable images.
- `CorruptArchiveImage` - `{ path: string; reason: string }`, returned by `findCorruptArchiveImages`.
- `ImageDimensions` - `{ width: number; height: number }`.
- `ImageInfo` - `ImageDimensions & { type: string }`, returned by `readImageInfo`.
- `WritableArchiveType` - `'zip' | 'tar' | 'asar' | '7z'`.
- `BenchmarkArchiveOptions` - `{ tempDir?, reportsDir?, creationIterations?, seekSamples?, archiveTypes?, imageFormats?, image? }`; see [`benchmarkArchive`](#benchmarkarchivefilepath-options).
- `BenchmarkVariantResult` - One generated variant's stats: `{ archiveType, imageFormat, fileName, filePath, fileSizeBytes, pageCount, avgImageSizeBytes, avgCreationMs, avgSeekMs }`. `avgImageSizeBytes` (average size of one converted page) depends only on `imageFormat`, not `archiveType`.
- `BenchmarkArchiveResult` - `{ sourcePath, generatedAt, reportDir, reportPath, sourceDir, imagesDir, archivesDir, variants: BenchmarkVariantResult[] }`, returned by `benchmarkArchive`. `sourceDir` holds every entry extracted from the source archive, and `imagesDir` holds one subdirectory per benchmarked image format (such as `images/webp/`) containing every entry after conversion to that format, for inspection alongside the generated `archivesDir` and `reportPath`.

**Example**

```ts
import type { ComicMetadata, ConvertArchiveOptions } from '@clearmist-labs/comic-archive-handler';

const metadata: ComicMetadata = { title: 'The Example', number: '1' };
const options: ConvertArchiveOptions = { output: './example.cbz' };
```

## Metadata helpers

### `COMIC_INFO_CREDIT_ROLES`

Readonly list of ComicInfo credit role names supported by the converter: `Writer`, `Penciller`, `Inker`, `Colorist`, `Letterer`, `CoverArtist`, `Editor`, and `Translator`.

**Options**

This constant has no options.

**Example**

```js
for (const role of cah.COMIC_INFO_CREDIT_ROLES) console.log(role);
```

### `splitCommaList(value?)` and `joinCommaList(values?)`

Small helpers for converting between comma-separated strings and string arrays. Empty input produces `undefined`.

**Options**

- `splitCommaList(value?: string)` - Comma-separated text; whitespace around items is trimmed.
- `joinCommaList(values?: string[])` - Values to join with a comma and a space.

**Example**

```js
const values = cah.splitCommaList('Writer, Penciller');
const text = cah.joinCommaList(values);
console.log(text); // 'Writer, Penciller'
```

### `resourceName(item)` and `resourceId(item)`

Helpers for reading a `string | MetronResource` list item (see [`MetronResource`](#types)) without a type check at every call site.

**Options**

- `resourceName(item: string | MetronResource)` - Returns the plain text value.
- `resourceId(item: string | MetronResource)` - Returns the MetronInfo `id` attribute, or `undefined` for a plain string.

**Example**

```js
const genre = { name: 'Action', id: 'genre-1' };
console.log(cah.resourceName(genre), cah.resourceId(genre)); // 'Action' 'genre-1'
console.log(cah.resourceName('Adventure'), cah.resourceId('Adventure')); // 'Adventure' undefined
```

### `joinResourceNames(values?)`

Like `joinCommaList`, but accepts `(string | MetronResource)[]` and joins the plain names, discarding any `id`. Used internally to write ComicInfo's comma-separated `Genre`/`Tags`/`Characters`/`Teams`/`Locations` fields from list values that may carry MetronInfo `id` attributes.

**Options**

- `values?: (string | MetronResource)[]`

**Example**

```js
console.log(cah.joinResourceNames([{ name: 'Action', id: 'genre-1' }, 'Adventure'])); // 'Action, Adventure'
```

### Schema reference enums

Readonly value lists for the enumerated (`xs:enumeration`) types in each XSD. These are reference data, not enforced constraints. Fields such as `ageRating` remain plain `string` so unrecognized or future values still round-trip.

- `COMIC_INFO_YES_NO_VALUES` - `'Unknown' | 'No' | 'Yes'` (ComicInfo `BlackAndWhite`).
- `COMIC_INFO_MANGA_VALUES` - `'Unknown' | 'No' | 'Yes' | 'YesAndRightToLeft'` (ComicInfo `Manga`).
- `COMIC_INFO_AGE_RATING_VALUES` - ComicInfo `AgeRating` values, e.g. `'Everyone'`, `'Teen'`, `'Mature 17+'`.
- `COMIC_INFO_PAGE_TYPE_VALUES` - ComicInfo `Pages > Page` `Type` attribute values, e.g. `'FrontCover'`, `'Story'`, `'BackCover'`.
- `METRON_FORMAT_VALUES` - MetronInfo `Series > Format` values, e.g. `'Single Issue'`, `'Trade Paperback'`.
- `METRON_INFORMATION_SOURCE_VALUES` - MetronInfo `IDS > ID` `source` attribute values, e.g. `'Comic Vine'`, `'Metron'`.
- `METRON_ROLE_VALUES` - MetronInfo `Credits > Credit > Roles > Role` values (a larger set than `COMIC_INFO_CREDIT_ROLES`).
- `METRON_AGE_RATING_VALUES` - MetronInfo `AgeRating` values; a different set from ComicInfo's.

**Example**

```js
if (!cah.METRON_ROLE_VALUES.includes(role)) console.warn(`Non-standard MetronInfo role: ${role}`);
```

## Errors

All custom errors extend `Error` and can be matched with `instanceof`.

### `UnsupportedOperationError`

The requested operation is not supported, such as writing a RAR archive, or reading, writing, or converting an ACE archive at all.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.convertArchive(input, 'rar');
} catch (error) {
  if (error instanceof cah.UnsupportedOperationError) console.log('RAR writing is unavailable');
}

try {
  await cah.convertArchive(cbaInput, 'zip');
} catch (error) {
  if (error instanceof cah.UnsupportedOperationError) console.log('ACE is unsupported entirely');
}
```

### `ArchiveFormatError`

The archive is invalid, undetectable, or conflicts with an operation such as adding duplicate metadata without overwrite enabled.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.addMetadataToArchive(input, metadata, 'ComicInfo');
} catch (error) {
  if (error instanceof cah.ArchiveFormatError) console.log(error.message);
}
```

### `MetadataNotFoundError`

The requested metadata or archive entry was not found.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.sha256ArchiveEntry(input, 'missing.jpg');
} catch (error) {
  if (error instanceof cah.MetadataNotFoundError) console.log('Entry missing');
}
```

### `FilesystemAccessError`

A required temporary or output filesystem operation could not be completed.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.convertArchive(input, 'asar', { tempDir: '/unwritable/path' });
} catch (error) {
  if (error instanceof cah.FilesystemAccessError) console.log(error.message);
}
```

### `SevenZipUnavailableError`

The bundled 7-Zip executable could not be found or started for a 7z operation.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.convertArchive(input, '7z');
} catch (error) {
  if (error instanceof cah.SevenZipUnavailableError) console.log('7z is unavailable');
}
```

### `NoImagesFoundError`

`benchmarkArchive` found no image entries in the source archive.

**Options**

- `message: string` - Error message.

**Example**

```js
try {
  await cah.benchmarkArchive('/books/metadata-only.cbz');
} catch (error) {
  if (error instanceof cah.NoImagesFoundError) console.log('No pages to benchmark');
}
```

### `CorruptImageError`

An image can't be converted cleanly because its data is corrupt; see [`convertImageBuffer`](#convertimagebuffer). Thrown by `convertImageBuffer`, `convertArchiveImages`, and `convertArchive` with `options.image`.

**Options**

- `reason: string` - Why the image can't be trusted to convert cleanly.
- `entryPath?: string` - The image's path inside its archive, when it came from one. The error's `message` is prefixed with it.

**Example**

```js
try {
  await cah.convertArchiveImages('/books/example.cbz', 'webp', { output: '/books/example-webp.cbz' });
} catch (error) {
  if (error instanceof cah.CorruptImageError) console.log(`${error.entryPath} is corrupt: ${error.reason}`);
}
```
