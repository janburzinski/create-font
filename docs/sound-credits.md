# Sound credits

Every interface sound is cut from a recording released under **Creative Commons Zero (CC0 1.0)**: no rights reserved, free for commercial use, no attribution required. The credits below are a courtesy and a record of where each file came from. Each Freesound page was checked for its CC0 licence when the file was picked (December 2026); the Kenney packs ship a `License.txt` stating CC0.

The default set (what the app plays unless someone picks otherwise in the Sound lab at `#/sounds`) is 30.2 KB; all 38 candidates together are 100.5 KB in `public/sounds`.

## Rebuilding

```sh
bun scripts/sounds/fetch.ts   # sources into scripts/sounds/raw (gitignored)
bun scripts/sounds/build.ts   # writes public/sounds/<candidate>-<take>.mp3
```

`src/constants/sounds.ts` lists every candidate: its source, the exact cuts (seconds into the raw file) and the processing. `build.ts` runs ffmpeg for each cut: denoise (pencil takes only), high-pass and low-pass, line the transient up 3 ms into the file, fade in 2 ms and out over the tail, level every file to the same attack loudness (loudest 20 ms at -14 dBFS RMS, peaks under -1 dBFS), then encode mono MP3 (44.1 kHz, 64 kbps), which every browser decodes. Running it again gives byte-identical files.

The mix (level, pitch, filters, variation per event) is applied live by `src/lib/sound/sound-engine.ts` from `src/constants/sound-defaults.ts`. Default levels come from each recording's K-weighted loudness over its first 100 ms, set relative to a press: tab -3 dB, toggles 0 / -1, tick -9, snap -4, stroke -8, undo -3, success and error +1. The press sits where the old synthesised click did.

## Sources

| Event | Candidate | What it is | Source | Licence | Takes · size |
| --- | --- | --- | --- | --- | --- |
| Press | `press-mouse` **default** | The duller presses of one computer mouse. | [mouse clicks](https://freesound.org/people/chestnutjam/sounds/399443/) by chestnutjam | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 3.1 KB |
| Press | `press-mouse-bright` | The crisp presses of the same mouse. | [mouse clicks](https://freesound.org/people/chestnutjam/sounds/399443/) by chestnutjam | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 3.1 KB |
| Press | `press-florian` | A single computer mouse click, close up. | [computer mouse click](https://freesound.org/people/florianreichelt/sounds/683099/) by florianreichelt | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 1.0 KB |
| Press | `press-keyboard` | One key pressed down on a keyboard. | [Keyboard - Press down](https://freesound.org/people/Foxfire-/sounds/570754/) by Foxfire- | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 1.2 KB |
| Press | `press-pen` | A retractable pen, clicked twice. | [Pen Click](https://freesound.org/people/LexzachGames/sounds/431492/) by LexzachGames | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.0 KB |
| Press | `press-kenney` | Short clicks from Kenney's UI Audio pack. | [UI Audio](https://kenney.nl/assets/ui-audio) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 2.9 KB |
| Tab | `tab-screen` | A fingertip knocking on a screen. | [Knocking On Screen, 01.wav](https://freesound.org/people/LilMati/sounds/368680/) by LilMati | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.0 KB |
| Tab | `tab-tick` **default** | A small hardware button. | [Button Tick](https://freesound.org/people/NenadSimic/sounds/268108/) by NenadSimic | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 0.8 KB |
| Tab | `tab-flick` | Tiny switch flicks from Kenney's UI Audio pack. | [UI Audio](https://kenney.nl/assets/ui-audio) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 1.2 KB |
| Tab | `tab-select` | Soft select taps from Kenney's Interface Sounds. | [Interface Sounds](https://kenney.nl/assets/interface-sounds) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 1.6 KB |
| Toggle on | `on-light` **default** | A wall light switch flicked on. | [Light Switch ON / OFF](https://freesound.org/people/FillSoko/sounds/257958/) by FillSoko | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.0 KB |
| Toggle on | `on-wall` | A different wall switch, the brighter side. | [Light Switch Click On and Off](https://freesound.org/people/SomeoneCool15/sounds/423512/) by SomeoneCool15 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 3.7 KB |
| Toggle on | `on-lamp` | A bedside lamp's inline switch. | [Bedside Lamp Switch On/Off.wav](https://freesound.org/people/simong1006/sounds/548156/) by simong1006 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 1.8 KB |
| Toggle off | `off-light` **default** | The same light switch flicked off. | [Light Switch ON / OFF](https://freesound.org/people/FillSoko/sounds/257958/) by FillSoko | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.4 KB |
| Toggle off | `off-wall` | The wall switch, the duller side. | [Light Switch Click On and Off](https://freesound.org/people/SomeoneCool15/sounds/423512/) by SomeoneCool15 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.4 KB |
| Toggle off | `off-lamp` | The lamp switch, the other way. | [Bedside Lamp Switch On/Off.wav](https://freesound.org/people/simong1006/sounds/548156/) by simong1006 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.4 KB |
| Tick | `tick-watch` | A wristwatch's tick. | [front tick.wav](https://freesound.org/people/Alexsani/sounds/117280/) by Alexsani | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 1.6 KB |
| Tick | `tick-stopwatch` **default** | A mechanical stopwatch, dry. | [Ticking Stopwatch (dry)](https://freesound.org/people/DavidJGurney/sounds/275802/) by DavidJGurney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 2.4 KB |
| Tick | `tick-kenney` | Ticks from Kenney's Interface Sounds. | [Interface Sounds](https://kenney.nl/assets/interface-sounds) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 1.4 KB |
| Snap | `snap-magnet` | Two small magnets clicking together. | [magnets clicking together.wav](https://freesound.org/people/Eneasz/sounds/176918/) by Eneasz | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 3.1 KB |
| Snap | `snap-chip` | Clay chips set down and knocked together. | [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.2 KB |
| Snap | `snap-wood` **default** | Light knocks on wood. | [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 3 · 3.1 KB |
| Snap | `snap-latch` | A small metal latch closing. | [RPG Audio](https://kenney.nl/assets/rpg-audio) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 1.4 KB |
| Stroke | `stroke-underline` **default** | A quick underlining stroke on paper. | [Underlining Stroke on Paper](https://freesound.org/people/zembacraftworks/sounds/428338/) by zembacraftworks | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 5.5 KB |
| Stroke | `stroke-scribble` | Short strokes from a scribble on paper. | [Scribble_short.wav](https://freesound.org/people/waldram/sounds/257518/) by waldram | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 3.3 KB |
| Stroke | `stroke-pen` | A ballpoint pen scribbling. | [Scribble](https://freesound.org/people/Tomoyo%20Ichijouji/sounds/211247/) by Tomoyo Ichijouji | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 4.3 KB |
| Stroke | `stroke-marker` | A felt marker drawing a circle. | [Sharpie marker drawing circle 01.wav](https://freesound.org/people/elliott.klein/sounds/321137/) by elliott.klein | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 3.1 KB |
| Undo | `undo-page` **default** | A book page flicked. | [RPG Audio](https://kenney.nl/assets/rpg-audio) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 4.1 KB |
| Undo | `undo-swipe` | A sheet of paper swiped across a desk. | [fh_Paper_Swipe_Surface2_Short_01.wav](https://freesound.org/people/Frank1100/sounds/147285/) by Frank1100 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 2.9 KB |
| Undo | `undo-turn` | A single page turned. | [Page Turn 01](https://freesound.org/people/LilMati/sounds/397548/) by LilMati | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 2.9 KB |
| Success | `success-bell` | A small bell, struck once and left to ring. | [Bing1.wav](https://freesound.org/people/BMacZero/sounds/96132/) by BMacZero | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 4.9 KB |
| Success | `success-ding` **default** | A clear single ding. | [Ding.wav](https://freesound.org/people/LanooskiProductions/sounds/394795/) by LanooskiProductions | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 4.9 KB |
| Success | `success-glass` | A light knock on a glass. | [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 4.1 KB |
| Success | `success-tap` | A fingernail tapping a glass. | [Glass Tap](https://freesound.org/people/zembacraftworks/sounds/427389/) by zembacraftworks | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 2.4 KB |
| Error | `error-thud` | A short, muffled thud. | [thud.wav](https://freesound.org/people/OtisJames/sounds/215162/) by OtisJames | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 1.6 KB |
| Error | `error-knock` | Two knocks on wood: no, no. | [wood_knock.wav](https://freesound.org/people/110110010/sounds/66397/) by 110110010 | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 3.3 KB |
| Error | `error-soft` | Something soft dropped on a surface. | [Impact Sounds](https://kenney.nl/assets/impact-sounds) by Kenney | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 2 · 2.4 KB |
| Error | `error-knuckle` **default** | One knuckle knock. | [knock1.wav](https://freesound.org/people/florian_reinke/sounds/63535/) by florian_reinke | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | 1 · 1.8 KB |

Kenney packs: [UI Audio](https://kenney.nl/assets/ui-audio), [Interface Sounds](https://kenney.nl/assets/interface-sounds), [Impact Sounds](https://kenney.nl/assets/impact-sounds), [RPG Audio](https://kenney.nl/assets/rpg-audio), [Casino Audio](https://kenney.nl/assets/casino-audio), all by Kenney (www.kenney.nl), CC0.

## Considered, not used

- **Google Material Design sound resources**: CC BY 4.0, which requires attribution.
- **Sonniss GDC bundles**: royalty-free under Sonniss' own licence, not CC0, and not allowed to be redistributed raw, so the build couldn't fetch them reproducibly.
