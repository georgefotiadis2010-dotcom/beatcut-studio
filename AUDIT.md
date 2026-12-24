# UX audit

What the reference music-video app does, how its public pages present that, and how BeatCut Studio
provides the same workflow with original code. The repository is public, so the reference is not named
here and none of its brand, wording, footage, fonts, or CSS is reused.

## How this was researched

Checked on 24 December 2026.

- **Opened:** the public homepage, terms, privacy policy, refund policy is linked from the sitemap but was not needed, `robots.txt`, and `sitemap.xml`. Also the homepage's own laptop and phone studio mockups, and independent write-ups of the product.
- **Not opened:** every path `robots.txt` closes, including the signed-in studio, library, pricing, saved videos, auth, and API. The real editor behind sign-in was not used.
- **Not taken:** source, stylesheets, logos, sample songs, footage packs, template names, caption-style names, or marketing copy.

Where the signed-in editor was not visible, the homepage mockup is treated as the public description of the studio. Anything the mockup does not show is marked **inferred**.

## What the product is for

Upload a song, choose about 30 seconds, and get vertical videos cut to the beat, with timed lyrics and an opening line of text. There is no timeline editor. Changing the text, the look, or a clip is how you make another version. Export is 9:16, 1080 by 1920.

Public FAQ also says: lyrics are transcribed and aligned automatically; beats are detected; footage can be packs, your own uploads, or stock search; a board collects clips; clips can be filtered by color; cover art can end the video; laptop and phone run the same project.

## Layout

Observed on the homepage studio mockup, laptop and phone.

| Region | What is there |
| --- | --- |
| Header | Product mark, project control, render |
| Left panel | Song card (title, section, length), on-screen text mode (lyrics, hook, both, off), cinematic bars, a grid of text looks, color swatches, invert |
| Center | 9:16 preview with mute, render under the preview, variation cards and a counter such as 3/50, transport, a shot strip with beat ticks, shuffle, a synced badge |
| Right panel | Media count, a source menu for what shuffle draws from, a clip grid. The marketing panels also show packs, your footage, stock, collections, and color |

All three panels are on screen together on a laptop. There is no multi-track timeline.

**Phone mockup:** song, variation counter, and render sit above the preview. Transport and a shot strip sit under it. How the side panels open on a phone is **inferred** as sheets, because the mockup does not show that interaction.

**Marketing page, not the studio:** dark page, pill buttons, a sale bar, genre template cards, and a three-step story (drop the song, pick a template, render the batch). Those are landing-page patterns, not the editor.

## Design tokens observed on the public site

Recorded so BeatCut can stay clearly different, not so they can be copied.

| Token | Public site |
| --- | --- |
| Page background | Near black, about `rgb(10, 10, 11)` |
| Text | White, with grey secondary lines |
| Type | Inter |
| Controls | Pill buttons, small radii, hairline borders |
| Accent | Mostly white; a green "synced" badge; pink, blue, green, yellow, and purple text-color swatches |
| Numerals | A dot-matrix face on marketing figures |

BeatCut keeps its own coral accent, system UI type, and wording.

## Screens, states, and actions

### 1. Start
- **Actions:** drop a song; pick a 30 second part; start from a genre template or a footage pack.
- **States:** empty, uploading, analyzing, ready, failed.
- **BeatCut:** song drop, suggested 30 second window, genre starters and saved templates. Analysis is local.

### 2. Song and section
- **Actions:** the song card shows the chosen section. The open editor is **inferred**.
- **BeatCut:** waveform, draggable section, 15/30/60 second lengths, snap to the loud part, loop playback, half or double tempo.

### 3. Beat and energy
- **Actions:** none. A badge says cuts are synced. Marketing shows BPM.
- **BeatCut:** tempo, beats, downbeats, energy, sections. The browser build uses a local port of the same method.

### 4. Lyrics and hook
- **Actions:** lyrics, hook, both, or off. Hook text is part of the variation.
- **States:** the mockup does not show transcribing or a failed listen. Those are **inferred**.
- **BeatCut:** local transcription with word times, editable words, import of timed lyric files, up to five hooks.

### 5. Style
- **Actions:** pick a text look from a grid drawn in that look; pick a color; invert; cinematic bars.
- **BeatCut:** its own caption styles, text and accent colors, invert via those colors, bars, plus grain, vignette, darken, and beat zoom under More.

### 6. Live preview
- **Actions:** the mockup shows a playing 9:16 frame, mute, and time. Changes are meant to show before export.
- **BeatCut:** a canvas preview driven by the song clock, using the same cut plan as the export. No render is required to watch a version.

### 7. Variations
- **Actions:** switch versions; the counter allows up to 50. Shuffle changes footage.
- **BeatCut:** saved variations, add, switch, shuffle the current one. Render makes the versions on screen.

### 8. Shots
- **Actions:** the strip shows shots; the FAQ says you swap a clip.
- **BeatCut:** shot strip, select a shot, click a clip to replace it. The preview updates without a new export.

### 9. Media
- **Actions:** choose the source shuffle draws from; browse clips.
- **BeatCut:** all footage, a pack, a board, or a color. Upload clips. Pack folders on the Mac. Color filter and boards.

### 10. Render and export
- **Actions:** render. Progress and the download screen are **inferred**.
- **BeatCut:** queue, progress, cancel, download, and on a phone share. Quick drafts can be exported at full size. Mac can also show the file in Finder.

## Mapped implementation

| Workflow | Local implementation |
| --- | --- |
| Song upload and waveform | FastAPI plus WaveSurfer on the Mac; IndexedDB and the same UI in the browser |
| Beat, energy, sections | librosa on the Mac; TypeScript port in the browser |
| Section picker | WaveSurfer region and the trim controls |
| Word-timed lyrics | openai-whisper on the Mac; Whisper in the browser, model downloaded once, audio stays on the device |
| Clip library | User files only. FFmpeg thumbnails on the Mac; browser decode for thumbnails. A small H.264 preview is made when a clip cannot play in the page |
| Styles and pacing | JSON caption styles and genre starters |
| Live preview and export | Canvas preview in the page. Mac export still uses FFmpeg and ASS. Browser export uses WebCodecs |
| Batch versions | Saved variations, up to 50, rendered as one queue |

## Left out on purpose

- Stock search and a built-in footage library. Both need an online catalog, which conflicts with local-only use. Download clips you have rights to and add them as a pack.
- Accounts, credits, pricing, and cloud sync.
- The reference brand, template names, caption-style names, and marketing lines.
- Anything that would require opening a path `robots.txt` disallows.

## Additions the brief asked for

Half-beat, beat, and bar cutting; clip order from the shuffle; explicit errors when a tool or model is missing. These stay, even where the public mockup does not show the control.
