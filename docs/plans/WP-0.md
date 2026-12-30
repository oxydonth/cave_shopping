# WP0: Privacy gate

Goal: personal data and secrets cannot be committed, pushed or posted by accident. See section 5 of [PLAN.md](../PLAN.md). Revised after one independent review.

## Design rules

- Plain Node 22 ES modules, **no dependencies**, so the check works before `npm install`.
- One scanner, used by every hook and by the online check.
- **Fails closed:** missing Node, scanner or word list, an unreadable file or an internal error all block.
- **Never prints a match**, not even in part. That includes paths, commit subjects and stack traces that contain one.
- Every false alarm has a legitimate way out, so nobody needs `--no-verify`.
- Test samples are invented and assembled at runtime, so the test files pass the scan themselves.

## Files

| Path | Job |
|---|---|
| `tools/privacy/scan.mjs` | Command line: `staged`, `message <file>`, `push`, `history <commit>`, `text <file or ->`, `event` |
| `tools/privacy/rules.mjs` | General rules, pure functions |
| `tools/privacy/terms.mjs` | Loads and matches the private word list |
| `tools/privacy/config.json` | Reviewed public allowlist: author names, addresses, file types, and exceptions for old objects |
| `tools/privacy/claude-guard.mjs` | Claude Code rule, runs before shell commands |
| `tools/privacy/setup.mjs` | One-time setup, `npm run setup` |
| `tools/privacy/test/*.test.mjs` | `node --test` |
| `.claude/settings.json` | Registers the Claude Code rule |
| `.github/workflows/privacy.yml` | Online check |
| `docs/PRIVACY.md` | Setup, daily use, what to do after a leak |
| `package.json`, `.gitignore` | Scripts; ignores for `.env*`, receipts, exports |

**Hook installation.** Setup first checks that Git would commit with a name and address from the allowlist, and stops without changing or printing anything foreign if not. It writes small executable stubs for `pre-commit`, `pre-merge-commit`, `commit-msg` and `pre-push` into the shared `<git-common-dir>/hooks` and points the repository's `core.hooksPath` there with an absolute path. Hooks kept inside the checkout would silently vanish on older branches and in other worktrees. A stub blocks when the current checkout has no scanner. Setup refuses to overwrite a foreign hook.

## Private word list

- Location: `$XDG_CONFIG_HOME/cave_shopping/private-terms.txt`, falling back to `~/.config`. `CAVE_PRIVACY_TERMS_FILE` overrides it, for tests. A path inside the repository is refused.
- One entry per line: `word: …`, `place: …`, `target: <number>` or `except: <phrase>`. `#` starts a comment. First and last names are entries of their own; a street is listed without its "straße" ending unless fewer than six characters would remain.
- `except:` names a longer phrase in which a listed word or target is harmless, such as an institute that shares someone's first name. Exceptions live here and never in the repository, where they would show strangers what to look for.
- Setup creates the file with mode 600 and only comments inside. A list without entries counts as missing and blocks. An unknown line blocks and reports its line number only.
- Online, the same text comes from the secret `PRIVACY_TERMS`.

**Matching words and places.** Text and entry are both normalised: Unicode NFKC, lower case, accents removed, `ß` to `ss`, Arabic Yeh/Kaf to Persian, zero-width characters and vowel marks removed. Umlauts are compared as `ä`, `ae` and `a`. Space, `-`, `_` and `.` inside an entry are interchangeable or absent. An entry of several words also matches across a line break with comment or list marks in between. `straße`, `strasse` and `str.` at the end of a `place:` are the same. Entries match as whole tokens; camelCase, digits and underscores also split tokens. Entries of six or more characters also match inside longer words. `integrity` values in `package-lock.json` are skipped, because short names occur in them by chance.

**Matching targets.** A listed number counts **wherever it is written**, with or without a calorie word: in a table, a list, CSV, JSON, SQL or a test. Written plain, with a thousands separator or in Persian or Arabic digits. Written with its unit of energy it never passes. Otherwise it passes only when it is plainly something else: followed by another unit (g, ml, ms, s, KB, €, %, kJ, ...), part of a date (for numbers that can be years), a version, a port after a real host, a longer number or an identifier, or named as a time or a size (`timeoutMs:`, `width=`). The trade-off favours catching: a round number that is also an ordinary count raises a false alarm. Its ways out are an `except:` phrase or writing it otherwise, never a marker or an exception in the repository, which would show which number is meant. The general rule `calorie-target` stays narrow, so that a food app can talk about energy.

## General rules

| Rule | Blocks | Must let through |
|---|---|---|
| `email` | Any address | GitHub no-reply addresses, `noreply@github.com`, `support@github.com` (Dependabot's sign-off), `noreply@anthropic.com`, reserved example domains, `git@<host>:` remotes, names like `icon@2x.png` or `react@next.beta` |
| `phone` | International format, or a German number with area code and separators | Dates, versions, DOIs |
| `iban` | Any IBAN with a valid checksum | |
| `postcode` | Five digits after `D-` or `PLZ`, or directly after a street and house number | "25000 Angebote" (the real town is covered by `place:`) |
| `coordinates` | A pair with a latitude/longitude key or in a map link | SVG path data |
| `secret` | Private keys, Supabase secret keys, database addresses with a password, session and access tokens | Database addresses on a loopback host |
| `password` | A password assigned as a value, also in `.env` and YAML lines and after `--password`; `pass` and `psk` with a value that looks like one | Placeholders, variables, labels, a single plain word, values put together at run time |
| `private-host` | Private IPv4 ranges and 100.64/10; names under `.ts.net`, `.fritz.box`, `.local`, `.lan`, `.home.arpa` | Loopback, `0.0.0.0`, documentation ranges, the ranges themselves, a bare suffix, `<name>.<tailnet>.ts.net`, `settings.local.json` |
| `birth-date` | A date after born, geboren, geb., DOB, birthday, Geburtstag, تولد | A year alone |
| `home-path` | Linux, macOS and Windows home folders with a user name | `/home/runner`, placeholders such as `<user>` |
| `session-link` | Links to Claude chats and sessions | |
| `calorie-target` | A daily target with a plausible number | Files marked as sample data, the kilocalorie twin of a kilojoule value, as on a food label |
| `body-data` | A person or body word together with a number in kg, cm or years, BMI with a number, rows of a table with a weight or height column or row header, a start or goal weight field, `weight:` and `height:` together | `height="24"`, `max-age=3600`, `font-weight: 600`, "500 g", net, drained and other product weights; files marked as sample data, BMI limits of medicine ("below BMI 18.5", "BMI 20 or more") on a line that speaks of nobody |
| `file-type` | `.env*`, receipts, exports (also files named `cave-shopping-*` or containing `"kind": "cave_shopping/`), PDFs, archives, office files, databases, unknown binary files, Git LFS pointers (their content never passes the hooks), files over 2 MB, image types other than PNG, JPEG and SVG | Types in `config.json` |
| `image-metadata` | JPEG or PNG carrying EXIF, XMP, IPTC or text comments | Clean images |

**Sample marker:** `privacy: sample-data` in the first five lines, or the JSON key `"privacy": "sample-data"`. It switches off `calorie-target`, `body-data` and `birth-date` only, never the private list.

**Single false alarms:** a line can carry `privacy-allow: <rule>`. Formats without comments, and false alarms in old commits, use an entry "object id + rule" in `config.json`. Neither works for `secret` or the private list. An `identity` exception also covers the `email` finding in the author and committer fields of that object. Every use is counted in the output so that reviews see it.

Other known key formats are left to GitHub's own push protection, which blocks before anything is public.

## Where it runs

1. **pre-commit** reads the staged version of each added, changed or renamed file, not the working copy: whole content, path and symlink target. It also checks the author and committer Git is about to use against the allowlist.
2. **commit-msg** scans the message and its trailers, after removing comment lines and everything below the scissors line, which holds the diff with `commit -v`.
3. **pre-push** reads the refs from standard input. For each commit the remote does not have, it scans message, author, committer, every changed path and every added or changed blob, using `--root` and `-m` so that first commits and merges are included. This is the only check for rebases, where pre-commit does not run. Clean merges skip it too, so `pre-merge-commit` runs the same check. A push to `main` checks every commit `main` does not hold yet, also those another branch already has on the remote. It also scans branch and tag names, tag messages and tags that point straight at a file. Deleting a remote branch is always allowed, since that is how a leaked name is cleaned up.
4. **Claude Code rule**, registered with `"onFailure": "block"`; it also catches its own errors and exits with code 2. It works on parsed arguments, so a commit message may mention `--no-verify`. It refuses:
   - skipping hooks: `--no-verify`, `git commit -n` also in combined flags, changes to `core.hooksPath`, `commit-tree`, setting `CAVE_PRIVACY_TERMS_FILE`;
   - `git commit` and `git push` when the hooks are not installed, as in a fresh clone;
   - `gh` publishing commands whose text it cannot see (variables, command substitution, standard input). Allowed are literal text and an existing `--body-file`, which are scanned first;
   - writing `gh api` calls and `gh pr merge`, which create commits without hooks;
   - `curl` and `wget` calls that write to GitHub's API, and `git lfs push`, which sends files around the hooks.

   A checkout without the guard, such as `main` before the first merge, refuses every command with one line saying why and how to get out.
5. **Online**, on pushes, on pull requests (`opened`, `synchronize`, `reopened`, `edited`) and as `workflow_call`, so that WP1 deploys only after it passes: runs the tests, then scans the whole history from the branch's own head commit, plus the pull request's title, body and branch name. Uses `fetch-depth: 0` and fails on a shallow clone. It prints only `pass` or `fail`. A missing secret fails, except on forks and Dependabot, which run the general rules only. Read-only permissions, actions pinned to a commit hash, event text never placed in shell code. **The secret is never used on events a stranger can trigger**, such as issue comments; pass or fail would let them guess listed words.

Local reports show `path:line rule`. If the path itself matches, they show `file name #n` instead.

## Tests

- Every general rule: at least two samples that must be blocked, and every example in the "must let through" column.
- **Every blocked case checks the exact rule and location, and has a twin that differs only in the planted value and must pass.** Otherwise a crash or a missing word list would look like success.
- Tests use an invented word list, never the real one.
- Word list: umlaut spellings, Persian and Arabic letter forms, separators, camelCase, a short name inside an unrelated word (must pass), `except:` phrases, all number formats, a number tied to `kJ` (must pass).
- End to end in temporary repositories with real hooks and a bare remote: staged version differs from the working copy; leak added then removed; leak in a merge commit, first commit, branch name, author name, path, pure rename and tag; missing word list; file names with spaces and line breaks; branch from before WP0; second worktree; deleting a remote branch; `commit -v` that removes a leak.
- Claude Code rule: each refused form and a harmless near-twin; a guard that crashes still blocks.
- Output: for every blocked case, the finding is reported and neither output stream contains the planted value.
- A normal commit with the Claude co-author line passes, and so does a real `package-lock.json` with 500 packages.
- The repository's own files and history pass.

## Known limits

- A person can still use `--no-verify` in their own terminal. The online check raises the alarm afterwards.
- Text typed into GitHub's website, comments included, is not checked before it is published.
- The Claude Code rule covers shell commands, not other connected tools that can post.
- **Merging or editing on GitHub's website writes the account's profile name into the commit.** So its merge buttons and web editor are not used: after the owner's OK a pull request is merged on the command line, where the alias is set and the hooks run, and `main` is pushed. A branch that already contains `main` is not checked out for this: `git push origin <branch>:main` is a fast-forward. The online check fails on any other name.
- **A force-push does not remove anything.** Old commits stay readable by their hash. `PRIVACY.md` explains the real options after a leak: recreate the repository or ask GitHub Support.
- A pattern cannot recognise a paraphrase. Reviews cover that.

## Setup steps for the owner

1. GitHub: private email, push blocking for emails, secret scanning with push protection.
2. `npm run setup`, then fill in the word list.
3. `gh secret set PRIVACY_TERMS` from that file.

The owner decided on 2026-12-30 to keep the repository and the account's settings as they are.

Steps 1 to 3 are finished, and the scan has been tried on planted samples, **before the first push**. Nothing else is committed or pushed until then.
