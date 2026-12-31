# How it works

## What IRIS 5 does

| Job | Model | What happens |
| --- | --- | --- |
| Read the library | IRIS 5 Gaze | [`ingest.mjs`](../ingest.mjs) sends each video once. Gaze returns English lines, each with a start and an end |
| Read a signed question | IRIS 5 Glance | The browser records up to 15 seconds. The server sends it on and returns the English. You check it before the search |
| Read your own video | IRIS 5 Gaze | You draw a box around the signer. The browser records only that part, up to 60 seconds. The server turns it into H.264, the format Gaze accepts |

You can also correct a line on the page. The correction goes to Sign-Speak's feedback address.

## Search

The search is plain code in [`search.js`](../public/search.js), with no AI. The same question always gives the same answer.

- Rare words count more than common ones. Words that mean the same here, such as "kid" and "child", count almost fully.
- A line must cover enough of the question to be called an answer. Below that, the page says "No line answers this directly".
- A question about one food is never answered with a line about another food.
- "My child has a fever" is never answered with a line that only lists fever as a symptom.
- Emergency words, such as choking or a swallowed medicine, show a notice about 911 first.

## The 3D view

1. [`skeleton.py`](../skeleton.py) follows the signer with MediaPipe Holistic and saves 89 points, 15 times a second. This ran once, on our own computer.
2. [`clean.py`](../clean.py) corrects clear mistakes: the same hand counted twice, fingers bent backwards, and single jumps. A gap up to half a second is filled from the points around it. After a longer gap, the figure shows a sleeve without a hand.
3. [`skeleton.js`](../public/skeleton.js) draws the figure on a canvas at the video's own time. It turns only when you turn it, so its hands point the same way as the signer's.

## Our corrections

[`data/library.json`](../data/library.json) keeps exactly what IRIS 5 wrote. [`data/edits.json`](../data/edits.json) lists every line that we left out or corrected, with the reason. The page marks corrected lines, and says where a line was left out.
