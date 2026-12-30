// privacy: sample-data (every value in this file is invented)
// Rules about files, and the command line on its own.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { MAX_BYTES, MAX_SCAN_BYTES, hasImageMetadata, scanFile, scanName } from '../rules.mjs';
import { parseTerms } from '../terms.mjs';
import { SHORT, TERMS, assertPassed, jpeg, mail, png, readConfig, scanCli, segment } from './helpers.mjs';

const terms = parseTerms(TERMS);
const { binaryTypes } = readConfig();
const rules = (path, content = 'harmless\n', extra = {}) =>
  scanFile({ path, content: Buffer.from(content), ...extra }, { terms, binaryTypes }).findings.map(
    (f) => `${f.line ?? '-'} ${f.rule}`,
  );
const j = (...parts) => parts.join('');

describe('file-type by name', () => {
  const PAIRS = [
    ['.env', 'env.md'],
    ['deploy/.env.local', 'deploy/dotenv.mjs'],
    ['prod.env', 'prod.environment'],
    ['.envrc', 'envrc.md'],
    ['shop/receipt-1.txt', 'src/ui/receipts/messages.ts'],
    ['Kassenbon.json', 'kassenbon.ts'],
    ['receipts/a.md', 'src/receipts/a.md'],
    ['exports/a.md', 'src/exports/a.md'],
    [j('cave-', 'shopping-household.json'), 'cave_shopping.json'],
    ['data/export.json', 'data/export.ts'],
    ['my-export-2.csv', 'exporter.csv'],
    ...'pdf zip tar gz 7z rar docx xlsx odt db sqlite gif webp heic tiff bmp ico vcf ics gpx key p12'
      .split(' ')
      .map((ext) => [`file.${ext}`, `file.${ext}.md`]),
  ];
  for (const [bad, good] of PAIRS) {
    test(bad, () => {
      assert.deepEqual(rules(bad), ['- file-type']);
      assert.deepEqual(rules(good), []);
    });
  }
});

describe('file-type by content', () => {
  test('archives, documents and databases under another name', () => {
    for (const magic of ['%PDF-1.7', 'PK\x03\x04', 'SQLite format 3\x00', 'GIF89a']) {
      assert.ok(rules('notes.txt', `${magic} rest`).includes('- file-type'), JSON.stringify(magic));
    }
    assert.deepEqual(rules('notes.txt', 'Read the %PDF- header'), []);
  });

  test('unknown binary files', () => {
    assert.deepEqual(rules('blob.bin', Buffer.from([1, 0, 2])), ['- file-type']);
    assert.deepEqual(rules('blob.bin', Buffer.from([1, 2, 10])), []);
    // Latin-1 and UTF-16 are not UTF-8, so their words could not be found.
    assert.deepEqual(rules('a.txt', Buffer.from('M\xfcller', 'latin1')), ['- file-type']);
    assert.deepEqual(rules('a.txt', Buffer.from('\uFEFFhello', 'utf16le')), ['- file-type']);
  });

  test('a Git LFS pointer, whose content never passes the hooks', () => {
    const pointer = (host) => `version https://${host}/spec/v1\noid sha256:${'a'.repeat(64)}\nsize 12\n`;
    for (const host of ['git-lfs.github.com', 'hawser.github.com']) {
      assert.deepEqual(rules('data.dat', pointer(host)), ['- file-type']);
    }
    assert.deepEqual(rules('data.dat', `about\n${pointer('git-lfs.github.com')}`), []);
    assert.deepEqual(rules('data.dat', pointer('git-lfs.example.com')), []);
  });

  test('files over 2 MB, whose text is still checked', () => {
    assert.deepEqual(rules('big.txt', 'a'.repeat(MAX_BYTES + 1)), ['- file-type']);
    assert.deepEqual(rules('big.txt', 'a '.repeat(MAX_BYTES / 2)), []);
    assert.deepEqual(rules('big.txt', `${'a '.repeat(MAX_BYTES / 2)}\n${SHORT}`), ['- file-type', '2 private-word']);
    assert.deepEqual(rules('big.txt', undefined, { size: MAX_SCAN_BYTES + 1, content: undefined }), [
      '- file-type',
      '- unreadable',
    ]);
  });

  test('an export of the app, whatever its name', () => {
    const kind = (value) => `{\n  "kind": "${value}/own",\n  "rows": []\n}\n`;
    assert.deepEqual(rules('data.json', kind('cave_shopping')), ['- file-type']);
    assert.deepEqual(rules('backup', kind('cave_shopping')), ['- file-type']);
    assert.deepEqual(rules('data.json', kind('other_app')), []);
    // A document that describes the format is not an export.
    assert.deepEqual(rules('docs/format.md', `It holds \`"kind": "${'cave_shopping'}/own"\`.\n`), []);
  });

  test('pictures: the extension must fit', () => {
    assert.deepEqual(rules('a.png', png()), []);
    assert.deepEqual(rules('a.jpg', jpeg()), []);
    assert.deepEqual(rules('a.jpeg', jpeg()), []);
    assert.deepEqual(rules('a.txt', png()), ['- file-type']);
    assert.deepEqual(rules('a.png', jpeg()), ['- file-type']);
    assert.deepEqual(rules('a.png', 'text'), ['- file-type']);
    assert.deepEqual(rules('a.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>'), []);
  });

  test('a further type from config.json is allowed, but its text is still checked for secrets', () => {
    const types = [...binaryTypes, 'woff2'];
    const font = (content) => scanFile({ path: 'f.woff2', content: Buffer.from(content, 'latin1') }, { terms, binaryTypes: types }).findings.map((f) => f.rule);
    assert.deepEqual(font('wOF2\x00\x01'), []);
    assert.deepEqual(font(j('wOF2\x00-----BEGIN ', 'PRIVATE KEY-----')), ['secret']);
    assert.deepEqual(rules('f.woff2', Buffer.from([0, 1])), ['- file-type']);
  });
});

describe('image-metadata', () => {
  const bad = {
    'JPEG with EXIF': ['a.jpg', jpeg(segment(0xe1, 'Exif\x00\x00MM'))],
    'JPEG with XMP': ['a.jpg', jpeg(segment(0xe1, 'http://ns.adobe.com/xap/1.0/\x00<x/>'))],
    'JPEG with IPTC': ['a.jpg', jpeg(segment(0xed, 'Photoshop 3.0\x008BIM'))],
    'JPEG with a comment': ['a.jpg', jpeg(segment(0xfe, 'taken at home'))],
    'JPEG with data after the end': ['a.jpg', Buffer.concat([jpeg(), Buffer.from('more')])],
    'JPEG cut off': ['a.jpg', jpeg().subarray(0, 12)],
    'PNG with EXIF': ['a.png', png(['eXIf', 'MM'])],
    'PNG with a text comment': ['a.png', png(['tEXt', 'Comment\x00hi'])],
    'PNG with XMP': ['a.png', png(['iTXt', 'XML:com.adobe.xmp\x00<x/>'])],
    'PNG with compressed text': ['a.png', png(['zTXt', 'a\x00\x00'])],
    'PNG with a private block': ['a.png', png(['prVt', 'x'])],
    'PNG with data after the end': ['a.png', Buffer.concat([png(), Buffer.from('more')])],
    'PNG cut off': ['a.png', png().subarray(0, 30)],
  };
  for (const [name, [file, content]] of Object.entries(bad)) {
    test(name, () => {
      assert.deepEqual(rules(file, content), ['- image-metadata']);
      assert.deepEqual(rules(file, file.endsWith('png') ? png() : jpeg()), []);
    });
  }

  test('clean images with a colour profile', () => {
    assert.equal(hasImageMetadata(jpeg(segment(0xe2, 'ICC_PROFILE\x00\x01\x01'), segment(0xee, 'Adobe\x00'))), false);
    assert.equal(hasImageMetadata(png(['pHYs', 'x'.repeat(9)], ['sRGB', '\x00'])), false);
  });

  test('a picture embedded in text', () => {
    const svg = (image) => `<svg>\n<image href="data:image/jpeg;base64,${image.toString('base64')}"/>\n</svg>\n`;
    assert.deepEqual(rules('a.svg', svg(jpeg(segment(0xe1, 'Exif\x00\x00')))), ['2 image-metadata']);
    assert.deepEqual(rules('a.svg', svg(jpeg())), []);
  });
});

describe('names, links and lock files', () => {
  test('a path is checked like text', () => {
    assert.deepEqual(rules(`notes/${SHORT}-list.md`), ['- private-word']);
    assert.deepEqual(rules('notes/convex-list.md'), []);
    assert.deepEqual(rules(`a/${mail()}.md`), ['- email']);
    assert.deepEqual(scanName(j('fix/0151-', '23456789')), ['phone']);
  });

  test('a symlink target is checked, not followed', () => {
    const link = (target) => rules('link', target, { mode: '120000' });
    assert.deepEqual(link(j('/ho', 'me/kunigunde/x')), ['1 home-path']);
    assert.deepEqual(link('../README.md'), []);
  });

  test('integrity values in a lock file are skipped, and nothing else', () => {
    const lock = (integrity, name = 'left-pad') => JSON.stringify({ packages: { [name]: { integrity } } }, null, 2);
    const hash = `sha512-ab+${SHORT}/cdEFgh==`;
    assert.deepEqual(rules('package-lock.json', lock(hash)), []);
    assert.deepEqual(rules('other.json', lock(hash)), ['4 private-word']);
    assert.deepEqual(rules('package-lock.json', lock(`about ${SHORT}`)), ['4 private-word']);
    assert.deepEqual(rules('package-lock.json', lock(hash, SHORT)), ['3 private-word']);
  });

  test('the sample key of a JSON file', () => {
    const file = (privacy) => JSON.stringify({ privacy, a: 1, b: 2, c: 3, d: 4, e: 5, weightKg: 82 }, null, 2);
    assert.deepEqual(rules('s.json', file('sample-data')), []);
    assert.deepEqual(rules('s.json', file('real')), ['8 body-data']);
  });

  test('the sample marker counts in the first five lines only', () => {
    const body = j('I weigh ', '82 kg');
    const marker = '// privacy: sample-data';
    assert.deepEqual(rules('a.ts', `\n\n\n\n${marker}\n${body}\n`), []);
    assert.deepEqual(rules('a.ts', `\n\n\n\n\n${marker}\n${body}\n`), ['7 body-data']);
    assert.deepEqual(rules('a.ts', `${marker}\n${SHORT}\n`), ['2 private-word']);
  });
});

describe('command line', () => {
  test('an unknown command, a missing file and no arguments block', () => {
    for (const args of [[], ['nonsense'], ['text'], ['text', '/nonexistent'], ['history'], ['message']]) {
      const result = scanCli(args);
      assert.equal(result.code, 2, args.join(' '));
      assert.match(result.stderr, /blocked/);
    }
  });

  test('an error does not repeat what it was about', () => {
    const result = scanCli(['text', `/nonexistent/${SHORT}`]);
    assert.ok(!result.stderr.includes(SHORT));
    assert.equal(result.code, 2);
  });

  test('a clean text passes', () => assertPassed(scanCli(['text', '-'], { input: 'A normal line.\n' })));
});
