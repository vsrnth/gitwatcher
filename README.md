# gitwatcher

gitwatcher is a terminal GitHub pull-request monitor. Authenticate with
`gh auth login` (or `GH_TOKEN`) and run `bun run src/index.tsx`.

## Repository allowlist

The `All` feed searches every open PR in repositories accessible to the
authenticated account. It first discovers those repositories through GitHub's
`/user/repos` endpoint, so it never performs a global public search. To narrow
the scope, add up to 16 repositories to the human-editable JSON file at
`$XDG_CONFIG_HOME/gitwatcher/config.json`, or at
`~/.config/gitwatcher/config.json` when `XDG_CONFIG_HOME` is unset:

```json
{
  "repos": [
    "owner/name",
    "another-owner/another-repository"
  ]
}
```

On macOS, `~/Library/Application Support/gitwatcher/config.json` is also read
as a fallback. The allowlist is applied inside every GitHub search query, so
the app never downloads a global result set and filters it locally.
