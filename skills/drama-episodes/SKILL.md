---
name: drama-episodes
description: Write and render an AI short drama, micro drama or animated series in episodes, with the same characters, look and voices in every episode. Use when someone wants to make a series, an episode, the next episode of a story, a vertical drama, a children's story in parts, or clips with a recurring character. Covers the cast pictures, the shot texts, the price before anything is paid, rendering every shot, retakes, and one finished file per episode.
license: MIT
---

# Drama episodes

You write the story with the person. The script renders it. Between episodes three things carry over by themselves: a picture of each character, a voice for each character, and the last frame of the episode before.

`scripts/episode.mjs` needs Node 20 or newer and no packages. Joining the shots needs ffmpeg. Rendering runs on GenMagic and needs `GENMAGIC_API_KEY` (https://genmagic.co/get-api-key). Everything up to the price works out what will happen without paying for anything.

## The order of work

1. **Agree on the story first.** Who is in it, what it looks like, what happens in this episode, and what the last moment makes people want to know. If the person already has a series, ask for their character pictures and the last frame of their latest episode, and use those.
2. `node scripts/episode.mjs new my-series` makes the folder. Fill in `series.json`: the look, and each character with a name, how they look, and a voice if they speak.
3. `node scripts/episode.mjs cast my-series` says what the pictures cost. With `--yes` it makes them. **Show the pictures and wait for a yes**: every episode follows them, so a face that is not right is cheapest to change now. To redo one, remove its `picture` and run it again.
4. Write `episode-1.json`: one text per shot.
5. `node scripts/episode.mjs price my-series 1`. **Tell the person the price and wait for a yes.** Never add `--yes` on your own.
6. `node scripts/episode.mjs make my-series 1 --yes` renders all shots at once, joins them into `episode-1.mp4` and keeps the last frame.
7. **Look at the episode before you say it is done**, shot by shot, with the list below. Change the words of a shot that is wrong and run `retake my-series 1 3 --yes`. Only that shot is paid again.
8. For the next episode write `episode-2.json` and go back to step 5. It starts from the last frame of episode 1.

If a run is cut off, run `make` again. It picks up the same jobs and pays for nothing twice.

## Writing a shot

A shot is 40 to 80 words of plain text that a camera could film in the time it has. In this order: who is in it, by name, and where; what they do; what they say; what the camera does; what we hear.

- **One action and one camera move in a shot.** Eight seconds hold one exchange of two short lines, about 20 spoken words. More gets cut off or rushed.
- **Name everyone who is in the picture, and nobody else.** Every character's picture goes along with every shot. The script tells the model that a character the shot does not mention is not there.
- **Put spoken words in quotes after the speaker's name:** `Nora leans in and says, "My mother slept there."`
- **Say it when a voice comes from outside the picture:** `A woman's voice from behind the door says softly, "Nora, you came back."` Otherwise someone in the picture will mouth the line.
- **Do not describe faces, hair or clothes again.** The pictures carry them. A second description pulls the character away from the first.
- **Do not ask for text in the picture.** Put titles and captions on afterwards.
- **End on something open.** The last shot is what brings people back: a door that opens, a name nobody should know.
- **Open the next episode in the same place.** Its first shot starts from the last frame, so begin with what happens in that room.

## What to look for in a finished shot

- Is it the same person: face, hair, clothes?
- Do the lips move only for whoever is speaking, and does each one have their own voice?
- Is anybody in the picture who should not be?
- Are all spoken words there, whole and in the right order?
- Does the last shot end where the next episode can begin?

## The two files

`series.json`

```json
{
  "name": "Room 313",
  "look": "Photorealistic vertical drama. A grand old hotel at night, warm lamp light against cold blue rain, slow camera, film grain. No text on screen.",
  "settings": { "model": "alibaba/wan-3.0", "aspect_ratio": "9:16", "resolution": "720p", "seconds": 8 },
  "cast": [
    { "name": "Nora", "looks": "a woman in her late twenties with a short dark bob and a dark green wool coat", "voice": "woman", "picture": "cast/nora.jpg" }
  ],
  "narrator": "storyteller"
}
```

- `picture` is a file in the folder or an https address. Leave it out and `cast` makes it.
- `voice` is one of girl, boy, woman, man, deep, storyteller, grandmother, robot, villain, creature. Give one to everybody who speaks. A shot takes three voices, the narrator included: with a bigger cast it takes those of the characters it names, so name whoever speaks in every shot. Leave `narrator` out when nobody tells the story.
- `settings.model` can be any video model that keeps characters and voices. A name that does not fit is answered with the list of those that do.
- Up to five characters in an episode. Leave out of `cast` whoever is not in it.

`episode-2.json`

```json
{ "shots": ["...", "..."], "starts_from": "none" }
```

- Leave `starts_from` out to start from the last frame of the episode before. Give a picture to start from another moment, such as the last frame of an episode made elsewhere. `"none"` starts fresh.
- An episode can have its own `settings`, for example a longer shot length.

`examples/room-313` holds both files of a finished two-episode drama.

## Limits to be honest about

- A character is kept by a picture and a voice, not by training. Expect a retake now and then: our own two episodes took three across twelve shots.
- Real people need to have agreed before their picture is used. Never make a likeness of someone who has not.
- Mark what you publish as made with AI where the platform asks for it.
