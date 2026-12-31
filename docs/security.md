# Security and privacy

What could go wrong, what stops it, and what is still open. Checked on 1 January 2027.

| Risk | What stops it | Where |
| --- | --- | --- |
| The Sign-Speak key leaks | It stays on the server, in Google Secret Manager. The page never gets it | `server.mjs`, `deploy.sh` |
| Someone spends our credit | Each day: 40 signed questions and 10 added videos for everyone, 10 questions and 3 videos for one visitor. The counter starts again when the server sleeps, so the credit itself is the last limit | `server.mjs` |
| A harmful video file | Only WebM and MP4, with limits on size, picture and time. ffmpeg may read only that one file | `convert.mjs` |
| Text runs as code | Text is written to the page as text, and a content security policy blocks other sites' scripts | `app.js`, `server.mjs` |
| Someone reads other files on the server | Only files inside `public/` are sent | `server.mjs` |

## Your recordings

- A signed question goes to Sign-Speak to be read. Spotto does not keep it.
- From your own video, only the part inside your box leaves your device. Spotto deletes its copy after converting it. The lines are gone when you close the page.
- Sign-Speak has its own rules for what it receives. We did not check how long it keeps recordings.

## Still open

- There is no sign-in, and the limits count by internet address. Several people behind one address share a limit.
- This is our own check. No outside person has reviewed it.
