# Spotto

![Spotto, a 3D tarsier with very big eyes, looking over a ledge beside its name](docs/images/hero.jpg)

**Spotto finds the answer inside a sign language video.** It is made for Deaf parents who use American Sign Language (ASL). You sign or type a question, and a health video opens at the second where the answer is signed, even when the video has no captions.

**Try it now: [spotto-88575947316.us-east1.run.app](https://spotto-88575947316.us-east1.run.app)** (nothing to install, no account)

**Watch the film (2:03, with captions):**

[![Watch the Spotto film on YouTube: Spotto, a 3D tarsier, beside the words Ask it in ASL](docs/images/video.jpg)](https://youtu.be/MaG0rFtWy6Q)

[![Tests](https://github.com/ITTU-Tech/spotto/actions/workflows/tests.yml/badge.svg)](https://github.com/ITTU-Tech/spotto/actions/workflows/tests.yml)

Made for the IRIS 5 Hackathon by [Sign-Speak](https://www.sign-speak.com/hackathon), started 31 December 2026. IRIS 5 is Sign-Speak's AI that turns signing into English.

[How it works](docs/HOW-IT-WORKS.md) · [How right is it?](docs/RESULTS.md) · [Security](docs/security.md) · [For AI agents](AGENTS.md)

## Why

Good advice exists in ASL, from the CDC and the USDA. But it sits somewhere inside videos of three to five minutes. ASL has no standard written form, so a video without captions has no text to search, and you have to look through all of it.

In a small study, 32 Deaf students looked for answers on health websites with ASL videos. Some gave up after a few minutes. They wanted a search box, and an index for when they could not spell a condition ([study, 2014](https://pmc.ncbi.nlm.nih.gov/articles/PMC4607054/)). If you can sign the question, you do not need the spelling.

## The idea in one example

Your child is upset by what is on TV. You ask: **Should kids watch the news?**

![The CDC video opened at the answer, with the matching lines beside it](docs/images/answer.jpg)

**1. See the answer.** A CDC video opens at 2:48, where Amy E. Peterson, a Certified Deaf Interpreter, signs it. The video has no captions: IRIS 5 read the signing, and Spotto searches those lines. The answer stays in ASL.

**2. See it in 3D.** Press **3D view**. A simple figure copies the signer's arms and hands, and you can turn it to see a sign from the side.

![The real signer and the 3D figure making the same sign](docs/images/3d.jpg)

No sign is made up: the movement is measured from the video, and only gaps of up to half a second are filled in. The real signer stays beside the figure, because the figure can miss a finger and its face is only simple.

**3. Know when there is no answer.** Ask how long to cook chicken, and Spotto says "No exact answer". It never shows the temperature for ground beef, because that would be wrong for chicken.

| | |
| --- | --- |
| ![A question without an exact answer](docs/images/none.jpg) | ![Adding a video: a box around a small signer in the corner](docs/images/add.jpg) |
| **It says so** when no line answers the question. Emergency words, such as "choking", show how to reach 911 first | **Add your own video.** Draw a box around the signer, even a small one in a corner. Only that part is read, up to 60 seconds |

**What it is not:** it is not medical advice, and it is not a translator you can trust blindly. The English is automatic and can be wrong. No Deaf person has tested Spotto yet; that is our next step.

## Try it in two minutes

On [the live site](https://spotto-88575947316.us-east1.run.app):

1. Search **Should kids watch the news?** The video opens at 2:48.
2. Press **3D view**, then drag the figure to turn it.
3. Search **How long should I cook chicken?** Spotto says that no line answers it.
4. Press **Sign it** and sign a question. You check the English, then search. This takes about 15 to 18 seconds.
5. Press **Half** to slow the signing down, or **Copy link** to share that moment.

## For the judges

| Criterion | Where to look |
| --- | --- |
| Impact on the Deaf community | The answer stays in ASL, from a real signer, in videos that had [no text to search](#why). Limits are [said openly](docs/RESULTS.md) |
| Technical | IRIS 5 does [three jobs](docs/HOW-IT-WORKS.md#what-iris-5-does): it reads the library, a signed question and your own video. Lines are checked and corrected, and the key stays on the server |
| Innovation | IRIS 5's output is used as an index, not as a transcript: the result is the signer at the right second. You can ask in ASL, and turn the signer in 3D |
| Accessibility and use | Works at phone size and with the keyboard. Sound is never needed, and no button covers the signing |

## Does it hold up?

| Check | Result |
| --- | --- |
| IRIS 5's lines against the captions of the USDA videos | 59 lines: **30 right, 22 partly right, 7 wrong**. We left out or corrected all 7 wrong ones |
| A question signed by Sign-Speak's avatar, played into the live site's camera | Read exactly in 2 of 3 tests. In the third, most of the hand movement was missing from the recording, and it read "How do you make this?" |
| A 13-second video with a small signer in the corner, on the live site | Two correct lines (one test) |
| Our 30 test questions | 28 give what we expect. We improved the search with these same questions |
| The 3D figure's hands, measured again from mirrored pictures | The palm faced the wrong way in 9 of 818 hands |
| [Automatic tests](test) | 24, all pass |
| A Deaf person | Not yet |

**Known limits:** there are only eight videos, so many questions have no answer. The five CDC videos have no captions to check the lines against. In the campylobacter video, the figure's left hand is missing about half the time. A real person signing to the camera has not been tested. [All results](docs/RESULTS.md).

## Run it yourself

You need [Node](https://nodejs.org) 22 or newer. There are no packages to install.

```
npm start
```

Open http://localhost:8080. Searching and the 3D view work without a key. To sign a question or add a video, copy `.env.example` to `.env` and put in your own [Sign-Speak](https://docs.sign-speak.com) key. Adding a video also needs [ffmpeg](https://ffmpeg.org).

To run the tests: `npm test` (one of them needs ffmpeg)

## How it is built

```mermaid
flowchart LR
  V[8 public ASL videos] --> G[IRIS 5 Gaze] --> C{{Our check and corrections}} --> L[(English lines<br/>with times)]
  Q([You sign]) --> S[Spotto's server] --> I[IRIS 5 Glance] --> E[English question]
  T([You type]) --> E
  E --> F{{Search<br/>plain code}}
  L --> F
  F --> A[The video at<br/>the right second]
  V --> M[MediaPipe] --> D[3D figure] --> A
```

| Folder | What is in it |
| --- | --- |
| [`public/`](public) | The page. [`search.js`](public/search.js) finds the moment, [`skeleton.js`](public/skeleton.js) draws the 3D figure, [`add.js`](public/add.js) adds your own video |
| [`server.mjs`](server.mjs) | The small server that keeps the key and the daily limits |
| [`data/`](data) | What IRIS 5 wrote, and our list of corrections with the reasons |
| [`test/`](test) | The tests and the 30 questions |
| [`docs/`](docs) | How it works, the results and the security check |

## Licence and credits

The code is under the [MIT licence](LICENSE). It does not cover the videos: those are works of the US government (CDC and USDA Food Safety and Inspection Service), in the public domain, from [Wikimedia Commons](https://commons.wikimedia.org). Each source is in [`data/sources.json`](data/sources.json). The CDC and the USDA do not endorse Spotto.

The signing is read by IRIS 5 from [Sign-Speak](https://www.sign-speak.com). The hands are measured with [MediaPipe](https://ai.google.dev/edge/mediapipe) (Apache-2.0). The font is [Nunito Sans](public/font/LICENSE.txt) (Open Font License). The tarsier is our own design, made in Blender. The code was written with Claude Code.
