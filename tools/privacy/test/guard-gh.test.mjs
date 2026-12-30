// The Claude Code rule and gh: text that would be published.
import assert from 'node:assert/strict';
import path from 'node:path';
import { before, describe, test } from 'node:test';
import { SHORT, WORD, assertSilentAbout, mail, run } from './helpers.mjs';
import { assertAllowed, assertRefused, hooked, makeGuardRepos } from './guard-helpers.mjs';

before(makeGuardRepos);

/** [refused, harmless near-twin] */
const GH = {
  'text in arguments': [
    [`gh pr create --title t --body "about ${WORD}"`, 'gh pr create --title t --body "about lists"'],
    [`gh pr create -t "for ${SHORT}" -b x`, 'gh pr create -t "for convex" -b x'],
    [`gh issue create --title=t --body="${mail()}"`, 'gh issue create --title=t --body="a@example.com"'],
    [`gh repo edit --description "${WORD}"`, 'gh repo edit --description "meal plans"'],
    [`gh pr edit 1 --add-label ${WORD}`, 'gh pr edit 1 --add-label bug'],
    [`gh label create ${WORD}`, 'gh label create food'],
    [`gh co "${WORD}"`, 'gh co "main"'],
    [`gh -R o/r issue comment 1 -b ${WORD}`, 'gh -R o/r issue comment 1 -b done'],
    [`gh issue comment 1 -b${SHORT.toLowerCase()}`, 'gh issue comment 1 -bvet'],
  ],
  'text that cannot be seen': [
    ['gh pr create --title t --body "$BODY"', 'gh pr create --title t --body "BODY"'],
    ['gh pr create --title t --body "$(cat clean.md)"', 'gh pr create --title t --body-file clean.md'],
    ['gh issue comment 1 -b `date`', 'gh issue comment 1 -b today'],
    ['gh release upload v1 *.md', 'gh release upload v1 clean.md'],
    ['gh pr comment 1 --body-file -', 'gh pr comment 1 --body-file clean.md'],
    ['gh pr comment 1 -F -', 'gh pr comment 1 -F clean.md'],
    ['gh pr comment 1 --body-file=-', 'gh pr comment 1 --body-file=clean.md'],
    ['gh pr comment 1 --body-file none.md', 'gh pr comment 1 --body-file clean.md'],
    ['gh pr comment 1 --editor', 'gh pr comment 1 --body ok'],
    ['gh pr create -t x -dF clean.md', 'gh pr create -t x -d -F clean.md'],
    ['gh pr review 1 -aF clean.md', 'gh pr review 1 -a -F clean.md'],
    ['gh pr create', 'gh pr create --fill'],
    ['gh issue create --template bug.md', 'gh issue create --title t --body b'],
    ['echo hi | gh gist create', 'gh gist create clean.md'],
    ['gh gist create -', 'gh gist create clean.md -d notes'],
  ],
  'files that would be sent': [
    ['gh pr create --title t --body-file leak.md', 'gh pr create --title t --body-file clean.md'],
    ['gh issue comment 1 -F leak.md', 'gh issue comment 1 -F clean.md'],
    ['gh release create v1 --notes-file leak.md', 'gh release create v1 --notes-file clean.md'],
    ['gh release create v1 -F leak.md', 'gh release create v1 -F clean.md'],
    ['gh release create v1 leak.md', 'gh release create v1 clean.md'],
    ['gh release upload v1 pack.zip', 'gh release upload v1 dot.png'],
    ['gh release upload v1 none.tar', 'gh release upload v1 dot.png'],
    ['gh gist create leak.md', 'gh gist create clean.md'],
    ['gh gist edit abc -a leak.md', 'gh gist edit abc -a clean.md'],
  ],
  'commands that write without the hooks': [
    ['gh pr merge 1', 'gh pr view 1'],
    ['gh pr merge 1 --squash --auto', 'gh pr checks 1'],
    ['gh pr update-branch 1', 'gh pr diff 1'],
    ['gh repo sync', 'gh repo view'],
    ["gh alias set m 'pr merge'", 'gh alias list'],
    ['gh api repos/o/r/issues -f title=x', 'gh api repos/o/r/issues'],
    ['gh api repos/o/r/issues -F body=@clean.md', 'gh api repos/o/r/issues --jq .[0]'],
    ['gh api -X DELETE repos/o/r', 'gh api -X GET search/code -f q=abc'],
    ['gh api --method=PATCH repos/o/r', 'gh api --method=GET repos/o/r'],
    ['gh api -XPOST repos/o/r/merges', 'gh api -XGET repos/o/r/merges'],
    ['gh api repos/o/r/git/commits --input body.json', 'gh api repos/o/r/git/commits'],
    ["gh api graphql -f query='mutation { x }'", "gh api graphql -f query='{ viewer { login } }'"],
    ["gh api graphql -f query='query { x } mutation M { y }'", "gh api graphql -f query='query { x }'"],
    ['gh api graphql -F query=@q.graphql', "gh api graphql -f query='query { x }'"],
    ['gh api -X "$M" repos/o/r', 'gh api repos/o/r/commits/$SHA'],
  ],
};

const GH_REASONS = {
  'text in arguments': /the privacy check found: argument \d+: /,
  'text that cannot be seen': /cannot be checked|cannot be read|typed later|option of its own/,
  'files that would be sent': /the privacy check found: (text file|upload) |cannot be read/,
  'commands that write without the hooks': /no hook sees|without the hooks|refused|cannot be checked|refused command/,
};

describe('gh', () => {
  for (const [group, pairs] of Object.entries(GH)) {
    test(group, () => {
      for (const [bad, good] of pairs) {
        const result = assertRefused(bad);
        assert.match(result.stderr, GH_REASONS[group], bad);
        assertSilentAbout(result, WORD, mail());
        assertAllowed(good);
      }
    });
  }

  test('reading and settings commands are left alone', () => {
    for (const command of [
      'gh auth status', 'gh run list', 'gh run watch $ID', 'gh pr list --search "$QUERY"', 'gh --version',
      'gh pr create --help', 'gh secret set PRIVACY_TERMS < "$HOME/list"', 'gh search code abc',
    ]) assertAllowed(command);
  });

  test('a missing word list refuses publishing, not other work', () => {
    const env = { CAVE_PRIVACY_TERMS_FILE: path.join(hooked.base, 'none') };
    assertRefused('gh pr comment 1 --body hi', { env }, /word list is missing/);
    assertAllowed('gh pr view 1', { env });
    assertAllowed('git status', { env });
  });
});
