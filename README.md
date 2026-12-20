# FIP Radio (`phil.fip-radio`)

An [Omarchy](https://omarchy.org/) shell bar widget plugin that shows what song is currently on air on [FIP Radio](https://www.radiofrance.fr/fip/titres-diffuses) (Radio France), with a now-playing popup card and recent broadcast history.

![FIP Radio now-playing popup card](screenshots/now-playing-popup.png)

*Now-playing popup card anchored to the Omarchy bar with On air / Favorites tabs, cover art, heart favorite buttons, quick actions, recent tracks, and auto-refresh toggle (shown using the [Mondrian Theme](https://github.com/philippe-nougaillon/omarchy-mondrian-theme)).*

![FIP Radio favorites tab](screenshots/favorites-popup.png)

*Favorites tab listing saved tracks with locally cached cover thumbnails, artist, album, release year, saved date, click-to-copy, copy-all, and remove actions.*

![FIP Radio bar widget and live tooltip](screenshots/bar-tooltip.png)

*Bar indicator with live hover tooltip showing the station, current track, artist, album, and release year.*

## Features

- **Live bar indicator** showing the song currently on air (`Title · Artist`), or the active show during hosted live programs.
- **Now-playing popup card** with album/show cover art (loaded lazily only while open), title, artist, album, release year, and recently played tracks.
- **Quick actions** to favorite/unfavorite the current or any recent track, refresh immediately, copy a track to the clipboard via `wl-copy`, or open FIP's *Titres diffusés* page in your browser.
- **Saved favorites** tab inside the popup to browse, copy (individually or all at once), and remove saved tracks with their cover art thumbnails, stored locally as JSON in `~/.local/share/fip-radio/favorites.json` with cached cover thumbnails in `~/.local/share/fip-radio/covers/` (respecting `$XDG_DATA_HOME`).
- **Supports FIP & all 12 FIP webradios** (`fip`, `fip_rock`, `fip_jazz`, `fip_groove`, `fip_world`, `fip_nouveautes`, `fip_reggae`, `fip_electro`, `fip_metal`, `fip_pop`, `fip_hiphop`, `fip_sacre_francais`, `fip_cultes`).
- **Configurable background refresh** with an inline toggle switch in the popup card.
- **Safe by design**: all remote text is rendered with `Text.PlainText`, markup is neutralized for tooltips and labels, cover art URLs are built strictly from validated Radio France UUIDs, external commands use argv arrays without shell interpolation, and responses are bounded in size.
- **Translatable** via Omarchy's `i18n/` catalog system (ships with English, French, German, Spanish, and Arabic in `i18n/`).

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
- Inside the popup, **click the heart button** on the current track or any recently played track to save or remove it from favorites, and switch to the **Favorites** tab to browse, copy, or remove saved tracks.
- Inside the popup, **click any recently played or favorite track** to copy `Title — Artist` to the clipboard.
- Control the widget from scripts or keybindings via IPC: `omarchy-shell phil.fip-radio toggle` (also supports `open`, `close`, `refresh`, `favorite`, and `favorites`).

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

When enabled, the plugin periodically fetches live track metadata over HTTPS (`--proto =https --tlsv1.2`) from Radio France's public livemeta endpoint (`https://api.radiofrance.fr/livemeta/pull/<stationId>`) using `curl` with an 8-second timeout and a 64 KiB response-size limit. When the popup card is open, cover artwork is loaded on demand from `https://www.radiofrance.fr/pikapi/images/<uuid>/240x240`. When you save a favorite track, its `120x120` cover thumbnail is downloaded over HTTPS (bounded to 64 KiB) and cached locally under `~/.local/share/fip-radio/covers/<uuid>.webp`, and deleted automatically when no saved favorite references it. Background refresh can be disabled at any time from the toggle switch in the popup card or via `autoRefresh: false`.

## Development & Testing

Validate the plugin manifest and run the regression tests:

```bash
omarchy plugin validate .
node Model.test.js
```

## License

[MIT](LICENSE)
