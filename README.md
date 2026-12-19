# FIP Radio (`phil.fip-radio`)

An [Omarchy](https://omarchy.org/) shell bar widget plugin that shows what song is currently on air on [FIP Radio](https://www.radiofrance.fr/fip/titres-diffuses) (Radio France), with a now-playing popup card and recent broadcast history.

![FIP Radio now-playing popup card](screenshots/now-playing-popup.png)

*Now-playing popup card anchored to the Omarchy bar with cover art, quick actions, recent tracks, and auto-refresh toggle (shown using the [Mondrian Theme](https://github.com/philippe-nougaillon/omarchy-mondrian-theme)).*

![FIP Radio bar widget and live tooltip](screenshots/bar-tooltip.png)

*Bar indicator with live hover tooltip showing the station, current track, artist, album, and release year.*

## Features

- **Live bar indicator** showing the song currently on air (`Title · Artist`), or the active show during hosted live programs.
- **Now-playing popup card** with album/show cover art (loaded lazily only while open), title, artist, album, release year, and recently played tracks.
- **Quick actions** to refresh immediately, copy the current (or any recent) track to the clipboard via `wl-copy`, or open FIP's *Titres diffusés* page in your browser.
- **Supports FIP & all 12 FIP webradios** (`fip`, `fip_rock`, `fip_jazz`, `fip_groove`, `fip_world`, `fip_nouveautes`, `fip_reggae`, `fip_electro`, `fip_metal`, `fip_pop`, `fip_hiphop`, `fip_sacre_francais`, `fip_cultes`).
- **Configurable background refresh** with an inline toggle switch in the popup card.
- **Safe by design**: all remote text is rendered with `Text.PlainText`, markup is neutralized for tooltips and labels, cover art URLs are built strictly from validated Radio France UUIDs, external commands use argv arrays without shell interpolation, and responses are bounded in size.
- **Translatable** via Omarchy's `i18n/` catalog system (ships with English in `i18n/en.json` and French in `i18n/fr.json`).

## Installation

```bash
omarchy plugin add https://github.com/philippe-nougaillon/fip-radio-plugin.git --enable
```

### Updating

```bash
omarchy plugin update phil.fip-radio
```

### Removing

```bash
omarchy plugin remove phil.fip-radio
```

## Usage

- **Left-click** the bar widget to open or close the now-playing popup card.
- **Right-click** or **middle-click** the bar widget to refresh immediately.
- **Hover** over the bar widget for a full tooltip with station, track, artist, album, and year.
- Inside the popup, **click any recently played track** to copy `Title — Artist` to the clipboard.
- Control the widget from scripts or keybindings via IPC: `omarchy-shell phil.fip-radio toggle` (also supports `open`, `close`, and `refresh`).

## Configuration

Settings can be adjusted with `omarchy bar set phil.fip-radio <key> <value>` or in `~/.config/omarchy/shell.json`:

| Key | Type | Default | Range / Values | Description |
| --- | --- | --- | --- | --- |
| `station` | string | `"fip"` | `fip`, `fip_rock`, `fip_jazz`, `fip_groove`, `fip_world`, `fip_nouveautes`, `fip_reggae`, `fip_electro`, `fip_metal`, `fip_pop`, `fip_hiphop`, `fip_sacre_francais`, `fip_cultes` | FIP station or webradio slug |
| `autoRefresh` | boolean | `true` | `true` / `false` | Periodically refresh on-air track in the background |
| `refreshSeconds` | integer | `30` | `15`–`300` (step `15`) | Background refresh interval in seconds |
| `maxChars` | integer | `42` | `16`–`80` (step `4`) | Maximum bar label length in characters |

Examples:

```bash
omarchy bar move phil.fip-radio --section right
omarchy bar set phil.fip-radio station fip_jazz
omarchy bar set phil.fip-radio refreshSeconds 20
```

## Dependencies

All runtime tools are standard on Omarchy (no extra packages required):

- `curl` — fetches FIP live metadata over HTTPS
- `wl-copy` (`wl-clipboard`) — copies tracks to the Wayland clipboard when requested
- `xdg-open` (`xdg-utils`) — opens FIP's *Titres diffusés* page in the default browser

## Network Access

When enabled, the plugin periodically fetches live track metadata over HTTPS (`--proto =https --tlsv1.2`) from Radio France's public livemeta endpoint (`https://api.radiofrance.fr/livemeta/pull/<stationId>`) using `curl` with an 8-second timeout and a 64 KiB response-size limit. When the popup card is open, cover artwork is loaded on demand from `https://www.radiofrance.fr/pikapi/images/<uuid>/240x240`. Background refresh can be disabled at any time from the toggle switch in the popup card or via `autoRefresh: false`.

## Development & Testing

Validate the plugin manifest and run the regression tests:

```bash
omarchy plugin validate .
node Model.test.js
```

## License

[MIT](LICENSE)
