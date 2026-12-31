// `caveshop accounts` (WP-16): create | reset <name> | unclaim <name>. Run by the
// server's owner, who reads the first passwords off the screen.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { openDatabase } from '../app/database.ts';
import { createAccounts, resetAccount, unclaim } from './accounts.ts';

const [command, name, ...rest] = process.argv.slice(2);
const usage = 'usage: accounts create | reset <name> | unclaim <name>';

if (
  !(command === 'create' && name === undefined) &&
  !((command === 'reset' || command === 'unclaim') && name !== undefined && rest.length === 0)
) {
  console.error(usage);
  process.exit(2);
}

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
async function ask(question: string): Promise<string> {
  process.stdout.write(`${question} `);
  const { value, done } = await lines.next();
  if (done) throw new Error('No answer.');
  return value;
}

let password: string | undefined;
try {
  password = readFileSync(process.env.DB_PASSWORD_FILE ?? '/run/secrets/db_owner', 'utf8').trim();
} catch {
  // Then the database lets the owner in without one, or not at all.
}
const database = openDatabase({ user: 'caveshop_owner', ...(password ? { password } : {}) });

try {
  if (command === 'create') {
    const names = [await ask('First sign-in name:'), await ask('Second sign-in name:')];
    for (const made of await createAccounts(database, names)) {
      console.log(`${made.name}: ${made.password}   (shown once; change it in the app)`);
    }
  } else if (command === 'reset') {
    const made = await resetAccount(database, name!);
    if (made === null) throw new Error('No such name.');
    console.log(`${name}: ${made}   (shown once; change it in the app)`);
  } else {
    console.log(
      'This permanently deletes the weight, goals and notes stored for this person on the server, and switches sharing off. Type the name to continue.',
    );
    if ((await ask('Name:')) !== name) throw new Error('Not the name: nothing was changed.');
    if (!(await unclaim(database, name))) throw new Error('No such name, or no person chosen yet.');
    console.log('Done. The right person now chooses "I am …" on the own phone.');
  }
} catch (error) {
  const state = (error as { code?: string }).code;
  // The database's own messages can quote what was typed.
  console.error(
    state === '23505' ? 'That name is taken.' : state ? `Failed (${state}).` : (error as Error).message,
  );
  process.exitCode = 1;
} finally {
  await database.close();
  process.stdin.destroy();
}
