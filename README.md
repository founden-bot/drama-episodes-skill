# Drama episodes: a skill for making an AI series, one episode after another

Your coding assistant writes the episode with you. This skill renders it, with **the same characters, the same look and the same voices as the episode before**, tells you the price first, and hands you one finished file.

Works in Claude Code, Codex, Cursor and any assistant that reads a `SKILL.md`. You can also run the script yourself: it is one file, with no packages.

![Eighteen moments of episode 2 of Room 313: the same woman in a green coat and the same night manager in every shot](docs/episode-2.jpg)

*Room 313, episode 2: six shots, 48 seconds, rendered with the files in [`examples/room-313`](skills/drama-episodes/examples/room-313). It starts on the last frame of [episode 1](docs/episode-1.jpg). The captions were added afterwards. [Watch both episodes with sound](https://genmagic.co/ai-series-generator?utm_source=github&utm_medium=readme&utm_campaign=drama-episodes#short-drama).*

## Install

```bash
npx skills add founden-bot/drama-episodes-skill
```

Then set a key and ask for an episode:

```bash
export GENMAGIC_API_KEY=...   # https://genmagic.co/get-api-key
```

> Make me a vertical drama in episodes. A night nurse keeps getting calls from a room that has been empty for years.

You need Node 20 or newer, and ffmpeg to join the shots. Rendering is paid per second of video from a prepaid balance. The price is worked out from the live price list before anything starts, and a shot that fails costs nothing.

## What carries over between episodes

| | How it is kept |
|---|---|
| Faces, hair, clothes | One picture of each character, sent with every shot |
| Voices | One of ten recorded voices per character. A shot takes up to three: those of the characters it names |
| The look | The same words open every shot |
| The moment | Episode 2 starts from the last frame of episode 1 |

It also deals with three faults that show up as soon as a series has two characters:

- **Someone stands in a shot they are not in.** A model puts whoever it gets a picture of into the scene. Each shot is told that the pictures show what people look like, not who is there.
- **The wrong person's lips move.** A line from a telephone or from behind a door gets mouthed by whoever is in the picture. Each shot is told that such a line is only heard.
- **You pay twice for a run that was cut off.** Every shot has a name of its own, so starting again picks up the same jobs.

## Use it without an assistant

```bash
S=skills/drama-episodes/scripts/episode.mjs

node $S new    my-series             # series.json and episode-1.json to fill in
node $S cast   my-series --yes       # a picture for each character that has none
node $S price  my-series 1           # what episode 1 costs, nothing is started
node $S make   my-series 1 --yes     # my-series/episode-1.mp4
node $S retake my-series 1 3 --yes   # shot 3 again, then joins the episode again
```

Without `--yes`, nothing is ever started.

**You already have a series?** Put your own character pictures in `cast`, give the last frame of your latest episode as `starts_from` in the new episode's file, and go on from there. It does not matter what your earlier episodes were made with.

**Try the example first.** `node $S price skills/drama-episodes/examples/room-313 1` reads the real files of our two episodes and tells you what they would cost today.

## How to write a shot that works

[`SKILL.md`](skills/drama-episodes/SKILL.md) has the whole guide your assistant follows. In short: 40 to 80 words, one action and one camera move, everyone in the picture by name, spoken words in quotes after the speaker, and never describe a face the picture already shows.

## What it does not do

It does not add captions or music, and it does not train a model on your character. A character is kept by a picture and a voice, so look at every shot: our own twelve shots took three retakes.

If you would rather do all this on a page, with captions and a player, [GenMagic's series maker](https://genmagic.co/ai-series-generator?utm_source=github&utm_medium=readme&utm_campaign=drama-episodes) does the same in the browser and can read the characters out of an episode you already have.

## Licence

MIT. Made by [GenMagic](https://genmagic.co?utm_source=github&utm_medium=readme&utm_campaign=drama-episodes), which also does the rendering. Questions: hello@genmagic.co
