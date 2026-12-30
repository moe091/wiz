# Sounds

One file per sound, called after its name in `src/audio/sounds.ts`: `parry.wav`.

- `generated/` is written by `npm run sounds` (recipes in `scripts/make-sounds.mjs`). Don't edit these files by hand.
- `recorded/` is for real recordings. A file here **replaces** the generated one of the same name, with no change to any code. Allowed: wav, mp3, ogg, m4a, webm.

Several takes of the same sound, one picked at random each time: `parry-1.mp3`, `parry-2.mp3`, and so on.

Good to know:

- Make all files about equally loud. How loud each is in the game (`gain`), how much its pitch varies and how many may play at once is set in `src/audio/sounds.ts`.
- Mono is best: the game puts sounds left or right by itself.
- No silence at the beginning, or the sound seems late.
- `levitate` and `torrent` are repeated without a gap, so their end has to run into their beginning. Use wav or ogg for those: mp3 adds a short silence.

## Where recordings come from

This repository is public, so whatever is in it is handed out to everybody. Only add files whose licence allows that: CC0 is safe. Not allowed, for example: bundles that are free to use in a game but not to pass on as files. List every recording:

| File | From | Licence |
|---|---|---|
