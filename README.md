# CI Ping

[![CI](https://github.com/pedroolivy/omarchy-ci-ping/actions/workflows/ci.yml/badge.svg)](https://github.com/pedroolivy/omarchy-ci-ping/actions/workflows/ci.yml)
[![License](https://img.shields.io/github/license/pedroolivy/omarchy-ci-ping)](LICENSE)
[![Release](https://img.shields.io/github/v/release/pedroolivy/omarchy-ci-ping)](https://github.com/pedroolivy/omarchy-ci-ping/releases/latest)
[![Omarchy 4](https://img.shields.io/badge/Omarchy-4-7aa2f7)](https://omarchy.org)
[![Omarchy marketplace](https://img.shields.io/badge/Omarchy_marketplace-listed-9ece6a)](https://plugins.omarchy.org/plugin.html?id=io.github.pedroolivy.ci-ping)
[![Conventional Commits](https://img.shields.io/badge/Conventional_Commits-1.0.0-fe5196?logo=conventionalcommits&logoColor=white)](https://www.conventionalcommits.org)

An [Omarchy](https://omarchy.org) bar widget that pings you on screen when CI
starts, passes or fails on any of your open pull requests.

![The CI Ping panel next to its three pings: CI running, passed and failed](preview.png)

- **Finds your PRs by itself.** The open PRs you authored, up to the 100 most
  recently updated, in every repo and organization your GitHub account can
  see. No repo list to keep.
- **Three pings.** ⏳ CI running, ✅ CI passed, ❌ CI failed. A failure stays on
  screen until you close it; the others go away on their own.
- **Private stays private.** A ping for a private repository never names the
  repository or the pull request; the panel shows which one. Pull request
  links open through a private file, never as a command-line argument. Your
  settings file never holds a repository name.
- **Never repeats.** Each result pings once, even with several monitors, and a
  shell restart does not replay old results.
- **In the bar.** How many PRs you have open, with an hourglass while CI runs
  and a red cross when something failed.
- **One click to the PR.** Click the icon for a list of your PRs, failures
  first, each with the branch it goes into and its CI status. Click a row to
  open exactly that PR.
- **What just landed.** Pull requests merged in the last 24 hours stay at the
  bottom of the panel, with the branch they went into. Hide one with its ×, or
  all of them with Clear.
- **Pin it.** Pin the panel to keep your pull requests on screen while you
  work; it keeps updating. Click Pinned or the bar icon to let it go.
- **Starts with your session.** Once it is in the bar, Omarchy loads it at
  every login. Nothing else to set up.
- **Star it if you like it.** "Star on GitHub" in the panel footer opens this
  project's page, where you decide. It says thanks and goes away for good.
- **Read-only.** CI Ping never acts on your account: every request it makes is
  a read.
- **Quiet when you want.** The bell at the top of the panel turns the pings
  off; the panel keeps tracking everything.

## Requirements

- Omarchy 4
- The GitHub CLI (the `github-cli` package), signed in:

  ```bash
  gh auth login
  ```

That is all. CI Ping uses the login `gh` already has: no token to create.

Some organizations block third-party apps. If PRs from one are missing, an
admin of that organization has to allow the GitHub CLI once.

## Install

```bash
omarchy plugin add https://github.com/pedroolivy/omarchy-ci-ping.git --enable
```

Omarchy asks which part of the bar to put it in, and starts it right away.

## Remove

```bash
omarchy plugin remove io.github.pedroolivy.ci-ping
```

## Usage

| Action | Result |
| --- | --- |
| Left click | Opens the panel with your open PRs and their CI |
| Click a row | Opens that PR in the browser |
| Right click | Asks GitHub again now |

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `notify` | `true` | Show pings on screen (the bell in the panel flips it) |
| `pollSeconds` | `60` | How often to ask GitHub (30 to 900 seconds) |
| `notifyStarted` | `true` | Ping when CI starts, not only when it ends |

## How it works

One GraphQL request through `gh api graphql` per poll returns your open PRs
with the combined check state of each PR's newest commit, the ones merged in
the last 24 hours, your avatar, and whether you starred the project. The
plugin compares it with the previous answer and pings only on a change. A PR
without CI never pings. A ping for a public repository names the repository
and the pull request number. It adds the title unless the title has `<`, `&`,
a backslash or `://`; such a title shows in the panel only. More than three
results in one poll come as a single ping with the counts. When GitHub does
not answer, the plugin waits longer between tries, up to 15 minutes, and goes
back to normal on the next answer.

What leaves your machine:

- that request, through `gh`, every poll;
- your avatar, loaded from `avatars.githubusercontent.com`.

Nothing else.

## Development

```bash
node tests/model.test.mjs
```

## License

MIT
