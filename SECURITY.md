# Security

## Report a vulnerability

Report it in private
[with this form](https://github.com/pedroolivy/omarchy-ci-ping/security/advisories/new).
Do not open a public issue for it.

Say what you did, what happened, and which commit you installed. This command
prints the commit:

```bash
git -C ~/.config/omarchy/plugins/io.github.pedroolivy.ci-ping rev-parse --short HEAD
```

## Supported versions

The latest commit on `main` is the only supported version. To get it, update
the plugin and restart the shell. Until the restart, the shell can keep running
the old code.

```bash
omarchy plugin update io.github.pedroolivy.ci-ping
omarchy restart shell
```

## What the plugin can do

CI Ping runs inside the Omarchy shell as your user. Omarchy does not sandbox
plugins. The plugin calls `gh` with the login that `gh` already has, and every
request it makes is a read.
