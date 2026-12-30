// privacy: sample-data (every value in this file is invented)
// Every general rule: samples that must be blocked, each with a twin that
// differs only in the planted value, and every "must let through" example.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { TEXT_RULE_NAMES, generalFindings, scanText } from '../rules.mjs';
import { assertBlocked, assertPassed, mail, scanCli, scanCliAsync } from './helpers.mjs';

const j = (...parts) => parts.join('');
const at = j('@');

function iban(country, account, { group = false, wrong = false } = {}) {
  const value = (s) => [...s].map((c) => parseInt(c, 36)).join('');
  const rest = BigInt(value(`${account}${country}00`)) % 97n;
  let check = String(98n - rest).padStart(2, '0');
  if (wrong) check = String((Number(check) % 97) + 1).padStart(2, '0');
  const full = `${country}${check}${account}`;
  return group ? full.match(/.{1,4}/g).join(' ') : full;
}
const DE_ACCOUNT = j('37040044', '0532013000');
const IR_ACCOUNT = j('05', '6' + '0'.repeat(10), '123456789');

const jwt = j('eyJ', 'hbGciOiJIUzI1NiJ9', '.', 'eyJ', 'zdWIiOiJpbnZlbnRlZCJ9', '.', 'c2lnbmF0dXJlLWludmVudGVk');
const token = j('Ab3dE9', 'fGh1JkLm2', 'NpQr5StUv7WxYz');

/**
 * name, rule, the text around the value, a value to block, a value to pass.
 * `line` is the line of the finding within the text.
 */
const CASES = [
  // email
  ['email', 'a plain address', (v) => `write to ${v} today`, mail(), j('person', at, 'example.com')],
  ['email', 'an address with umlaut', (v) => `<${v}>`, j('jürgen', at, 'büro-zz.de'), j('jürgen', at, 'büro.example')],
  ['email', 'an address in a link', (v) => `?mail=${v}`, j('person', '%40', 'firma-zz.de'), j('person', '%40', 'example.org')],
  ['email', 'a mail address at a git host', (v) => `${v} wrote`, j('git', at, 'firma-zz.de'), j('git', at, 'firma-zz.test')],
  // phone
  ['phone', 'international', (v) => `call ${v} now`, j('+49 ', '30 ', '1235 5678'), j('+49 ', '30')],
  ['phone', 'international without spaces', (v) => `"${v}"`, j('+49', '17612345678'), j('49', '17612345678')],
  ['phone', 'with 00 prefix', (v) => `fax ${v}`, j('0049 ', '30 1234567'), '2026'],
  ['phone', 'German with space', (v) => `Ruf an: ${v}`, j('030 ', '12345678'), '030'],
  ['phone', 'German with slash', (v) => `(${v})`, j('0151/', '23456789'), '0151/23'],
  ['phone', 'German with brackets', (v) => `Büro ${v}`, j('(030) ', '1234567'), '(030) 12'],
  ['phone', 'labelled without separators', (v) => `Tel: ${v}`, j('0176', '12345678'), '0176'],
  ['phone', 'Persian digits', (v) => `تلفن ${v}`, j('۰۹۱۲ ', '۳۴۵ ۶۷۸۹'), '۰۹۱۲'],
  // iban
  ['iban', 'German', (v) => `IBAN ${v}`, iban('DE', DE_ACCOUNT), iban('DE', DE_ACCOUNT, { wrong: true })],
  ['iban', 'grouped, followed by a word', (v) => `${v} bitte`, iban('DE', DE_ACCOUNT, { group: true }), iban('DE', DE_ACCOUNT, { group: true, wrong: true })],
  ['iban', 'lower case', (v) => `konto=${v};`, iban('DE', DE_ACCOUNT).toLowerCase(), iban('DE', DE_ACCOUNT, { wrong: true }).toLowerCase()],
  ['iban', 'Iranian', (v) => `شبا ${v}`, iban('IR', IR_ACCOUNT), iban('IR', IR_ACCOUNT, { wrong: true })],
  // postcode
  ['postcode', 'after D-', (v) => `Ort: ${v}`, j('D-', '54321'), j('D-', '5432')],
  ['postcode', 'after PLZ', (v) => `PLZ ${v}`, '54321', '5432'],
  ['postcode', 'in a JSON field', (v) => `{"plz": "${v}"}`, '54321', 'abcde'],
  ['postcode', 'after street and number', (v) => `Erfundene Straße 7, ${v} Nirgendwo`, '54321', '5432'],
  ['postcode', 'after a street written as one word', (v) => `Phantasieweg 12a ${v}`, '54321', '543'],
  ['postcode', 'after "Am ..."', (v) => `Am Hirngespinst 3, ${v}`, '54321', 'bald'],
  // coordinates
  ['coordinates', 'latitude and longitude keys', (v) => `{ ${v} }`, j('"lat": ', '12.34567, "lng": 45.67891'), j('"width": ', '12.34567, "height": 45.67891')],
  ['coordinates', 'camel case keys', (v) => `${v}`, j('homeLat = ', '12.3456; homeLon = 45.6789'), j('homeFlat = ', '12.3456; homeLong = 45.6789')],
  ['coordinates', 'a map link', (v) => `see ${v}`, j('https://www.google.com/maps/', '@12.34567,45.67891,15z'), 'https://www.google.com/maps/'],
  ['coordinates', 'an OpenStreetMap link', (v) => `${v}`, j('https://www.openstreetmap.org/#map=', '15/12.345/45.678'), 'https://www.openstreetmap.org/about'],
  ['coordinates', 'a coordinates field', (v) => `"coordinates": ${v}`, j('[45.6789', ', 12.3456]'), '[45, 12]'],
  ['coordinates', 'a geo address', (v) => `${v}`, j('geo:', '12.3456,45.6789'), 'geo:here'],
  // secret
  ['secret', 'a private key', (v) => `${v}`, j('-----BEGIN ', 'OPENSSH PRIVATE KEY-----'), j('-----BEGIN ', 'PUBLIC KEY-----')],
  ['secret', 'a Supabase secret key', (v) => `key=${v}`, j('sb_', 'secret_', token), j('sb_', 'publishable_', token)],
  ['secret', 'a database address', (v) => `DATABASE_URL=${v}`, j('postgres://app:', 's3cretPw', at, 'db.internal/app'), j('postgres://app:', '${DB_PASSWORD}', at, 'db.internal/app')],
  ['secret', 'a session token', (v) => `token: ${v}`, jwt, jwt.split('.')[0]],
  ['secret', 'an access token', (v) => `"access_token": "${v}"`, token, 'session.access_token'],
  ['secret', 'a bearer token', (v) => `Authorization: Bearer ${v}`, token, '<token>'],
  ['secret', 'a GitHub token', (v) => `use ${v}`, j('gh', 'p_', token, token), j('gh', 'p_short')],
  // home-path
  ['home-path', 'Linux', (v) => `open ${v}/notes`, j('/ho', 'me/kunigunde'), j('/ho', 'me/runner')],
  ['home-path', 'macOS', (v) => `"${v}/x"`, j('/Us', 'ers/kunigunde'), j('/Us', 'ers/<user>')],
  ['home-path', 'Windows', (v) => `${v}\\x`, j('C:\\Us', 'ers\\kunigunde'), j('C:\\Us', 'ers\\%USERNAME%')],
  ['home-path', 'Windows in JSON', (v) => `"${v}"`, j('C:\\\\Us', 'ers\\\\kunigunde'), j('C:\\\\Us', 'ers\\\\<user>')],
  ['home-path', 'Fedora Atomic', (v) => `HOME=${v}`, j('/var/ho', 'me/kunigunde'), j('/var/ho', 'me/$USER')],
  ['home-path', 'a file address', (v) => `${v}`, j('file:///ho', 'me/kunigunde/a.txt'), j('https://example.com/ho', 'me/page')],
  ['home-path', 'after an option', (v) => `cc ${v}`, j('-I/ho', 'me/kunigunde/include'), j('-Isrc/ho', 'me/include')],
  ['home-path', 'a Claude project folder', (v) => `/tmp/claude-1000/${v}/x`, j('-ho', 'me-kunigunde-Projects'), j('-ho', 'me-runner-work')],
  // session-link
  ['session-link', 'a chat', (v) => `see ${v}`, j('https://claude.', 'ai/chat/', '0f0f0f0f-1111-2222'), j('https://claude.', 'ai/settings')],
  ['session-link', 'a shared chat', (v) => `${v}`, j('claude.', 'ai/share/', 'abc123def456'), j('claude.', 'ai/share')],
  ['session-link', 'a code session', (v) => `Claude-Session: ${v}`, j('https://claude.', 'ai/code/', 'session_01AbCdEfGh'), j('https://claude.', 'ai/code')],
  // email: only the one address Dependabot signs off with
  ['email', 'another address at the same host', (v) => `Signed-off-by: x <${v}>`, j('help', at, 'github.com'), j('support', at, 'github.com')],
  // secret: a database on this machine
  ['secret', 'a database elsewhere', (v) => `url=${v}`, j('postgres://app:s3c', 'retPw', at, 'db.example.com/x'), j('postgres://app:s3c', 'retPw', at, 'localhost/x')],
  // password
  ['password', 'in code', (v) => `const password = ${v};`, j("'Hunt", "er22'"), "'${input}'"],
  ['password', 'a JSON field', (v) => `{ "password": ${v} }`, j('"s3', 'cret!pw"'), '"<password>"'],
  ['password', 'an environment line', (v) => `DB_PASSWORD=${v}`, j('Zx9', 'kq2!'), '${DB_PASSWORD}'],
  ['password', 'a settings line', (v) => `  password: ${v}`, j('Tr0ub', '4dor'), 'postgres'],
  ['password', 'a passphrase', (v) => `PASSPHRASE=${v}`, j('Zx9', 'kq2!vv'), '${PASSPHRASE}'],
  ['password', 'the name "pass"', (v) => `  pass: ${v}`, j('Zx9', 'kq2!vv'), 'true'],
  ['password', 'a quoted "pass"', (v) => `{ pass: ${v} }`, j("'Zx9", "kq2!vv'"), "'12/12/12'"],
  ['password', 'a Wi-Fi key', (v) => `wifi_psk=${v}`, j('blue7', 'horse42'), 'bluehorses'],
  ['password', 'a command option', (v) => `psql --password=${v} app`, j('Zx9', 'kq2'), '$PGPASSWORD'],
  ['password', 'between backticks', (v) => `const password = ${v};`, j('`Hunt', 'er22`'), '`otherPhone`'],
  ['password', 'German', (v) => `passwort = ${v}`, j('"Geheim', '-42"'), '"Passwort"'],
  // private-host
  ['private-host', 'a home network address', (v) => `http://${v}:8080/`, j('192.168.', '178.23'), j('192.0.', '2.23')],
  ['private-host', 'the 10 range', (v) => `ssh ${v}`, j('10.', '1.2.3'), j('11.', '1.2.3')],
  ['private-host', 'the 172 range', (v) => `${v}`, j('172.', '20.1.9'), j('172.', '32.1.9')],
  ['private-host', 'a tailnet address', (v) => `ip: ${v}`, j('100.', '101.7.7'), j('100.', '128.7.7')],
  ['private-host', 'a tailnet name', (v) => `https://${v}/`, j('box.tail99', '.ts.net'), j('<name>.<tailnet>', '.ts.net')],
  ['private-host', 'a router name', (v) => `open ${v}`, j('nas.', 'fritz.box'), 'fritz.box'],
  ['private-host', 'a name in the local network', (v) => `ping ${v}.`, j('printer', '.local'), 'settings.local.json'],
  ['private-host', 'a lan name', (v) => `${v}`, j('nas', '.lan'), '*.lan'],
  ['private-host', 'home.arpa', (v) => `${v}`, j('router.', 'home.arpa'), '.home.arpa'],
  // birth-date
  ['birth-date', 'born', (v) => `born ${v}`, j('on 12.03.', '1980'), 'in a small town'],
  ['birth-date', 'geb.', (v) => `geb. ${v}`, j('3. März ', '1980'), 'Mustermann'],
  ['birth-date', 'DOB', (v) => `DOB: ${v}`, j('1980-', '03-12'), 'unknown'],
  ['birth-date', 'a field', (v) => `"birthDate": "${v}"`, j('12/03/', '1980'), ''],
  ['birth-date', 'a birthday', (v) => `birthday: ${v}`, j('March ', '12'), 'tomorrow'],
  ['birth-date', 'German', (v) => `Geburtstag am ${v}`, j('12. ', 'März'), 'Freitag'],
  ['birth-date', 'Persian', (v) => `تاریخ تولد: ${v}`, '۱۳۵۹/۰۱/۲۳', 'بعدا'],
  // body-data: tables and pairs
  ['body-data', 'a table', (v) => `| Name | Weight (kg) | Note |\n|---|---|---|\n| A | ${v} | x |`, j('7', '2'), 'n/a', 3],
  ['body-data', 'a CSV file', (v) => `name,height,city\nA,${v},x`, j('18', '3'), '-', 2],
  ['body-data', 'a row that starts with the header', (v) => `| Weight (kg) | ${v} | ${v} |`, j('7', '2'), 'n/a'],
  ['body-data', 'a CSV row that starts with the header', (v) => `height,${v}`, j('18', '3'), '-'],
  ['body-data', 'a start weight column', (v) => `| Name | Start weight |\n|---|---|\n| A | ${v} |`, j('7', '2'), 'n/a', 3],
  ['body-data', 'a start weight field', (v) => `{"startWeight": ${v}}`, j('72', '.4'), '0'],
  ['body-data', 'two fields without quotes', (v) => `weight: ${v}, height: 183`, j('7', '2'), 'unknown'],
  // calorie-target
  ['calorie-target', 'a daily target', (v) => `Daily target: ${v} kcal`, '1873', '187'],
  ['calorie-target', 'a camel case key', (v) => `{ "calorieTarget": ${v} }`, '2137', '0'],
  ['calorie-target', 'calories a day', (v) => `eat ${v} calories a day`, '1937', '193'],
  ['calorie-target', 'German', (v) => `Kalorienziel: ${v}`, j('1', '.873'), '18'],
  ['calorie-target', 'Persian', (v) => `هدف کالری: ${v}`, '۱۸۷۳', '۱۸'],
  ['calorie-target', 'a range', (v) => `daily intake ${v} kcal`, j('1614', '-2043'), '16-20'],
  ['calorie-target', 'kJ beside it that does not match', (v) => `Daily intake: 8400 kJ / ${v} kcal`, j('18', '73'), j('20', '00')],
  // body-data
  ['body-data', 'own weight', (v) => `I weigh ${v} now`, j('82', ' kg'), j('82', ' g')],
  ['body-data', 'height', (v) => `height ${v}`, j('181', ' cm'), j('181', ' px')],
  ['body-data', 'age in words', (v) => `she is ${v}`, j('34 years', ' old'), 'here'],
  ['body-data', 'BMI', (v) => `BMI ${v}`, j('27', '.5'), 'unknown'],
  ['body-data', 'BMI limit word about somebody', (v) => `${v} BMI is over ${j('3', '1')}`, 'my', 'a'],
  ['body-data', 'BMI compared but not round', (v) => `BMI over ${v}`, j('31', '.4'), j('3', '0')],
  ['body-data', 'a bare BMI class', (v) => `BMI ${v}`, j('3', '0'), j('18', '.5')],
  ['body-data', 'a weight field', (v) => `"weightKg": ${v}`, '82', 'null'],
  ['body-data', 'an age field', (v) => `"age": ${v}`, '34', '3600'],
  ['body-data', 'German', (v) => `Mein Gewicht: ${v}`, j('82', ' kg'), j('82', ' g')],
  ['body-data', 'Persian', (v) => `وزن من ${v}`, '۸۲ کیلو', '۸۲ گرم'],
  ['body-data', 'under a heading', (v) => `Körpergewicht:\n${v}`, j('82', ' kg'), j('82', ' g'), 2],
];

describe('general rules', { concurrency: 8 }, () => {
  for (const [rule, name, template, bad, good, line = 1] of CASES) {
    test(`${rule}: ${name}`, async () => {
      const above = 'first line\nsecond line\n';
      const planted = `${above}${template(bad)}\n`;
      const twin = `${above}${template(good)}\n`;
      assert.deepEqual(generalFindings(planted), [{ rule, line: line + 2 }]);
      assert.deepEqual(generalFindings(twin), []);
      assertBlocked(await scanCliAsync(['text', '-'], { input: planted }), [`text:${line + 2} ${rule}`], bad);
      assertPassed(await scanCliAsync(['text', '-'], { input: twin }));
    });
  }

  test('every rule has at least two blocked samples', () => {
    for (const rule of TEXT_RULE_NAMES) assert.ok(CASES.filter((c) => c[0] === rule).length >= 2, rule);
  });
});

const LET_THROUGH = {
  email: [
    j('123+someone', at, 'users.noreply.github.com'),
    j('noreply', at, 'github.com'),
    j('noreply', at, 'anthropic.com'),
    j('a', at, 'example.com'),
    j('a', at, 'example.net'),
    j('a', at, 'mail.example.org'),
    j('a', at, 'host.test'),
    j('a', at, 'host.invalid'),
    j('git', at, 'github.com:owner/repo.git'),
    j('ssh://git', at, 'github.com/owner/repo.git'),
    j('icon', at, '2x.png'),
    j('logo', at, '1.5x.webp'),
    j('@types/node', at, '22.20.8'),
    j('actions/checkout', at, 'v7.0.1'),
    j('support', at, 'github.com'),
    j('react', at, 'next.beta'),
    j('npx cowsay', at, '1.2.3 vite', at, 'latest react', at, 'next.beta'),
  ],
  phone: [
    '2026-12-30', '30.12.2026', '30.12.2026 - 05.01.2027', 'version 1.2.3', '0.10.5', '22.20.8', '2026-12-30T10:00:00+01:00',
    j('10.1016/S', '0140', '-6736(20)30183-5'), j('https://doi.org/10.1079/', 'BJN19640022'), j('ISSN ', '0140', '-6736'),
    '00000000-0000-4000-8000-000000000001', 'offer 0012345678', 'x + 100000000', '1.0.0+20261230',
  ],
  secret: [
    j('postgresql://postgres:postgres', at, '127.0.0.1:54322/postgres'),
    j('postgres://u:pw1234', at, 'localhost/db'),
    j('postgres://u:pw1234', at, '[::1]:5432/db'),
  ],
  password: [
    'password: string', 'const password = formData.get("password");', 'password: z.string().min(8),',
    'autocomplete="current-password"', 'type="password"', 'password: "Passwort"', 'label={{ password: "Kennwort" }}',
    "const password = ['a1', 'b2'].join('');", "const password = 'x1y2' + suffix;", 'password: "${{ secrets.DB }}"',
    'POSTGRES_PASSWORD=postgres', 'password = input.password', 'passwordLabel: "Your password"', 'PWD=$(pwd)',
    'minPasswordLength: 12', 'password: "required"', 'PASSWORD=<password>', 'a correct password: `otherPhone`, then', 'password: ${env.DB}', 'password = "********"',
  ],
  'private-host': [
    '127.0.0.1', '0.0.0.0', '192.0.2.1', '198.51.100.7', '203.0.113.9', '*.ts.net', '*.fritz.box', '*.local',
    j('<name>.<tailnet>', '.ts.net'), j('100.64.', '0.0/10'), j('10.0.', '0.0/8'), j('172.16.', '0.0/12'),
    j('192.168.', '0.0/16'), '.claude/settings.local.json', '.env.local', 'this.local = true', 'version 10.0.1',
    j('1.10.', '0.0.1'), 'localhost:3000', 'a `.ts.net` name',
  ],
  'birth-date': ['born in a small town', 'released 2026-12-30', 'birthday party', 'born from 1.2.3', 'geboren in Nirgendwo', 'stillborn 2026-12-30'],
  iban: ['0f3a9c1d2b4e5f60718293a4b5c6d7e8f9012345', 'DE0000'],
  postcode: ['25000 Angebote', 'during 5 12000 runs', 'Nr. 12345', 'Weg 5: 250 m'],
  coordinates: ['<path d="M12.345,45.678 L13.456,46.789 C1.123,2.345 3.456,4.567 5.678,6.789"/>', '<svg viewBox="0 0 24.000 24.000">', 'ratio 12.345 and 45.678'],
  'home-path': [j('/ho', 'me/runner/work'), j('/ho', 'me/<user>/x'), j('/Us', 'ers/<user>'), j('src/ho', 'me/index.ts'), '~/notes', '$HOME/notes'],
  'session-link': [j('https://claude.', 'ai/'), j('https://code.claude.com/docs/en/hooks')],
  'calorie-target': ['850 kcal per serving', '1873', j('Reference intake of an average adult (8400 kJ / 20', '00 kcal)'), j('Daily reference intake: 20', '00 kcal (8400 kJ)'), 'Daily target updated 2026-12-30', j('daily budget ', '2000 g'), j('target ', '1873 kJ (447 kcal)'), 'the goal is 1500 offers per day'],
  'body-data': ['trend below BMI 18.5, if height is known', 'at BMI 20 or more', '| BMI 18.5 |', 'if (bmi >= 25) warn()', 'Grenzwerte: BMI 20', 'Net weight: 40 kg', 'shipping weight 31 kg', 'height="24"', 'max-age=3600', 'font-weight: 600', 'line-height: 24px', '500 g flour', 'weight: 500 g', 'bring 2 kg of potatoes', 'keep the receipts for 2 years', 'age: 3600',
    'Net weight: 2 kg', 'drained weight 1.5 kg', 'Net weight: 2 kg, drained weight 1.5 kg', 'Nettogewicht 2 kg',
    'Abtropfgewicht: 2 kg', 'weight: 2 kg', 'height: 2 cm', '| Item | Weight |\n|---|---|\n| Oats | 500 g |',
    '| Item | Weight |\n|---|---|\n| Flour | 2 kg |', '| Element | Height |\n|---|---|\n| Button | 48 |',
    '| Product | Net weight |\n|---|---|\n| Rice | 250 |', 'weight: 72, width: 183', 'height: 200, width: 100',
  ],
};

describe('must let through', () => {
  for (const [rule, samples] of Object.entries(LET_THROUGH)) {
    test(rule, () => {
      for (const sample of samples) assert.deepEqual(generalFindings(sample), [], `${rule}: ${sample}`);
    });
  }
});

describe('sample data and single false alarms', () => {
  const body = j('I weigh ', '82 kg');
  const calories = j('Daily target: ', '1873 kcal');

  test('a sample marker switches off calorie-target and body-data only', () => {
    const text = `${body}\n${calories}\n${mail()}\n`;
    assert.deepEqual(scanText(text).findings, [
      { rule: 'body-data', line: 1 },
      { rule: 'calorie-target', line: 2 },
      { rule: 'email', line: 3 },
    ]);
    assert.deepEqual(scanText(text, { sample: true }).findings, [{ rule: 'email', line: 3 }]);
  });

  test('privacy-allow removes the named rule on its own line, and is counted', () => {
    const address = mail();
    const planted = `${address} // privacy-allow: phone\n`;
    assert.deepEqual(scanText(planted), { findings: [{ rule: 'email', line: 1 }], allowed: 0 });
    assert.deepEqual(scanText(`${address} // privacy-allow: email\n`), { findings: [], allowed: 1 });
    assert.deepEqual(scanText(`# privacy-allow: email\n${address}\n`).findings, [{ rule: 'email', line: 2 }]);
    assert.deepEqual(scanText(`${address} ${body} # privacy-allow: body-data, email`), { findings: [], allowed: 2 });

    const result = scanCli(['text', '-'], { input: `${address} <!-- privacy-allow: email -->\n` });
    assertPassed(result);
    assert.match(result.stderr, /privacy: 1 exception\(s\) used/);
  });

  test('privacy-allow never works for secret or the private list', () => {
    const key = j('-----BEGIN ', 'PRIVATE KEY-----');
    const planted = `${key} privacy-allow: secret\nQuorvax privacy-allow: private-word\n`;
    assertBlocked(scanCli(['text', '-'], { input: planted }), ['text:1 secret', 'text:2 private-word'], 'Quorvax');
  });

  test('many calorie words on one long line take no time worth noticing', () => {
    const started = Date.now();
    const found = generalFindings(j('1873 ', 'kcal, ').repeat(40_000));
    assert.deepEqual(found, []);
    assert.deepEqual(generalFindings(`${j('daily 1873 ', 'kcal, ').repeat(40_000)}`), [{ rule: 'calorie-target', line: 1 }]);
    assert.ok(Date.now() - started < 5_000, 'the calorie rule is slow on a long line');
  });

  test('a very long single line is checked in reasonable time', () => {
    const started = Date.now();
    const text = `${'a'.repeat(400_000)} ${'1 '.repeat(200_000)}${'x.'.repeat(100_000)} ${mail()}`;
    assert.deepEqual(generalFindings(text), [{ rule: 'email', line: 1 }]);
    assert.ok(Date.now() - started < 30_000);
  });
});
