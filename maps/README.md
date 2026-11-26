# Maps

Each map is one JSON file here: `map1.json`, `map2.json`, and so on.

```json
{
  "name": "Meadow One",
  "next": "map2",
  "theme": { "skyTop": "#2b3fd1", "skyBottom": "#ff8fcf", "tileTop": "#5be36b",
             "tileFace": "#1f8a4c", "tileShadow": "#0b4a2a", "accent": "#ff6fb5" },
  "music": { "file": "map1.mp3", "bpm": 120, "melody": ["C5", "-", "E5", "G5"] },
  "tiles": [ "##########", "#P.E....G#", "##########" ]
}
```

## Tile symbols

| Char | Meaning |
|---|---|
| `#` | solid ground or wall |
| `.` | empty air |
| `P` | player start (one per map is enough) |
| `E` | enemy start (any number) |
| `G` | goal (clear every enemy, then touch this) |

Rows can be any length; short rows are padded with air. The first row is the top of the map.

## Fields

- `name`: shown at the top of the screen
- `next`: map file to load after the goal (without `.json`), or `null`
- `theme`: colours. Any key left out uses the default
- `music.file`: file in `/music`. If it's missing, the `melody` plays as a synth loop
- `music.melody`: note names like `C4`, `F#5`, or `-` for a rest
- `music.bpm`: tempo for the melody
