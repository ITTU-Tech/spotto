# For AI agents and new contributors

Spotto is one Node server and one page, with no packages. Read [README.md](README.md) first, then [docs/HOW-IT-WORKS.md](docs/HOW-IT-WORKS.md).

```
npm start    # http://localhost:8080
npm test     # needs ffmpeg, but no key and no internet
```

| To change | File | Tests |
| --- | --- | --- |
| Which line answers a question | `public/search.js` | `test/questions.mjs`, `test/urgent.test.mjs` |
| The server, the key and the limits | `server.mjs` | `test/app.test.mjs` |
| The 3D figure | `public/skeleton.js` | `test/skeleton.test.mjs` |
| A wrong English line | `data/edits.json`, never `library.json` | `test/app.test.mjs` |

Rules:

- Never add a sign, a hand or a line that is not in the video. If it is missing, show that it is missing.
- `npm run ingest` and a real upload cost credit. Ask first.
- The figure must not turn by itself: its hands would then point another way than the signer's.
- Say "Deaf", and do not claim that a Deaf person has tested this until one has.
