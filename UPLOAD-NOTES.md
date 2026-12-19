# Nerd update: upload these four files, then delete two

Upload each file below to the repo root, replacing the existing one:
`https://github.com/yashjind85699-coder/laadle`

- index.html
- app.js
- styles.css
- sw.js

Then delete these two files from the repo (they are no longer referenced, and while they
sit there anyone with the URL can open them):

- assets/portrait.jpg
- assets/portrait.webp

The service worker cache name is now `nerd-v65`, so a hard reload picks the new build up.

Old backups still import: every new field has a default, and nothing that was already
saved is dropped.
