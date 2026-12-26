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

The latest commit on `main` is the only supported version. To get it, run:

```bash
omarchy plugin update io.github.pedroolivy.ci-ping
```

## What the plugin can do

CI Ping runs inside the Omarchy shell as your user. Omarchy does not sandbox
plugins. The plugin calls `gh` with the login that `gh` already has, and every
request it makes is a read.
