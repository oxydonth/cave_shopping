# Privacy check

This repository is public. The check stops personal data and secrets from being committed, pushed or posted by accident. The rules are listed in section 5 of [PLAN.md](PLAN.md) and in [plans/WP-0.md](plans/WP-0.md).

It is a safety net, not a guarantee. A pattern cannot recognise a paraphrase, so read your changes before you commit them.

## Setup

Node 22 or newer and Git are enough; `npm install` is not needed. Finish all of this, and try it, **before the first push**.

1. On GitHub:
   - keep the email address private and switch on "Block command line pushes that expose my email";
   - switch on secret scanning with push protection for the repository.
2. Run `npm run setup`. It installs four hooks for this clone and all its worktrees, and creates an empty word list. Then fill in the list. It stops, and changes nothing, when the name or address Git would commit with is not on the allowlist; it says what to set.
3. Give the online check the same list:

   ```sh
   gh secret set PRIVACY_TERMS < ~/.config/cave_shopping/private-terms.txt
   ```

   Do this again after every change to the list.

Commits carry the alias. Set your Git identity to the alias and the GitHub no-reply address. The hooks refuse any author or committer that is not in `tools/privacy/config.json`.

Every new clone needs `npm run setup` again.

### Try it

```sh
printf 'write to someone@%s\n' not-a-real-domain.de | node tools/privacy/scan.mjs text -
```

This must report `text:1 email`. Then try one word from your own list in the same way, in your own terminal.

## The word list

It lives outside the repository, in `$XDG_CONFIG_HOME/cave_shopping/private-terms.txt`, or under `~/.config` when that variable is not set. **Never copy it into the repository, an issue or a chat.**

```text
# one entry per line, "#" starts a comment
word: <a name, or another word that must never be published>
place: <a town, district or street>
target: <a real daily calorie target>
except: <a longer phrase in which a listed word is harmless>
```

- Upper and lower case, accents and umlaut spellings (`ä`, `ae`, `a`) do not matter. Write umlauts as umlauts in the list.
- Persian and Arabic letter forms and digits are treated as equal.
- Spaces, `-`, `_` and `.` inside an entry may be exchanged or left out. A name of several words is also found across a line break, with comment or list marks in between.
- **List first and last names as separate entries.** A full name alone misses either one on its own.
- **List streets without their "straße" ending**, unless fewer than six characters would remain (see below). `straße`, `strasse` and `str.` at the end of a `place:` count as the same.
- **Entries shorter than six characters match whole words only.** List other forms yourself, such as a genitive with `s` or a Persian word with its ending.
- **A target is found wherever its number is written**, next to a word or not. It passes when it is plainly something else: followed by another unit (`g`, `ml`, `ms`, `€`, `kJ`, ...), part of a date, a version, a port, a longer number or an identifier, or named as a time or a size (`timeoutMs:`, `width=`).
- Without at least one `word:`, `place:` or `target:` every commit is blocked. An unknown line blocks too; the message names its number only.

## Daily use

Commit and push as usual. A blocked commit is fixed, never forced through: `--no-verify` skips the protection, and the online check only raises the alarm after the content is public.

A report names the place and the rule, never the text it found:

```text
privacy: blocked, 2 finding(s)
  docs/notes.md:12 private-place
  file name #3 private-word
```

`file name #3` is the third file checked; its name is hidden because the name itself matches. `git status` shows the files.

| Rule | What to look for |
|---|---|
| `private-word`, `private-place`, `private-target` | An entry of your list |
| `email`, `phone`, `iban`, `postcode`, `coordinates` | Contact, bank and location data |
| `secret` | A key, a token, or an address with a password (a database on this machine passes) |
| `password` | A password written out as a value; use a placeholder or build it at run time |
| `private-host` | An address of a home network or tailnet; write `<name>.<tailnet>.ts.net` or a documentation address |
| `birth-date` | A date beside "born", "geb.", "DOB", "birthday" and the like |
| `home-path` | A home folder with a user name; write `<user>` |
| `session-link` | A link to a Claude chat or session |
| `calorie-target`, `body-data` | A real target, weight, height, age or BMI |
| `file-type`, `image-metadata` | A file that does not belong here, or a picture carrying data |
| `identity` | An author or committer that is not on the allowlist |
| `unreadable` | Something that is not UTF-8, so it cannot be checked |

Other commands:

```sh
node tools/privacy/scan.mjs staged           # what would be committed
node tools/privacy/scan.mjs history HEAD     # everything reachable
node tools/privacy/scan.mjs text notes.txt   # any text, before pasting it somewhere
```

## Merging a pull request

**Never let GitHub's website make a commit:** not the merge, squash or rebase buttons, not "Update branch" or "Commit suggestion", and not the web editor. They write the account's profile name into the commit, and commits carry the alias.

After the owner's OK, merge on the command line, in this checkout, where the alias is set and all hooks run:

```sh
git switch main
git pull --ff-only
git fetch origin
git merge --no-ff origin/<branch>
git push origin main
```

For a pull request from a fork, run `git fetch origin pull/<number>/head` and merge `FETCH_HEAD`. GitHub then marks the pull request as merged.

**If the branch already contains `main`,** there is nothing to merge and nothing to switch. After the owner's OK, push it straight to `main`:

```sh
git push origin <branch>:main
```

This is a fast-forward; Git refuses anything else. A push to `main` checks every commit that `main` does not hold yet, also those the branch already has on GitHub, with the word list as it is now.

A commit by another author, for example from a fork, fails the check. Review it and add an `identity` entry to `exceptions` in `tools/privacy/config.json` before you push. That entry also accepts the address in the commit's author and committer fields. An address in its message needs an `email` entry of its own.

## False alarms

Every false alarm has a way out other than `--no-verify`.

| Case | Way out |
|---|---|
| Invented sample data | `privacy: sample-data` in the first five lines, or `"privacy": "sample-data"` in a JSON file. Switches off `calorie-target`, `body-data` and `birth-date` only |
| One line | `privacy-allow: <rule>` on that line, several rules separated by commas |
| A file without comments, a picture, an old commit | An entry in `exceptions` of `tools/privacy/config.json`: `{ "object": "<full object id>", "rule": "<rule>", "reason": "<why>" }` |
| A harmless phrase holding a listed word or target | `except:` in the word list, with a phrase longer than the word or number. Or write it otherwise: another value, or the unit right after it |
| `secret` | Change the text: write a placeholder such as `<token>` or `${PASSWORD}` |

**A false `private-target` is excused only outside the repository.** A marker or an exception beside the number would tell every reader which number it is. For the same reason, never say in a commit or a comment that a number was changed because of this check. Remember to update the online secret after adding an `except:`.

`privacy-allow` and `config.json` never work for `secret` or the private list. Each use is counted in the output, so that a review sees it. An object id comes from `git rev-parse :path/to/file` for a staged file, or `git rev-parse <commit>` for a commit.

Pictures may be PNG, JPEG or SVG, without EXIF, XMP, IPTC or comments. To allow another binary file type, add its extension to `binaryTypes` in `config.json`.

## Claude Code

`.claude/settings.json` registers a rule that runs before shell commands. It refuses to skip or change the hooks, to make commits or pushes around them, to commit before `npm run setup`, to publish text with `gh` that it cannot read first, to write to GitHub's API with `curl` or `wget`, and to run `git lfs push`. For longer text, Claude writes a file and passes `--body-file`. If the rule itself fails, the command is refused.

A checkout without `tools/privacy/claude-guard.mjs`, such as `main` before this check was merged, refuses every command and says so. Claude cannot get out by itself: in your own terminal, switch to a branch that has the file, or merge that branch there.

It covers shell commands only, not other connected tools that can post. It reads the command, not the scripts that the command runs: it is a guard rail, not a sandbox.

## Online check

`.github/workflows/privacy.yml` runs the tests and scans the whole history, the branch name and the text of a pull request. Its log is public, so it prints only `pass` or `fail`. To find out what failed, run `node tools/privacy/scan.mjs history <commit>` on your machine.

- A missing `PRIVACY_TERMS` secret fails the run.
- Forks and Dependabot get no secrets; the general rules run alone. The same holds for a pull request opened by someone who is not an owner, member or collaborator.
- In a pull request from a fork, the fork's own commits may carry their author's name.

## After a leak

Act in this order.

1. **A secret:** revoke or replace it first. Assume it was read.
2. **Not pushed yet:** remove it from the commit (`git commit --amend`, or `git rebase -i` for an older one). Removing it in a later commit is not enough.
3. **A branch or tag name:** delete it on the remote (`git push origin :name`). Deleting is always allowed.
4. **Pushed content:** a force-push removes nothing. Old commits stay readable by their hash, and pull requests keep their own references. Either ask GitHub Support to remove them, or delete the repository and create it again from a cleaned history. Forks and clones keep their copies.
5. **Pull request or issue text:** edit it, then delete the earlier revision from its edit history.
6. Add the word to your list, update the secret, and, if a rule missed it, add a test with an invented sample and fix the rule.

## Known limits

- A person can use `--no-verify` in their own terminal.
- Text typed into GitHub's website, comments included, is not checked before it is published.
- A commit made on GitHub's website exists before any check sees it.
- Replaced commits can stay readable on GitHub.
- Text inside pictures is not read. Look at a screenshot before you commit it.
- Data that is encoded, split across strings or paraphrased is not recognised.
- Phone numbers without separators are found only after a word such as "Tel", or with `+`.
- A target written in words, shortened (such as "2.3k") or followed by a unit of something else is not found.
- A password that is one plain word is not recognised.
- A push to another branch than `main` checks only what GitHub does not have yet.

## Health-related data in the app

Allergies, excluded foods and the choice for milk ("Lactose-free is fine", "No milk at all") can say something about a person's health. The app treats them so: they are stored only in the household's private database and on its phones, never in this repository, a log, a barcode lookup or an offer request. **Both people of the household can read and change them,** because either may cook or shop; the screen says so before the question. They are part of the household export and its encrypted backups, and "Delete all data" removes them like all other data. The app gives no medical advice.
