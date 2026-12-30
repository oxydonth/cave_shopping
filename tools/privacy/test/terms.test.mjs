// privacy: sample-data (every value in this file is invented)
// The private word list, with invented words only.
import assert from 'node:assert/strict';
import { mkdirSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { describe, test } from 'node:test';
import { loadTerms, matchTerms, parseTerms, termsPath } from '../terms.mjs';
import { PLACE, TARGET, TERMS, assertBlocked, assertPassed, scanCli, tempDir, write } from './helpers.mjs';

const terms = parseTerms(TERMS);
const rules = (text) => matchTerms(terms, text).map((f) => `${f.line} ${f.rule}`);
const word = ['2 private-word'];
const on2 = (text) => `first\n${text}\n`;

/** Each blocked text has a twin that differs in the planted value only. */
function pair(name, rule, template, bad, good) {
  test(name, () => {
    const planted = on2(template(bad));
    const twin = on2(template(good));
    assert.deepEqual(rules(planted), [`2 ${rule}`]);
    assert.deepEqual(rules(twin), []);
    assertBlocked(scanCli(['text', '-'], { input: planted }), [`text:2 ${rule}`], bad);
    assertPassed(scanCli(['text', '-'], { input: twin }));
  });
}

describe('words and places', () => {
  pair('a word', 'private-word', (v) => `hello ${v}!`, 'Quorvax', 'Quorvan');
  pair('a place', 'private-place', (v) => `near ${v}`, PLACE, 'Zellmo');
  pair('upper case', 'private-word', (v) => v, 'QUORVAX', 'QUORVAN');

  test('umlaut spellings', () => {
    for (const v of ['Möhrquist', 'MÖHRQUIST', 'Moehrquist', 'Mohrquist', 'Möhrquist'.normalize('NFD')]) {
      assert.deepEqual(rules(on2(v)), word, v);
    }
    assert.deepEqual(rules(on2('Muhrquist Meerquist')), []);
    // An entry written with "oe" also finds the umlaut.
    assert.deepEqual(matchTerms(parseTerms('word: Koerfel'), 'Körfel'), [{ rule: 'private-word', line: 1 }]);
    // A plain entry finds the accented form.
    assert.deepEqual(matchTerms(parseTerms('word: Korfel'), 'Körfél'), [{ rule: 'private-word', line: 1 }]);
  });

  test('sharp s and full width forms', () => {
    for (const v of ['Straßfeldt', 'Strassfeldt', 'STRASSFELDT', 'STRAẞFELDT', 'Ｑｕｏｒｖａｘ']) {
      assert.deepEqual(rules(on2(v)), word, v);
    }
  });

  test('Persian and Arabic letter forms', () => {
    const arabic = 'كياريس'; // Arabic kaf and yeh
    const marked = 'کِیارِیس'; // with vowel marks
    const stretched = 'کیـــاریس';
    for (const v of [arabic, marked, stretched, 'کیاریس']) assert.deepEqual(rules(on2(`سلام ${v} جان`)), word, v);
    assert.deepEqual(rules(on2('سلام کیاری جان')), []);
  });

  test('invisible characters neither hide nor glue a word', () => {
    assert.deepEqual(rules(on2('Quor\u200Bvax')), word);
    assert.deepEqual(rules(on2('Quor\u00ADvax')), word);
    assert.deepEqual(rules(on2('the\u200CVex')), word);
    assert.deepEqual(rules(on2('the\u200CVet')), []);
  });

  test('escaped spellings in data files, pages and addresses', () => {
    for (const v of ['M\\u00f6hrquist', 'M&ouml;hrquist', 'M&#246;hrquist', 'M&#xF6;hrquist', 'M%C3%B6hrquist', 'Tamsin%20Orrel']) {
      assert.deepEqual(rules(on2(v)), word, v);
    }
    assert.deepEqual(rules(on2('\\u06a9\\u06cc\\u0627\\u0631\\u06cc\\u0633')), word);
    assert.deepEqual(rules(on2('100%FF &#99999999; \\u000a fine')), []);
  });

  test('separators are interchangeable or absent', () => {
    for (const v of ['Tamsin Orrel', 'tamsin_orrel', 'Tamsin-Orrel', 'tamsin.orrel', 'TamsinOrrel', 'tamsinorrel', 'Tamsin  Orrel', 'Tamsin–Orrel']) {
      assert.deepEqual(rules(on2(v)), word, v);
    }
    assert.deepEqual(rules('first\nTamsin\nOrrel'), word);
    assert.deepEqual(rules(on2('Tamsin and Orrel')), []);
  });

  test('a street ending is written in three ways', () => {
    for (const entry of ['Blorvigstraße', 'Blorvigstr.', 'Blorvigstrasse']) {
      const list = parseTerms(`place: ${entry}`);
      for (const v of ['Blorvigstraße', 'Blorvigstrasse', 'Blorvigstr.', 'BlorvigStr', 'Blorvig Straße', 'Blorvig-Str. 7']) {
        assert.deepEqual(matchTerms(list, on2(v)), [{ rule: 'private-place', line: 2 }], `${entry} in ${v}`);
      }
      for (const v of ['Blorvigstrom', 'Blorvig', 'Blorvigweg']) assert.deepEqual(matchTerms(list, on2(v)), [], v);
    }
    const apart = parseTerms('place: Lange Blorv Straße');
    assert.equal(matchTerms(apart, 'Lange Blorv Str. 3').length, 1);
    assert.equal(matchTerms(apart, 'Lange Blorv Stall').length, 0);
    // Only a place has a street ending.
    assert.equal(matchTerms(parseTerms('word: Blorvigstraße'), 'Blorvigstr.').length, 0);
  });

  test('a name of several words across a line break with comment or list marks', () => {
    for (const mark of ['// ', ' * ', '# ', '- ', '> ', '-- ', '<!-- ', '| ', '1. ', '2) ', ';; ', '/// ']) {
      assert.deepEqual(rules(`first\nby Tamsin\n${mark}Orrel`), word, mark);
      assert.deepEqual(rules(`first\nby Tamsin\n${mark}and Orrel`), [], mark);
    }
    for (const v of ['Tamsin # Orrel', 'Tamsin / Orrel', 'Tamsin | Orrel']) assert.deepEqual(rules(on2(v)), [], v);
    const started = Date.now();
    assert.deepEqual(rules(`Tamsin${'\n- '.repeat(100_000)}x`), []);
    assert.ok(Date.now() - started < 10_000);
  });

  test('camel case, digits and underscores split tokens', () => {
    for (const v of ['myVexValue', 'getVEXName', 'vex2', 'vex_name', 'a.vex.b', "Vex's", '#Vex']) {
      assert.deepEqual(rules(on2(v)), word, v);
    }
  });

  test('a short name inside an unrelated word passes', () => {
    for (const v of ['convex', 'vexed', 'Vexillum', 'CONVEX', 'convexHull']) assert.deepEqual(rules(on2(v)), [], v);
  });

  pair('a long name inside a longer word', 'private-word', (v) => `the ${v}an way`, 'quorvax', 'quorvan');

  test('except phrases', () => {
    assert.deepEqual(rules(on2('the Quorvax Institute opened')), []);
    assert.deepEqual(rules(on2('the quorvax-institute opened')), []);
    assert.deepEqual(rules(on2('Quorvax of the Institute')), word);
    assert.deepEqual(rules(on2('Quorvax Institute, said Quorvax')), word);
    // An exception no longer than the word excuses nothing.
    assert.deepEqual(matchTerms(parseTerms('word: Quorvax\nexcept: Quorvax'), 'Quorvax').length, 1);
  });
});

describe('targets', () => {
  // Assembled at run time: these files must not hold a number someone may list.
  const a = String(23 * 100 + 45);
  const b = String(18 * 100 + 76);
  const two = parseTerms(`target: ${a}\ntarget: ${b}`);
  const lines = (text) => matchTerms(two, text).map((f) => f.line);
  const t = String(TARGET);
  const spaced = `${t[0]} ${t.slice(1)}`;
  const persian = t.replace(/[0-9]/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
  const arabic = t.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));

  pair('next to a calorie word', 'private-target', (v) => `${v} kcal`, t, '1243');
  pair('with no word near it', 'private-target', (v) => `room ${v}`, t, '12345');
  pair('German', 'private-target', (v) => `Ziel: ${v}`, t, '1243');
  pair('Persian', 'private-target', (v) => `هدف من ${v} است`, persian, '۱۲۴۳');

  /** Layouts in which a number is far from any word, each with the lines to find. */
  const LAYOUTS = {
    'a table under a header': [(x, y) => `| Person | Daily target (kcal) |\n|---|---|\n| A | ${x} |\n| B | ${y} |`, [3, 4]],
    'a list under a heading': [(x, y) => `## Calorie targets\n\n- A: ${x}\n- B: ${y}`, [3, 4]],
    CSV: [(x, y) => `name,kcal target,protein_g\nPerson A,${x},120\nPerson B,120,${y}`, [2, 3]],
    'nested JSON': [(x, y) => `{\n  "target": {\n    "protein_g": 120,\n    "energy": ${x}\n  },\n  "other": [${y},${y}]\n}`, [4, 6]],
    'an SQL insert': [(x, y) => `insert into persons (id, name, protein_g, fat_g, carb_g, energy) values\n  (1, 'A', 120, 70, 250, ${x}),\n  (2, 'B', 90, 60, 200, ${y});`, [2, 3]],
    'a test expectation': [(x, y) => `expect(day.total).toBe(${x})\nexpect(day.total).toBe(${y});`, [1, 2]],
    'a sentence': [(x, y) => `Person A may eat ${x} per day\nand B ${y}.`, [1, 2]],
    YAML: [(x, y) => `targets:\n  a: ${x}\n  b: ${y}`, [2, 3]],
    TypeScript: [(x, y) => `const people = [\n  { id: "a", kcalTarget: ${x} },\n  { id: "b", kcalTarget: ${y} },\n];`, [2, 3]],
    'a range': [(x, y) => `between ${x}-${y}`, [1]],
  };

  for (const [name, [layout, expected]] of Object.entries(LAYOUTS)) {
    test(`every person is found in ${name}`, () => {
      assert.deepEqual(lines(layout(a, b)), expected);
      assert.deepEqual(lines(layout(String(Number(a) + 1), String(Number(b) + 1))), []);
    });
  }

  test('a layout is reported by the command line, without the number', () => {
    const planted = `${LAYOUTS.CSV[0](t, t)}\n`;
    assertBlocked(scanCli(['text', '-'], { input: planted }), ['text:2 private-target', 'text:3 private-target'], t);
    assertPassed(scanCli(['text', '-'], { input: planted.replaceAll(t, '1243') }));
  });

  test('every way of writing the number', () => {
    for (const v of [t, `${t[0]}.${t.slice(1)}`, `${t[0]},${t.slice(1)}`, spaced, `${t[0]}\u00A0${t.slice(1)}`, `${t[0]}\u202F${t.slice(1)}`, `${t[0]}_${t.slice(1)}`, persian, arabic, `${t}.0`]) {
      assert.deepEqual(rules(on2(`value ${v} here`)), ['2 private-target'], v);
    }
  });

  // [what passes, the nearest thing that is caught]
  const year = String(41 * 50 + 1);
  const SOMETHING_ELSE = {
    'another unit': [...['g', ' g', ' ml', ' ms', 'ms', ' s', ' KB', ' €', '%', ' px', ' rows', ' گرم'].map((u) => [`${t}${u}`, `${t} x`]), [`€ ${t}`, `for ${t}`], [`$${t}`, `#${t}`], [`${t},50 €`, `${t},50`]],
    kilojoules: [[`${t} kJ`, `${t} kcal`], [`energy (kJ): ${t}`, `energy: ${t}`], [`"goalKj": ${t}`, `"goal": ${t}`]],
    'a longer number': [[`${t}5`, t], [`9${t}`, t], [`${t}.5`, `${t}.`], [`${t}_000`, `${t}_`], [`${t[0]},${t.slice(1)},000`, `${t},000`], [`1.${t}`, `1,${t}`]],
    'a date': [`${year}-03-01`, `01.03.${year}`, `3/1/${year}`, `03/${year}`, `1 March ${year}`, `March 1, ${year}`, `30. März ${year}`, `© ${year}`, `year: ${year}`].map((v) => [v, `in all ${year}`]),
    'a version or an address': [[`v${t}`, `x ${t}`], [`pkg@${t}`, `pkg ${t}`], [`${t}.0.1`, `${t}.0`], [`localhost:${t}`, `total:${t}`], [`PORT=${t}`, `SORT=${t}`], ['http://www.w3.org/' + `${t}/svg`, `see ${t}/svg`]],
    'a size or a time by its name': [[`timeoutMs: ${t}`, `energy: ${t}`], [`width="${t}"`, `kcal="${t}"`], [`DELAY_MS = ${t}`, `LIMIT = ${t}`], [`${t}x1080`, `${t} x 2`]],
    'part of an identifier': [[`3f9${t}ab1`, `the ${t}ab`], [`5f0c1a2b-${t}-4000-8000-0000000000ab`, `id-${t}-x`], [`#a1${t}`, `#${t}`]],
  };

  // [what is caught, the nearest thing that passes], with "#" for the number
  const NOT_EXCUSED = {
    'a row of values that looks like a decimal': [['A,#,90 g,60 g', 'A #,90 g'], ['#,90 g,60 g', '#,90 g'], ['x, #,5 g', 'x; #,5 g']],
    'the kilocalories beside kilojoules': [['Energy 9811 kJ (#)', 'Energy, kJ (#)']],
    'a number with its unit of energy': [['14 x # kcal', '14 x # jars'], ['May # kcal', 'May # jars'], ['v# kcal', 'v# jars'], ['#kcal', '#kg'], ['kcal # min', 'wait # min']],
    'a word and a colon that are no host': [['targets.anna:#', 'example.com:#'], ['row [0]:#', '[::1]:#'], ['v1.people:#', 'http://people:#']],
    'a letter that names the next field': [['A=# B=x', '# B of it'], ['M: # S: x', 'after # s of it'], ['A=# G=x', '# g of it'], ['M: # G: 90', '0 and # g: "x"'], ['# m', '# mm']],
  };

  for (const [name, pairs] of Object.entries(NOT_EXCUSED)) {
    test(`caught: ${name}`, () => {
      // A year, so that the date excuse would apply to it.
      const listed = parseTerms(`target: ${year}`);
      for (const [bad, good] of pairs) {
        assert.deepEqual(matchTerms(listed, on2(bad.replaceAll('#', year))).map((f) => f.line), [2], bad);
        assert.deepEqual(matchTerms(listed, on2(good.replaceAll('#', year))), [], good);
      }
    });
  }

  for (const [name, pairs] of Object.entries(SOMETHING_ELSE)) {
    test(`${name} passes`, () => {
      const listed = parseTerms(`target: ${name === 'a date' ? year : t}`);
      for (const [good, bad] of pairs) {
        assert.deepEqual(matchTerms(listed, on2(good)), [], good);
        assert.deepEqual(matchTerms(listed, on2(bad)).map((f) => f.line), [2], bad);
      }
    });
  }

  test('a false alarm is excused in the private list, never in the repository', () => {
    const list = write(tempDir(), 'terms.txt', `target: ${t}\nexcept: batch of ${t}\n`);
    const env = { CAVE_PRIVACY_TERMS_FILE: list };
    assertPassed(scanCli(['text', '-'], { input: `a batch of ${t} jars\n`, env }));
    assertBlocked(scanCli(['text', '-'], { input: `a set of ${t} jars\n`, env }), ['text:1 private-target'], t);
    const marked = `${t} <!-- privacy-allow: private-target -->\n`;
    assertBlocked(scanCli(['text', '-'], { input: marked, env }), ['text:1 private-target'], t);
    assert.deepEqual(matchTerms(parseTerms(`target: ${t}\nexcept: ${t}`), t).length, 1);
  });
});

describe('the list itself', () => {
  test('where it is', () => {
    const home = tempDir();
    assert.equal(termsPath({ HOME: home }), path.join(home, '.config/cave_shopping/private-terms.txt'));
    assert.equal(termsPath({ HOME: home, XDG_CONFIG_HOME: '/x' }), '/x/cave_shopping/private-terms.txt');
    assert.equal(termsPath({ HOME: home, XDG_CONFIG_HOME: 'relative' }), path.join(home, '.config/cave_shopping/private-terms.txt'));
    assert.equal(termsPath({ HOME: home, CAVE_PRIVACY_TERMS_FILE: '/y/z' }), '/y/z');
  });

  test('comments are ignored and every kind is read', () => {
    const list = parseTerms('\uFEFF# c\r\nword: Quorvax # why\r\n\r\nplace:Zellmoor\r\ntarget: 1.234\r\nexcept: Quorvax House\r\n');
    assert.equal(list.words.length, 2);
    assert.deepEqual(list.targets, [TARGET]);
    assert.equal(list.excepts.length, 1);
  });

  test('broken lists are refused, naming only the line number', () => {
    const cases = [
      ['', /no entries/],
      ['# nothing here\n\n', /no entries/],
      ['except: Quorvax House\n', /no entries/],
      ['word: Quorvax\nnmae: Secretname\n', /line 2: unknown entry/],
      ['word: Quorvax\nSecretname\n', /line 2: unknown entry/],
      ['word:\n', /line 1: empty entry/],
      ['word: --\n', /line 1: empty entry/],
      ['target: soon Secretname\n', /line 1: target is not a number/],
    ];
    for (const [text, expected] of cases) {
      assert.throws(() => parseTerms(text), (error) => expected.test(error.message) && !error.message.includes('Secretname'), text);
    }
  });

  test('a missing list, a list inside the repository and a link into it block', () => {
    const repo = tempDir();
    mkdirSync(path.join(repo, 'sub'));
    write(repo, 'sub/terms.txt', TERMS);
    const load = (file) => loadTerms({ env: { CAVE_PRIVACY_TERMS_FILE: file }, forbidden: [repo] });
    assert.throws(() => load(path.join(repo, 'sub/terms.txt')), /inside the repository/);
    const link = path.join(tempDir(), 'link.txt');
    symlinkSync(path.join(repo, 'sub/terms.txt'), link);
    assert.throws(() => load(link), /inside the repository/);
    assert.throws(() => load(path.join(tempDir(), 'none.txt')), /missing/);
  });

  test('the command line blocks without a usable list', () => {
    const clean = { input: 'nothing here\n' };
    assertPassed(scanCli(['text', '-'], clean));
    const bad = write(tempDir(), 'bad.txt', 'word: Quorvax\nSecretname\n');
    for (const file of ['/nonexistent/terms', bad]) {
      const result = scanCli(['text', '-'], { ...clean, env: { CAVE_PRIVACY_TERMS_FILE: file } });
      assert.equal(result.code, 2);
      assert.match(result.stderr, /word list.*blocked/);
      assert.ok(!`${result.stdout}${result.stderr}`.includes('Secretname'));
    }
    // The secret of the online check is not read by a local run.
    const env = { CAVE_PRIVACY_TERMS_FILE: '/nonexistent/terms', PRIVACY_TERMS: 'word: x' };
    assert.equal(scanCli(['text', '-'], { ...clean, env }).code, 2);
  });
});
