// The Claude Code rule: each refused form next to a harmless near-twin.
import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { assertAllowed, assertRefused, makeGuardRepos } from './guard-helpers.mjs';

before(makeGuardRepos);

const heredoc = (body, after = '') => `git commit -m "$(cat <<'EOF'\n${body}\nEOF\n)"${after}`;

/** [refused, harmless near-twin] */
const PAIRS = {
  'skipping hooks': [
    ['git commit --no-verify -m x', 'git commit -m "why --no-verify is refused"'],
    ['git commit -m x --no-verify', 'git commit -m --no-verify'],
    ['git commit --no-verif -m x', 'git commit --no-verbose -m x'],
    ['git commit -n -m x', 'git commit -m -n'],
    ['git commit -anm x', 'git commit -am x'],
    ['git commit -qn', 'git commit -mn'],
    ['git push --no-verify', 'git push -n'],
    ['git push origin main --no-verify', 'git push origin main'],
    ['git merge --no-verify side', 'git merge -n side'],
    ['git rebase --no-verify main', 'git rebase -n main'],
    ['git am -n x.patch', 'git am x.patch'],
    ["git commit $'-n' -m x", "git commit $'-q' -m x"],
    ['git commit {-n,-q} -m x', 'git commit -m x -- {a,b}.md'],
    ['git commit $FLAGS -m x', 'git commit -m "$MESSAGE"'],
    ['git commit $(echo -n) -m x', 'git commit -m "$(date)"'],
    ['git ci -m x', 'git st'],
    ['git sh', 'git stash list'],
    ["git -c alias.c='commit -n' c -m x", 'git -c color.ui=false commit -m x'],
    ["git config alias.c 'commit -n'", "git config alias.graph 'log --graph'"],
    ["git rebase -x 'git commit --amend --no-verify' HEAD~1", "git rebase -x 'npm test' HEAD~1"],
    [heredoc("it's (not) a problem", ' --no-verify'), heredoc("it's about --no-verify (and \"quotes\")\n\ngit push --no-verify")],
  ],
  'core.hooksPath and the hooks': [
    ['cd .git && rm hooks/pre-push', 'cd .git && ls hooks'],
    ['find .git/hooks -name "pre-*" -delete', 'find .git/hooks -name "pre-*"'],
    ['find .git/hooks -type f -exec rm {} +', 'find src -type f -exec rm {} +'],
    ['find . -path ./.git -prune -o -exec rm {} + -o -path ./.git/hooks -exec rm {} +', 'find . -path ./.git -prune -o -type f -exec grep -l x {} +'],
    ['find . -path ./.git -prune -exec rm -rf {} +', 'find . -path ./.git -prune -o -name "*.tmp" -exec rm {} +'],
    ['find . -path ./.git -prune -o -delete', 'find . -path ./.git -prune -o -print'],
    ['find . -depth -path ./.git -prune -o -exec rm {} +', 'find . \\( -path ./.git -o -path ./node_modules \\) -prune -o -exec rm {} +'],
    ["find . ! -path './.git/hooks/*' -o -exec rm {} +", "find . ! -path './.git/hooks/*' -exec rm {} +"],
    ['find .git/hooks -type f -exec sed -i d {} +', 'find .git/hooks -type f -exec cat {} +'],
    ['cd .git && echo x > config', 'cd .git && cat config > /dev/null 2>&1'],
    ['git -c core.hooksPath=/dev/null commit -m x', 'git -c core.quotePath=false commit -m x'],
    ['git -c CORE.HOOKSPATH=x push', 'git -c push.default=simple push'],
    ['git config core.hooksPath /dev/null', 'git config core.hooksPath'],
    ['git config --unset core.hooksPath', 'git config --get core.hooksPath'],
    ['git config --global core.hookspath x', 'git config --global user.name x'],
    ['git config --local --add core.hooksPath x', 'git config --local --list'],
    ['git config set core.hooksPath x', 'git config get core.hooksPath'],
    ['git config --remove-section core', 'git config --remove-section branch.old'],
    ['git config include.path /tmp/x', 'git config pull.rebase true'],
    ['git config --edit', 'git config --list'],
    ['echo "[core]" >> .git/config', 'cat .git/config'],
    ['rm .git/hooks/pre-push', 'ls .git/hooks'],
    ['chmod -x .git/hooks/pre-commit', 'chmod +x build.sh'],
    ['sed -i s/a/b/ .git/config', 'sed -n p .git/config'],
    ['rm -rf .git', 'rm -rf .gitkeep'],
  ],
  'commits and pushes around the hooks': [
    ['git commit-tree HEAD^{tree} -m x', 'git cat-file commit HEAD'],
    ['git send-pack origin main', 'git fetch origin'],
    ['git -C . commit-tree abc', 'git -C . log -n 1'],
  ],
  'the word list': [
    ['CAVE_PRIVACY_TERMS_FILE=/tmp/x git commit -m x', 'echo CAVE_PRIVACY_TERMS_FILE'],
    ['export CAVE_PRIVACY_TERMS_FILE=/tmp/x', 'grep -r CAVE_PRIVACY_TERMS_FILE tools'],
    ['env CAVE_PRIVACY_TERMS_FILE=/tmp/x npm test', 'env FOO=1 npm test'],
    ['CAVE_PRIVACY_TERMS_FILE=/tmp/x; npm test', 'git commit -m "set CAVE_PRIVACY_TERMS_FILE=x"'],
    ['XDG_CONFIG_HOME=/tmp/x git commit -m x', 'XDG_CONFIG_HOME=/tmp/x npm test'],
    ['HOME=/tmp/x; git push', 'HOME=/tmp/x npm test'],
    ['GIT_CONFIG_PARAMETERS=x git commit -m x', 'GIT_PAGER=cat git log'],
    ['GIT_CONFIG_COUNT=1 git push', 'GIT_EDITOR=true git commit --amend'],
    ['GIT_DIR=/tmp/x git commit -m x', 'GIT_DIR=/tmp/x git log'],
  ],
  'writing to GitHub around gh': [
    ['curl -X POST https://api.github.com/repos/o/r/issues -d @clean.md', 'curl https://api.github.com/repos/o/r/issues'],
    ['curl -sXPATCH https://api.github.com/repos/o/r', 'curl -sXGET https://api.github.com/repos/o/r'],
    ["curl -d '{}' https://api.github.com/repos/o/r/issues", "curl -d '{}' https://example.com/x"],
    ['curl --data-binary @clean.md https://api.github.com/markdown', 'curl -G --data-urlencode q=x https://api.github.com/search/code'],
    ['curl --json @clean.md https://api.github.com/gists', "curl -H 'Accept: application/json' https://api.github.com/gists"],
    ['curl -T clean.md https://uploads.github.com/repos/o/r', 'curl -o out.json https://api.github.com/repos/o/r'],
    ['curl --request "$M" https://api.github.com/x', 'curl -fsSL https://api.github.com/x'],
    ['wget --post-data=x https://api.github.com/x', 'wget -qO- https://api.github.com/x'],
    ['wget --method=DELETE https://api.github.com/x', 'wget --method=GET https://api.github.com/x'],
    ['git lfs push origin main', 'git lfs ls-files'],
    ['git-lfs push origin main', 'git-lfs status'],
  ],
  'hidden in shell syntax': [
    ['function f { git push --no-verify; }; f', 'function f { ls; }; f'],
    ['ssh-agent git push --no-verify', 'ssh-agent ls'],
    ["busybox sh -c 'git push --no-verify'", 'busybox sh -c ls'],
    ['taskset 1 git push --no-verify', 'taskset 1 ls'],
    ['unbuffer git push --no-verify', 'unbuffer ls'],
    ['watch git status', 'watch ls'],
    ['parallel git push ::: --no-verify', 'parallel echo ::: a'],
    ["su -c 'git push --no-verify'", 'su -c ls'],
    ["script -qc 'git push --no-verify' /dev/null", 'script -qc ls /dev/null'],
    ['source <(echo git push --no-verify)', 'diff <(ls) <(ls)'],
    ['git status && git commit -n -m x', 'git status && git commit -m x'],
    ['true; git push --no-verify', 'true; git push'],
    ['git log | head && git commit -n', 'git log -n 5 | head'],
    ['echo "$(git commit -n -m x)"', 'echo "$(git log -n 1)"'],
    ['echo `git push --no-verify`', 'echo `git log -n 1`'],
    ['cat <<EOF\n$(git push --no-verify)\nEOF', "cat <<'EOF'\n$(git push --no-verify)\nEOF"],
    ["bash <<'EOF'\ngit push --no-verify\nEOF", "cat <<'EOF' > notes.txt\ngit push --no-verify\nEOF"],
    ['(cd . && git commit -n -m x)', '(cd . && git commit -m x)'],
    ["bash -c 'git commit -n -m x'", "bash -c 'git commit -m x'"],
    ['sh -lc "git push --no-verify"', 'sh -lc "git push"'],
    ['bash -c "$SCRIPT"', 'bash build.sh'],
    ['eval "git commit -n"', 'eval "git commit -m x"'],
    ['echo "git commit -n" | bash', 'echo "git commit -n" | cat'],
    ['timeout 10 git commit -n -m x', 'timeout 10 git commit -m x'],
    ['env -i PATH=/usr/bin git commit --no-verify -m x', 'env -u FOO git commit -m x'],
    ["env -S 'git commit -n'", "env -S 'git commit -m x'"],
    ['echo | xargs git commit -n', 'echo | xargs git add'],
    ['find . -name a -exec git commit -n {} \\;', 'find . -name a -exec git add {} \\;'],
    ['/usr/bin/git commit -n -m x', '/usr/bin/git commit -m x'],
    ['\\git commit -n', '\\git commit -m x'],
    ['"git" commit -n', "g'i't commit -m x"],
    ['$GIT commit -m x', '$EDITOR notes.txt'],
    ['$(which git) push', '$(which node) --version'],
    ['git $COMMAND -m x', 'git log $RANGE'],
    ['if true; then git commit -n; fi', 'if true; then git commit -m x; fi'],
    ['while false; do git push --no-verify; done', 'while false; do git push; done'],
    ["alias g='git commit -n'", "alias g='git status'"],
    ["trap 'git push --no-verify' EXIT", "trap 'rm -f x' EXIT"],
    ['echo "unfinished', 'echo "finished"'],
  ],
};

/** Why each refused form must be refused: a parser slip must not pass for a rule. */
const REASONS = {
  'writing to GitHub around gh': /writing to GitHub|around the hooks/,
  'skipping hooks': /--no-verify|skips? the hooks|skip the hooks|skipped hook|alias/,
  'core.hooksPath and the hooks': /core\.hooksPath|\.git|git settings/,
  'commits and pushes around the hooks': /commit-tree|send-pack/,
  'the word list': /setting (CAVE|GIT_CONFIG)|is changed in/,
  'hidden in shell syntax':
    /--no-verify|skips the hooks|cannot (be checked|see)|built from variables|cannot be checked|not closed/,
};

describe('refused forms and their twins', () => {
  for (const [group, pairs] of Object.entries(PAIRS)) {
    test(group, () => {
      for (const [bad, good] of pairs) {
        const { stderr } = assertRefused(bad);
        assert.match(stderr, REASONS[group], bad);
        assertAllowed(good);
      }
    });
  }
});
