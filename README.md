# Form Coach

A coaching aid that watches a beginner exercise, counts reps, and gives one short correction at a time. It is not a medical device, and it does not diagnose or treat anything.

Video stays on the device. The same body positions always produce the same cues, so a bad call can be replayed in tests.

## Run

```bash
npm install
npm test
npm run dev
```

Open the local site. **Form miss** on Squat plays a shallow set and asks you to go deeper. **Good set** plays a clean one. **Practice** uses your camera. The pose model downloads the first time you allow the camera. Sample sets need neither.

## What is in this repo

- `packages/form-engine` — smoothing, joint angles, the rep counter, the rules, and the "one cue at a time" limit. No React, no camera. It can run in tests, in the browser, and later in a phone app.
- `packages/exercise-configs` — squat, push-up, hip hinge, forward lunge, overhead press, and plank. An exercise is data. Thresholds are a first pass until a coach signs them off.
- `apps/web` — the coach you can use now: camera, skeleton, spoken cues, a short adult check, and history stored in this browser.

## What comes next

The full product is a phone app, a small backend, and models trained on real gym video. This slice proves the rules and the live loop.

1. Engine and web coach. Done.
2. Record real sets with a coach. Replace the stick-figure samples. Tune thresholds from those labels. Safety cues do not ship on a guess.
3. A React Native app that reuses this engine, with SQLite on the phone. Move the camera pipeline to native code only if the web loop cannot hold a steady frame rate on a mid-range phone.
4. Accounts, sync, and signed updates for thresholds and cue text.
5. Opt-in clips and trainer labels, then small on-device models. A serious cue still has to agree with the rules.
6. A closed beta, then a store release that says plainly this is not a medical device.

New exercises should be new config, not a new app release, once the thresholds are earned from real video.
