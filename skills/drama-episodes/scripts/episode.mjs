#!/usr/bin/env node
/**
 * Renders the episodes of a story with the same characters, look and voices in every one.
 *
 *   node episode.mjs new   my-series                      a folder with series.json and episode-1.json to fill in
 *   node episode.mjs cast  my-series                      a picture for each character that has none yet
 *   node episode.mjs price my-series 1                    what episode 1 will cost, nothing is started
 *   node episode.mjs make  my-series 1 --yes              renders it, joins it, keeps its last frame for episode 2
 *   node episode.mjs retake my-series 1 3 --yes           renders shot 3 again and joins the episode again
 *
 * Node 20 or newer, no packages. Joining and the last frame need ffmpeg on your PATH (or FFMPEG=/path/to/ffmpeg).
 * The key is read from GENMAGIC_API_KEY: https://genmagic.co/get-api-key
 *
 * An episode that was started is never started twice: its jobs are kept in episode-N/jobs.json, and running "make"
 * again picks them up where they stand. A shot that fails costs nothing.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const API = process.env.GENMAGIC_API_URL || "https://genmagic.co/api/v1";
const FFMPEG = process.env.FFMPEG || "ffmpeg";
const PICTURE_MODEL = "google/gemini-nano-banana-2.1";
export const VOICES = ["girl", "boy", "woman", "man", "deep", "storyteller", "grandmother", "robot", "villain", "creature"];
const MAX_VOICES = 3;
const MAX_CAST = 5;

class Stop extends Error {}
const stop = (text) => { throw new Stop(text); };
const readJson = (file) => {
  if (!existsSync(file)) stop(`${file} is not there yet.`);
  try { return JSON.parse(readFileSync(file, "utf8")); } catch (e) { return stop(`${file} is not valid JSON: ${e.message}`); }
};
const saveJson = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
const money = (usd) => `$${usd.toFixed(2)}`;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const paragraphs = (...parts) => parts.map((p) => (p || "").trim()).filter(Boolean).join("\n\n");

// ---------------------------------------------------------------------------------------------------------------------
// What each shot is told

/** Who is in the pictures, and that a picture shows a look and not a presence: a model puts whoever it is given into
 *  the shot unless it is told otherwise. */
export function castLines(cast) {
  if (!cast.length) return "";
  const who = cast.map((c, i) => `Image ${i + 1} is ${c.name}.`).join(" ");
  return `${who} Keep every face, hairstyle, outfit and colour exactly as in ${cast.length === 1 ? "that image" : "those images"}. The images show what each one looks like, not who is here: anyone this shot does not mention is not in it.`;
}

const words = (text) => ` ${String(text).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;

/** The shot names them: the whole name, or its last word ("Hale" for Mr. Hale). */
function isNamed(name, text) {
  const said = words(text), whole = words(name), last = whole.trim().split(" ").pop();
  return whole.trim() !== "" && (said.includes(whole) || (last.length > 2 && said.includes(` ${last} `)));
}

/** Whose voices go with a shot when more characters have one than a shot takes: those it names, then those named last
 *  before it, then the order of series.json. `unheard` is whoever it names beyond that. */
export function voicesFor(series, shots, index) {
  const voiced = (series.cast ?? []).filter((c) => c.voice);
  const room = MAX_VOICES - (series.narrator ? 1 : 0);
  const since = (c) => { for (let i = index; i >= 0; i--) if (isNamed(c.name, shots[i])) return index - i; return shots.length; };
  const kept = new Set(voiced.length <= room ? voiced : voiced.map((c, i) => ({ c, i, since: since(c) })).sort((a, b) => a.since - b.since || a.i - b.i).slice(0, room).map((x) => x.c));
  return {
    voices: [...voiced.filter((c) => kept.has(c)).map((c) => ({ voice: c.voice, who: c.name })), ...(series.narrator ? [{ voice: series.narrator, who: null }] : [])],
    unheard: voiced.filter((c) => !kept.has(c) && isNamed(c.name, shots[index])).map((c) => c.name),
  };
}

const VOICE_RULE =
  "Each of them has exactly that voice, and nobody else does. The recordings give the voice only: never repeat their words. Nobody speaks unless this shot says so. When this shot says a line comes from someone who is not in the picture, such as over a telephone or through a door, it is only heard, in a voice of its own: the lips of everyone in the picture stay closed and still.";

export function voiceLines(voices) {
  if (!voices.length) return "";
  const lines = voices.map(({ who }, i) =>
    who === null
      ? `Audio ${i + 1} is the narrator's voice, heard over the picture and never coming from anyone in it.`
      : `Audio ${i + 1} is the voice of ${who}.`);
  return `${lines.join(" ")} ${VOICE_RULE}`;
}

/** Every shot of an episode as it is sent: its words, its pictures and its voices. */
export function shotsOf(series, episode, startFrame) {
  const cast = series.cast ?? [];
  const pictures = cast.map((c) => c.picture);
  const n = cast.length + 1;
  return episode.shots.map((text, i) => {
    const { voices } = voicesFor(series, episode.shots, i);
    const frame = !startFrame ? "" : i === 0
      ? `Image ${n} is the last frame of the episode before this one. Start from that moment and that place.`
      : `Image ${n} is a frame of the episode before this one. Anyone and anything from it that is in this shot looks exactly the same here.`;
    const references = [...pictures, ...(startFrame ? [startFrame] : [])];
    const spoken = references.length && voices.length;
    return {
      prompt: paragraphs(series.look, castLines(cast), spoken ? voiceLines(voices) : "", frame, text),
      ...(references.length ? { references } : {}),
      ...(spoken ? { voices: voices.map((v) => v.voice) } : {}),
    };
  });
}

/** What is wrong with the two files, in words, before anything is paid for. */
export function problemsOf(series, episode) {
  const found = [];
  const cast = series.cast ?? [];
  if (!series.look?.trim()) found.push('series.json has no "look": the words that describe the style of every shot.');
  if (cast.length > MAX_CAST) found.push(`series.json has ${cast.length} characters, and a shot can follow ${MAX_CAST}. Leave out whoever is not in this episode.`);
  for (const c of cast) {
    if (!c.name?.trim()) found.push("A character in series.json has no name.");
    if (!c.picture) found.push(`${c.name || "A character"} has no picture yet. Run "cast" to make it, or put a file or an https address in "picture".`);
    if (c.voice && !VOICES.includes(c.voice)) found.push(`${c.name}: "${c.voice}" is not a voice. Choose one of ${VOICES.join(", ")}.`);
  }
  if (series.narrator && !VOICES.includes(series.narrator)) found.push(`narrator: "${series.narrator}" is not a voice. Choose one of ${VOICES.join(", ")}.`);
  if (!Array.isArray(episode.shots) || !episode.shots.length) found.push('The episode has no "shots".');
  else episode.shots.forEach((s, i) => { if (typeof s !== "string" || !s.trim()) found.push(`Shot ${i + 1} is empty.`); });
  return found;
}

// ---------------------------------------------------------------------------------------------------------------------
// Talking to the API

async function api(path, { method = "GET", body, once } = {}) {
  const key = process.env.GENMAGIC_API_KEY;
  if (!key) stop("Set GENMAGIC_API_KEY first. You get one at https://genmagic.co/get-api-key");
  for (let attempt = 0; ; attempt += 1) {
    let res;
    try {
      res = await fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...(once ? { "Idempotency-Key": once } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(180_000),
      });
    } catch (e) {
      if (attempt >= 4) stop(`GenMagic could not be reached: ${e.message}`);
      await wait(2000 * 2 ** attempt);
      continue;
    }
    const answer = await res.json().catch(() => ({}));
    if (res.ok) return answer;
    if ((res.status === 429 || res.status >= 500) && attempt < 4) {
      await wait(Number(res.headers.get("retry-after")) * 1000 || 2000 * 2 ** attempt);
      continue;
    }
    const error = answer.error ?? {};
    const text = typeof error === "string" ? error : error.message || `GenMagic answered ${res.status}.`;
    const pay = answer.pay_url || error.pay_url;
    return stop(pay ? `${text}\nAdd credit: ${pay}` : text);
  }
}

/** A file on disk travels inside the request; an https address travels as it is. */
function picture(folder, value) {
  if (/^(https:|data:image\/)/.test(value)) return value;
  const file = resolve(folder, value);
  if (!existsSync(file)) stop(`The picture ${value} is not there.`);
  const bytes = readFileSync(file);
  if (bytes.length > 3_000_000) stop(`The picture ${value} is ${(bytes.length / 1e6).toFixed(1)} MB. Save it under 3 MB, for example as a JPEG of 1024 pixels wide.`);
  const type = { ".png": "png", ".webp": "webp" }[extname(file).toLowerCase()] ?? "jpeg";
  return `data:image/${type};base64,${bytes.toString("base64")}`;
}

async function model(id, category) {
  const { data } = await api(`/models?category=${category}`);
  const found = data.find((m) => m.id === id);
  if (!found) {
    const fit = data.filter((m) => m.capabilities?.references && m.capabilities?.character_voices).map((m) => m.id);
    stop(`${id} is not available. ${category === "video" ? `These keep characters and voices: ${fit.join(", ")}` : ""}`);
  }
  return found;
}

const rateAt = (table, resolution) => (typeof table === "number" ? table : table?.[resolution]);

/** The price of one shot, from the live price list. */
export function shotPrice(pricing, { resolution, seconds, pictures }) {
  const v = pricing.video;
  const rate = (pictures ? rateAt(v.reference_to_video_usd_per_second, resolution) : undefined)
    ?? rateAt(v.usd_per_second_with_audio, resolution) ?? rateAt(v.usd_per_second, resolution);
  if (!rate) return null;
  return rate * seconds + (v.image_input_usd ?? 0) * pictures;
}

// ---------------------------------------------------------------------------------------------------------------------
// The commands

function load(folder, number) {
  const series = readJson(join(folder, "series.json"));
  const episode = readJson(join(folder, `episode-${number}.json`));
  const settings = { model: "alibaba/wan-3.0", aspect_ratio: "9:16", resolution: "720p", seconds: 8, ...series.settings, ...episode.settings };
  const problems = problemsOf(series, episode);
  if (problems.length) stop(problems.join("\n"));
  // The episode opens on the last frame of the one before it, unless it names a frame of its own or says "none".
  const before = join(`episode-${number - 1}`, "last-frame.jpg");
  const from = episode.starts_from === "none" ? null : episode.starts_from ?? (existsSync(join(folder, before)) ? before : null);
  return { series, episode, settings, from };
}

async function quote(folder, number) {
  const { series, episode, settings, from } = load(folder, number);
  const m = await model(settings.model, "video");
  const v = m.pricing.video;
  if (!m.capabilities.references) stop(`${settings.model} cannot follow pictures of your characters. Choose a model whose capabilities.references is true.`);
  if ((series.narrator || series.cast?.some((c) => c.voice)) && !m.capabilities.character_voices) stop(`${settings.model} does not keep a voice. Choose one whose capabilities.character_voices is true, or take the voices out.`);
  if (!v.durations_seconds.includes(settings.seconds)) stop(`${settings.model} makes shots of ${v.durations_seconds.join(", ")} seconds, not ${settings.seconds}.`);
  if (!v.resolutions.includes(settings.resolution)) stop(`${settings.model} renders at ${v.resolutions.join(", ")}, not ${settings.resolution}.`);
  const pictures = (series.cast?.length ?? 0) + (from ? 1 : 0);
  const each = shotPrice(m.pricing, { resolution: settings.resolution, seconds: settings.seconds, pictures });
  if (!each) stop(`${settings.model} lists no price at ${settings.resolution}.`);
  return { series, episode, settings, from, each };
}

function say(number, { series, episode, settings, from, each }, shots = episode.shots.length) {
  console.log(`Episode ${number}: ${shots} ${shots === 1 ? "shot" : "shots"} of ${settings.seconds} seconds, ${settings.resolution}, ${settings.aspect_ratio}, with ${settings.model}.`);
  console.log(from ? `It starts from ${from}.` : "It starts fresh, with no frame of an earlier episode.");
  console.log(`About ${money(each * shots)} (${money(each)} a shot). A shot that fails costs nothing.`);
  episode.shots.forEach((_, i) => {
    const { unheard } = voicesFor(series, episode.shots, i);
    if (unheard.length) console.log(`Shot ${i + 1} names more than ${MAX_VOICES} characters with a voice. If ${unheard.join(" or ")} speaks in it, write that line as a shot of its own.`);
  });
}

async function start(folder, number, plan, index, take) {
  const { series, episode, settings, from } = plan;
  const cast = (series.cast ?? []).map((c) => ({ ...c, picture: picture(folder, c.picture) }));
  const shot = shotsOf({ ...series, cast }, episode, from ? picture(folder, from) : null)[index];
  const body = { ...shot, model: settings.model, aspect_ratio: settings.aspect_ratio, resolution: settings.resolution, duration: settings.seconds, generate_audio: true };
  // The same words, pictures and take are the same job: a run that was cut off never pays for a shot twice.
  const once = createHash("sha256").update(JSON.stringify([number, index, take, body])).digest("hex");
  const job = await api("/videos", { method: "POST", body, once });
  return { id: job.id, take, made_with: `${settings.model} ${settings.resolution} ${settings.aspect_ratio}` };
}

async function finish(folder, number, plan, jobs) {
  const out = join(folder, `episode-${number}`);
  const save = () => saveJson(join(out, "jobs.json"), jobs);
  save();
  const failed = [];
  await Promise.all(jobs.map(async (job, i) => {
    const file = join(out, `shot-${i + 1}.mp4`);
    if (job.done && existsSync(file)) return;
    for (;;) {
      const now = await api(`/videos/${job.id}`);
      if (now.status === "completed") {
        const url = now.url || now.output_url;
        const res = await fetch(url);
        if (!res.ok) stop(`Shot ${i + 1} is ready but could not be downloaded: ${url}`);
        writeFileSync(file, Buffer.from(await res.arrayBuffer()));
        job.done = true;
        save();
        console.log(`Shot ${i + 1} is ready.`);
        return;
      }
      if (["failed", "cancelled", "canceled", "expired"].includes(now.status)) {
        failed.push(`Shot ${i + 1} was not made and costs nothing: ${now.error?.message || now.error || "no reason given"}`);
        return;
      }
      await wait(8000);
    }
  }));
  if (failed.length) stop(`${failed.join("\n")}\nChange the words of that shot in episode-${number}.json, then run: retake ${number} <shot>`);
  joinUp(folder, number, jobs);
}

function ffmpeg(args) {
  const run = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { encoding: "utf8" });
  if (run.error) return { ok: false, missing: true };
  return { ok: run.status === 0, text: run.stderr };
}

/** One file of the whole episode, and its last frame, which the next episode starts from. */
function joinUp(folder, number, jobs) {
  const count = jobs.length;
  const alike = new Set(jobs.map((j) => j.made_with)).size === 1;
  const out = join(folder, `episode-${number}`);
  const list = join(out, "shots.txt");
  writeFileSync(list, Array.from({ length: count }, (_, i) => `file 'shot-${i + 1}.mp4'`).join("\n") + "\n");
  const whole = join(folder, `episode-${number}.mp4`);
  // Shots of one model at one size are joined as they are, at once and without loss; anything else is made alike first.
  const how = alike ? ["-c", "copy"] : ["-c:v", "libx264", "-crf", "18", "-preset", "veryfast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k"];
  const made = ffmpeg(["-f", "concat", "-safe", "0", "-i", list, ...how, "-movflags", "+faststart", whole]);
  if (made.missing) {
    console.log(`The shots are in ${out}. Install ffmpeg and run "make" again to join them and to keep the last frame for the next episode: nothing is paid twice.`);
    return;
  }
  if (!made.ok) stop(`ffmpeg could not join the shots: ${made.text}`);
  const frame = ffmpeg(["-sseof", "-0.4", "-i", join(out, `shot-${count}.mp4`), "-update", "1", "-q:v", "3", join(out, "last-frame.jpg")]);
  if (!frame.ok) stop(`ffmpeg could not save the last frame: ${frame.text}`);
  console.log(`\n${whole} is the whole episode.`);
  console.log(`Write episode-${number + 1}.json and it starts from this one's last frame.`);
}

const commands = {
  async new(folder) {
    if (existsSync(join(folder, "series.json"))) stop(`${folder} already has a series.json.`);
    mkdirSync(folder, { recursive: true });
    saveJson(join(folder, "series.json"), {
      name: "The name of your story",
      look: "The style of every shot, for example: warm hand-painted animation, soft evening light, gentle camera. No text on screen.",
      settings: { model: "alibaba/wan-3.0", aspect_ratio: "9:16", resolution: "720p", seconds: 8 },
      cast: [
        { name: "Mira", looks: "a curious ten-year-old inventor with messy red hair, round glasses and a green apron", voice: "girl" },
        { name: "Bolt", looks: "a knee-high copper robot with one blue eye and a dented chest plate", voice: "robot" },
      ],
    });
    saveJson(join(folder, "episode-1.json"), {
      shots: [
        "What we see, who is in it by name, what they do, and what the camera does. Spoken words go in quotes, after who says them: Mira whispers, \"Did it just move?\"",
        "The next shot.",
      ],
    });
    console.log(`Fill in ${join(folder, "series.json")} and ${join(folder, "episode-1.json")}, then run: cast ${folder}`);
  },

  async cast(folder, _n, _s, yes) {
    const file = join(folder, "series.json");
    const series = readJson(file);
    const missing = (series.cast ?? []).filter((c) => !c.picture);
    if (!missing.length) return console.log("Every character has a picture.");
    const m = await model(PICTURE_MODEL, "image");
    console.log(`${missing.length} ${missing.length === 1 ? "picture" : "pictures"}: ${missing.map((c) => c.name).join(", ")}. About ${money(m.pricing.est_per_generation_usd * missing.length)}.`);
    if (!yes) return console.log('Nothing was started. Add --yes to make them, or put your own picture in "picture".');
    mkdirSync(join(folder, "cast"), { recursive: true });
    for (const c of missing) {
      const made = await api("/images/generations", { method: "POST", body: {
        model: PICTURE_MODEL, size: "1024x1536", n: 1,
        prompt: `${series.look}\n\nA picture of one character for a series: ${c.name}, ${c.looks}. Alone, standing, facing us, the whole body from head to feet, calm face, even light, plain light grey background. No text.`,
      } });
      const url = made.data?.[0]?.url;
      if (!url) stop(`No picture came back for ${c.name}.`);
      c.picture = url;
      saveJson(file, series);
      const res = await fetch(url);
      if (res.ok) writeFileSync(join(folder, "cast", `${c.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`), Buffer.from(await res.arrayBuffer()));
      console.log(`${c.name}: ${url}`);
    }
    console.log("Look at them before you go on: every episode follows these pictures.");
  },

  async price(folder, number) {
    say(number, await quote(folder, number));
  },

  async make(folder, number, _s, yes) {
    const out = join(folder, `episode-${number}`);
    const kept = existsSync(join(out, "jobs.json")) ? readJson(join(out, "jobs.json")) : null;
    if (kept) return finish(folder, number, load(folder, number), kept);
    const plan = await quote(folder, number);
    say(number, plan);
    if (!yes) return console.log("Nothing was started. Add --yes to render it.");
    mkdirSync(out, { recursive: true });
    const jobs = await Promise.all(plan.episode.shots.map((_, i) => start(folder, number, plan, i, 1)));
    console.log(`${jobs.length === 1 ? "The shot is" : `All ${jobs.length} shots are`} rendering. This takes a few minutes.`);
    return finish(folder, number, plan, jobs);
  },

  async retake(folder, number, shot, yes) {
    const file = join(folder, `episode-${number}`, "jobs.json");
    const jobs = readJson(file);
    const plan = await quote(folder, number);
    if (!(shot >= 1 && shot <= jobs.length)) stop(`Episode ${number} has shots 1 to ${jobs.length}.`);
    say(number, plan, 1);
    if (!yes) return console.log(`Nothing was started. Add --yes to render shot ${shot} again.`);
    jobs[shot - 1] = await start(folder, number, plan, shot - 1, (jobs[shot - 1].take ?? 1) + 1);
    return finish(folder, number, plan, jobs);
  },
};

async function main() {
  const words = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  const [command, folder, number, shot] = words;
  const needsNumber = ["price", "make", "retake"].includes(command);
  if (!commands[command] || !folder || (needsNumber && !Number.isInteger(Number(number))) || (command === "retake" && !shot)) {
    console.log(readFileSync(fileURLToPath(import.meta.url), "utf8").split("*/")[0].split("\n").slice(2).map((l) => l.replace(/^ \* ?/, "")).join("\n"));
    process.exitCode = command ? 1 : 0;
    return;
  }
  await commands[command](folder, Number(number), Number(shot), process.argv.includes("--yes"));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Stop ? e.message : e);
    process.exitCode = 1;
  });
}
