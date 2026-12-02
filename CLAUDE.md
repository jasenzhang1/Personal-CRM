# Working on this repo

- Always work on `main`, and commit and push every change straight to `main` as soon as it's made, without asking. Never use another branch (not even a session branch). Small commits are fine.
- The app's data is never stored in this repo (it is public via GitHub Pages). It lives in the owner's private data repo through the in-app GitHub sync (`src/lib/cloud.ts`, `src/sync/github.ts`).
- Before pushing: `npm run typecheck && npm test`.
