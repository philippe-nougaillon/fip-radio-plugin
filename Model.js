var MAX_RESPONSE_LENGTH = 65536
var MIN_REFRESH_SECONDS = 15
var MAX_REFRESH_SECONDS = 300
var DEFAULT_REFRESH_SECONDS = 30
var MIN_BAR_CHARS = 16
var MAX_BAR_CHARS = 80
var DEFAULT_BAR_CHARS = 42
var MAX_TITLE_LENGTH = 160
var MAX_ARTIST_LENGTH = 120
var MAX_ALBUM_LENGTH = 120
var MAX_LABEL_LENGTH = 80
var MAX_RECENT_TRACKS = 3
var MAX_FAVORITES = 200
var MAX_FAVORITES_FILE_LENGTH = 262144
var MAX_COVER_FILE_BYTES = 65536
var MIN_TIMESTAMP_SEC = 1500000000
var MAX_FUTURE_SKEW_SEC = 86400 * 2
var MIN_RELEASE_YEAR = 1900
var MAX_RELEASE_YEAR = 2100

var LIVEMETA_PULL_BASE = "https://api.radiofrance.fr/livemeta/pull/"
var PIKAPI_IMAGE_BASE = "https://www.radiofrance.fr/pikapi/images/"
var RADIOFRANCE_BASE = "https://www.radiofrance.fr"

var STATIONS = {
  fip: { id: 7, name: "FIP", pagePath: "/fip/titres-diffuses" },
  fip_rock: { id: 64, name: "FIP Rock", pagePath: "/fip/radio-rock/titres-diffuses" },
  fip_jazz: { id: 65, name: "FIP Jazz", pagePath: "/fip/radio-jazz/titres-diffuses" },
  fip_groove: { id: 66, name: "FIP Groove", pagePath: "/fip/radio-groove/titres-diffuses" },
  fip_world: { id: 69, name: "FIP Monde", pagePath: "/fip/radio-monde/titres-diffuses" },
  fip_nouveautes: { id: 70, name: "FIP Nouveautés", pagePath: "/fip/radio-nouveautes/titres-diffuses" },
  fip_reggae: { id: 71, name: "FIP Reggae", pagePath: "/fip/radio-reggae/titres-diffuses" },
  fip_electro: { id: 74, name: "FIP Electro", pagePath: "/fip/radio-electro/titres-diffuses" },
  fip_metal: { id: 77, name: "FIP Metal", pagePath: "/fip/radio-metal/titres-diffuses" },
  fip_pop: { id: 78, name: "FIP Pop", pagePath: "/fip/radio-pop/titres-diffuses" },
  fip_hiphop: { id: 95, name: "FIP Hip-Hop", pagePath: "/fip/radio-hip-hop/titres-diffuses" },
  fip_sacre_francais: { id: 96, name: "FIP Sacré français !", pagePath: "/fip/radio-sacre-francais/titres-diffuses" },
  fip_cultes: { id: 709, name: "FIP Cultes", pagePath: "/fip/radio-cultes/titres-diffuses" }
}

function resolveStation(rawKey) {
  var key = String(rawKey === undefined || rawKey === null ? "fip" : rawKey)
    .toLowerCase()
    .replace(/^\s+|\s+$/g, "")
  if (STATIONS[key]) return { key: key, id: STATIONS[key].id, name: STATIONS[key].name, pagePath: STATIONS[key].pagePath }
  return { key: "fip", id: STATIONS.fip.id, name: STATIONS.fip.name, pagePath: STATIONS.fip.pagePath }
}

function livemetaUrl(stationKey) {
  var station = resolveStation(stationKey)
  return LIVEMETA_PULL_BASE + String(station.id)
}

function stationPageUrl(stationKey) {
  var station = resolveStation(stationKey)
  return RADIOFRANCE_BASE + station.pagePath
}

function clampRefreshSeconds(value) {
  var n = parseInt(String(value === undefined || value === null ? DEFAULT_REFRESH_SECONDS : value), 10)
  if (isNaN(n)) return DEFAULT_REFRESH_SECONDS
  return Math.max(MIN_REFRESH_SECONDS, Math.min(MAX_REFRESH_SECONDS, n))
}

function clampBarChars(value) {
  var n = parseInt(String(value === undefined || value === null ? DEFAULT_BAR_CHARS : value), 10)
  if (isNaN(n)) return DEFAULT_BAR_CHARS
  return Math.max(MIN_BAR_CHARS, Math.min(MAX_BAR_CHARS, n))
}

// Neutralize untrusted text so Qt's AutoText rich-text detector can never
// interpret markup-shaped input (<img ...>, <script>, <a href=...>, &entity;)
// even when forwarded to a shared tooltip or notification sink.
function neutralizeMarkup(raw, maxLength) {
  var limit = typeof maxLength === "number" && maxLength > 0 ? maxLength : MAX_TITLE_LENGTH
  var s = String(raw === undefined || raw === null ? "" : raw)
  if (s === "") return ""

  if (s.length > limit * 4) s = s.slice(0, limit * 4)

  // Decode a small safe subset of HTML entities before stripping tags.
  s = s
    .replace(/&quot;/gi, "\"")
    .replace(/&#x27;|&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&")

  // Strip HTML/XML tags, stray angle brackets, and remaining entity syntax.
  s = s.replace(/<[^>]*>/g, " ")
  s = s.replace(/[<>]/g, "")
  s = s.replace(/&[A-Za-z0-9#]{1,16};/g, "")

  // Replace non-breaking spaces and strip ASCII/Unicode control characters.
  s = s.replace(/[\u00A0\u202F]/g, " ")
  s = s.replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029]/g, " ")
  s = s.replace(/\s+/g, " ").replace(/^\s+|\s+$/g, "")

  if (s.length > limit) {
    s = s.slice(0, Math.max(1, limit - 1)).replace(/\s+$/g, "") + "…"
  }
  return s
}

function validateUuid(rawUuid) {
  var s = String(rawUuid === undefined || rawUuid === null ? "" : rawUuid).replace(/^\s+|\s+$/g, "")
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)) return ""
  return s.toLowerCase()
}

function extractCoverUuid(coverUuid, visualField, coverUrl) {
  var uuid = validateUuid(coverUuid)
  if (uuid !== "") return uuid
  uuid = validateUuid(visualField)
  if (uuid !== "") return uuid
  var rawUrl = String(coverUrl === undefined || coverUrl === null ? "" : coverUrl).replace(/^\s+|\s+$/g, "")
  var match = /^https:\/\/www\.radiofrance\.fr\/pikapi\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(?:120x120|240x240)$/i.exec(rawUrl)
  if (match && match[1]) return match[1].toLowerCase()
  return ""
}

function buildCoverUrl(coverUuid, visualField, size) {
  var uuid = extractCoverUuid(coverUuid, visualField)
  if (uuid === "") return ""
  var dim = size === "120x120" ? "120x120" : "240x240"
  return PIKAPI_IMAGE_BASE + uuid + "/" + dim
}

function buildCoverThumbnailPath(coversDir, coverUuid) {
  var dir = String(coversDir === undefined || coversDir === null ? "" : coversDir).replace(/\/+$/, "")
  var uuid = validateUuid(coverUuid)
  if (dir === "" || uuid === "") return ""
  return dir + "/" + uuid + ".webp"
}

function validateYear(rawYear) {
  if (rawYear === undefined || rawYear === null || rawYear === "") return 0
  var n = parseInt(String(rawYear), 10)
  if (isNaN(n) || n < MIN_RELEASE_YEAR || n > MAX_RELEASE_YEAR) return 0
  return n
}

function validateTimestamp(rawTs, nowMs) {
  var n = parseInt(String(rawTs === undefined || rawTs === null ? "0" : rawTs), 10)
  if (isNaN(n) || n < MIN_TIMESTAMP_SEC) return 0
  var nowSec = Math.floor((nowMs === undefined || nowMs === null ? Date.now() : Number(nowMs)) / 1000)
  if (n > nowSec + MAX_FUTURE_SKEW_SEC) return 0
  return n
}

function extractArtist(step) {
  if (!step || typeof step !== "object") return ""
  if (Array.isArray(step.highlightedArtists) && step.highlightedArtists.length > 0) {
    var names = []
    for (var i = 0; i < step.highlightedArtists.length && names.length < 4; i++) {
      var clean = neutralizeMarkup(step.highlightedArtists[i], 60)
      if (clean !== "") names.push(clean)
    }
    if (names.length > 0) return neutralizeMarkup(names.join(", "), MAX_ARTIST_LENGTH)
  }
  var authors = neutralizeMarkup(step.authors, MAX_ARTIST_LENGTH)
  if (authors !== "") return authors
  var performers = neutralizeMarkup(step.performers, MAX_ARTIST_LENGTH)
  if (performers !== "") return performers
  return ""
}

function normalizeStep(step, nowMs) {
  if (!step || typeof step !== "object") return null
  var embedType = String(step.embedType || "").toLowerCase()
  var isSong = embedType === "song"

  var title = neutralizeMarkup(step.title, MAX_TITLE_LENGTH)
  var artist = isSong ? extractArtist(step) : neutralizeMarkup(step.titleConcept, MAX_ARTIST_LENGTH)
  if (title === "" && artist === "") return null
  if (title === "") {
    title = artist
    artist = ""
  }

  // If a show's episode title equals its concept title, avoid repeating it.
  if (!isSong && artist !== "" && artist.toLowerCase() === title.toLowerCase()) {
    artist = ""
  }

  var album = isSong ? neutralizeMarkup(step.titreAlbum, MAX_ALBUM_LENGTH) : ""
  var year = isSong ? validateYear(step.anneeEditionMusique) : 0
  var label = isSong ? neutralizeMarkup(step.label, MAX_LABEL_LENGTH) : ""
  var coverUuid = extractCoverUuid(step.coverUuid, step.visual)
  var coverUrl = buildCoverUrl(coverUuid, "")
  var startSec = validateTimestamp(step.start, nowMs)
  var endSec = validateTimestamp(step.end, nowMs)

  return {
    isSong: isSong,
    title: title,
    artist: artist,
    album: album,
    year: year,
    label: label,
    coverUuid: coverUuid,
    coverUrl: coverUrl,
    startSec: startSec,
    endSec: endSec
  }
}

function pickActiveLevel(levels, steps) {
  if (!Array.isArray(levels) || levels.length === 0 || !steps || typeof steps !== "object") return null

  // Prefer the deepest level whose current item is a valid song.
  for (var i = levels.length - 1; i >= 0; i--) {
    var lvl = levels[i]
    if (!lvl || !Array.isArray(lvl.items) || lvl.items.length === 0) continue
    var pos = typeof lvl.position === "number" ? lvl.position : lvl.items.length - 1
    if (pos < 0 || pos >= lvl.items.length) pos = lvl.items.length - 1
    var step = steps[lvl.items[pos]]
    if (step && String(step.embedType || "").toLowerCase() === "song") {
      return { level: lvl, pos: pos }
    }
  }

  // Otherwise fall back to the deepest non-empty level (e.g. a live show).
  for (var j = levels.length - 1; j >= 0; j--) {
    var fallback = levels[j]
    if (!fallback || !Array.isArray(fallback.items) || fallback.items.length === 0) continue
    var fpos = typeof fallback.position === "number" ? fallback.position : fallback.items.length - 1
    if (fpos < 0 || fpos >= fallback.items.length) fpos = fallback.items.length - 1
    if (steps[fallback.items[fpos]]) {
      return { level: fallback, pos: fpos }
    }
  }
  return null
}

function parseLivemetaResponse(raw, nowMs) {
  var text = String(raw === undefined || raw === null ? "" : raw)
  if (text === "" || text.length > MAX_RESPONSE_LENGTH) return null

  try {
    var data = JSON.parse(text)
    if (!data || typeof data !== "object" || !data.steps || typeof data.steps !== "object") return null

    var picked = pickActiveLevel(data.levels, data.steps)
    if (!picked) return null

    var items = picked.level.items
    var pos = picked.pos
    var current = normalizeStep(data.steps[items[pos]], nowMs)
    if (!current) return null

    var recent = []
    for (var i = pos - 1; i >= 0 && recent.length < MAX_RECENT_TRACKS; i--) {
      var prevStep = normalizeStep(data.steps[items[i]], nowMs)
      if (!prevStep) continue
      // Only include songs in the recently played list when on a song level,
      // or previous broadcasts when on a show level.
      if (current.isSong && !prevStep.isSong) continue
      recent.push(prevStep)
    }

    return {
      current: current,
      recent: recent
    }
  } catch (e) {
    return null
  }
}

function formatBarLabel(title, artist, isSong, maxChars) {
  var limit = clampBarChars(maxChars)
  var safeTitle = neutralizeMarkup(title, MAX_TITLE_LENGTH)
  var safeArtist = neutralizeMarkup(artist, MAX_ARTIST_LENGTH)
  if (safeTitle === "" && safeArtist === "") return ""

  var combined = ""
  if (safeTitle !== "" && safeArtist !== "") {
    // For songs: "Title · Artist"; for shows: "Show · Episode"
    combined = isSong ? (safeTitle + " · " + safeArtist) : (safeArtist + " · " + safeTitle)
  } else {
    combined = safeTitle || safeArtist
  }

  if (combined.length > limit) {
    combined = combined.slice(0, Math.max(1, limit - 1)).replace(/\s+$/g, "") + "…"
  }
  return combined
}

function formatAlbumLine(album, year) {
  var safeAlbum = neutralizeMarkup(album, MAX_ALBUM_LENGTH)
  var validYear = validateYear(year)
  if (safeAlbum !== "" && validYear > 0) return safeAlbum + " (" + String(validYear) + ")"
  if (safeAlbum !== "") return safeAlbum
  if (validYear > 0) return String(validYear)
  return ""
}

function formatCopyText(title, artist, isSong) {
  var safeTitle = neutralizeMarkup(title, MAX_TITLE_LENGTH)
  var safeArtist = neutralizeMarkup(artist, MAX_ARTIST_LENGTH)
  if (safeTitle === "" && safeArtist === "") return ""
  if (safeTitle !== "" && safeArtist !== "") {
    return isSong ? (safeTitle + " — " + safeArtist) : (safeArtist + " — " + safeTitle)
  }
  return safeTitle || safeArtist
}

function formatTooltipText(stationName, title, artist, album, year, isSong, fetchFailed, tr) {
  var safeStation = neutralizeMarkup(stationName || "FIP", 40)
  var safeTitle = neutralizeMarkup(title, 90)
  var safeArtist = neutralizeMarkup(artist, 70)
  var safeAlbum = neutralizeMarkup(album, 70)
  var validYear = validateYear(year)

  if (safeTitle === "") {
    if (fetchFailed) {
      var offTpl = typeof tr === "function" ? tr("bar.tooltipOffline", "%1 — Unable to reach Radio France") : "%1 — Unable to reach Radio France"
      return neutralizeMarkup(offTpl.replace("%1", safeStation), 180)
    }
    var idleTpl = typeof tr === "function" ? tr("bar.tooltipIdle", "%1 — Click to check what is on air") : "%1 — Click to check what is on air"
    return neutralizeMarkup(idleTpl.replace("%1", safeStation), 180)
  }

  if (isSong) {
    if (safeAlbum !== "" && validYear > 0) {
      var albumTpl = typeof tr === "function" ? tr("bar.tooltipSongAlbum", "%1 — %2 · %3 (%4)") : "%1 — %2 · %3 (%4)"
      return neutralizeMarkup(
        albumTpl
          .replace("%1", safeStation)
          .replace("%2", safeTitle + (safeArtist !== "" ? " — " + safeArtist : ""))
          .replace("%3", safeAlbum)
          .replace("%4", String(validYear)),
        220
      )
    }
    if (safeArtist !== "") {
      var songTpl = typeof tr === "function" ? tr("bar.tooltipSong", "%1 — %2 · %3") : "%1 — %2 · %3"
      return neutralizeMarkup(
        songTpl.replace("%1", safeStation).replace("%2", safeTitle).replace("%3", safeArtist),
        200
      )
    }
  }

  var showTpl = typeof tr === "function" ? tr("bar.tooltipShow", "%1 — %2") : "%1 — %2"
  var showDesc = safeArtist !== "" ? (safeArtist + " · " + safeTitle) : safeTitle
  return neutralizeMarkup(showTpl.replace("%1", safeStation).replace("%2", showDesc), 200)
}

function validateSavedAtMs(rawMs, nowMs) {
  var n = Number(rawMs)
  if (!isFinite(n) || n < MIN_TIMESTAMP_SEC * 1000) {
    var fallback = Number(nowMs)
    return isFinite(fallback) && fallback >= MIN_TIMESTAMP_SEC * 1000 ? Math.floor(fallback) : 0
  }
  var now = Number(nowMs === undefined || nowMs === null ? Date.now() : nowMs)
  if (isFinite(now) && n > now + MAX_FUTURE_SKEW_SEC * 1000) return Math.floor(now)
  return Math.floor(n)
}

function favoriteKey(title, artist) {
  var safeTitle = neutralizeMarkup(title, MAX_TITLE_LENGTH).toLowerCase()
  var safeArtist = neutralizeMarkup(artist, MAX_ARTIST_LENGTH).toLowerCase()
  if (safeTitle === "" && safeArtist === "") return ""
  return safeTitle + "\u0000" + safeArtist
}

function normalizeFavorite(raw, nowMs) {
  if (!raw || typeof raw !== "object") return null
  var title = neutralizeMarkup(raw.title, MAX_TITLE_LENGTH)
  var artist = neutralizeMarkup(raw.artist, MAX_ARTIST_LENGTH)
  if (title === "" && artist === "") return null
  if (title === "") {
    title = artist
    artist = ""
  }

  var isSong = raw.isSong !== false
  var album = isSong ? neutralizeMarkup(raw.album, MAX_ALBUM_LENGTH) : ""
  var year = isSong ? validateYear(raw.year) : 0
  var coverUuid = extractCoverUuid(raw.coverUuid, raw.visual, raw.coverUrl)
  var station = resolveStation(raw.station)
  var savedAt = validateSavedAtMs(raw.savedAt, nowMs)

  return {
    title: title,
    artist: artist,
    album: album,
    year: year,
    isSong: isSong,
    coverUuid: coverUuid,
    station: station.key,
    stationName: station.name,
    savedAt: savedAt
  }
}

function parseFavoritesJson(raw, nowMs) {
  var text = String(raw === undefined || raw === null ? "" : raw)
  if (text === "" || text.length > MAX_FAVORITES_FILE_LENGTH) return []

  try {
    var parsed = JSON.parse(text)
    if (!Array.isArray(parsed)) return []

    var out = []
    var seen = {}
    for (var i = 0; i < parsed.length && out.length < MAX_FAVORITES; i++) {
      var item = normalizeFavorite(parsed[i], nowMs)
      if (!item) continue
      var key = favoriteKey(item.title, item.artist)
      if (key === "" || seen[key]) continue
      seen[key] = true
      out.push(item)
    }
    return out
  } catch (e) {
    return []
  }
}

function serializeFavorites(favorites) {
  var list = Array.isArray(favorites) ? favorites : []
  var out = []
  var seen = {}
  for (var i = 0; i < list.length && out.length < MAX_FAVORITES; i++) {
    var item = normalizeFavorite(list[i], list[i] && list[i].savedAt)
    if (!item) continue
    var key = favoriteKey(item.title, item.artist)
    if (key === "" || seen[key]) continue
    seen[key] = true
    out.push(item)
  }
  return JSON.stringify(out, null, 2) + "\n"
}

function isFavorited(favorites, title, artist) {
  if (!Array.isArray(favorites) || favorites.length === 0) return false
  var targetKey = favoriteKey(title, artist)
  if (targetKey === "") return false
  for (var i = 0; i < favorites.length; i++) {
    var item = favorites[i]
    if (!item) continue
    if (favoriteKey(item.title, item.artist) === targetKey) return true
  }
  return false
}

function toggleFavorite(favorites, track, stationKey, nowMs) {
  var list = Array.isArray(favorites) ? favorites.slice() : []
  if (!track || typeof track !== "object") return { favorites: list, added: false, coverUuid: "" }

  var normalized = normalizeFavorite({
    title: track.title,
    artist: track.artist,
    album: track.album,
    year: track.year,
    isSong: track.isSong,
    coverUuid: track.coverUuid,
    visual: track.visual,
    coverUrl: track.coverUrl,
    station: track.station || stationKey,
    savedAt: nowMs === undefined || nowMs === null ? Date.now() : nowMs
  }, nowMs)
  if (!normalized) return { favorites: list, added: false, coverUuid: "" }

  var targetKey = favoriteKey(normalized.title, normalized.artist)
  var next = []
  var existed = false
  var removedCoverUuid = ""
  for (var i = 0; i < list.length; i++) {
    var item = list[i]
    if (!item) continue
    if (favoriteKey(item.title, item.artist) === targetKey) {
      existed = true
      removedCoverUuid = extractCoverUuid(item.coverUuid, item.visual, item.coverUrl)
      continue
    }
    next.push(item)
  }

  if (existed) {
    return { favorites: next, added: false, coverUuid: removedCoverUuid || normalized.coverUuid }
  }

  next.unshift(normalized)
  if (next.length > MAX_FAVORITES) next = next.slice(0, MAX_FAVORITES)
  return { favorites: next, added: true, coverUuid: normalized.coverUuid }
}

function removeFavorite(favorites, title, artist) {
  var list = Array.isArray(favorites) ? favorites : []
  var targetKey = favoriteKey(title, artist)
  if (targetKey === "") return list.slice()
  var next = []
  for (var i = 0; i < list.length; i++) {
    var item = list[i]
    if (!item) continue
    if (favoriteKey(item.title, item.artist) === targetKey) continue
    next.push(item)
  }
  return next
}

function isCoverUuidReferenced(favorites, coverUuid) {
  var target = validateUuid(coverUuid)
  if (target === "" || !Array.isArray(favorites)) return false
  for (var i = 0; i < favorites.length; i++) {
    var item = favorites[i]
    if (!item) continue
    if (extractCoverUuid(item.coverUuid, item.visual, item.coverUrl) === target) return true
  }
  return false
}

function formatFavoriteSubtitle(artist, album, year, stationName) {
  var safeArtist = neutralizeMarkup(artist, MAX_ARTIST_LENGTH)
  var albumLine = formatAlbumLine(album, year)
  var safeStation = neutralizeMarkup(stationName, 40)
  var parts = []
  if (safeArtist !== "") parts.push(safeArtist)
  if (albumLine !== "") parts.push(albumLine)
  else if (safeArtist === "" && safeStation !== "") parts.push(safeStation)
  return parts.join(" · ")
}

function formatFavoritesForCopy(favorites) {
  if (!Array.isArray(favorites) || favorites.length === 0) return ""
  var lines = []
  for (var i = 0; i < favorites.length; i++) {
    var item = favorites[i]
    if (!item) continue
    var line = formatCopyText(item.title, item.artist, item.isSong !== false)
    if (line !== "") lines.push(line)
  }
  return lines.join("\n")
}

if (typeof module !== "undefined") {
  module.exports = {
    MAX_RESPONSE_LENGTH: MAX_RESPONSE_LENGTH,
    MIN_REFRESH_SECONDS: MIN_REFRESH_SECONDS,
    MAX_REFRESH_SECONDS: MAX_REFRESH_SECONDS,
    DEFAULT_REFRESH_SECONDS: DEFAULT_REFRESH_SECONDS,
    MIN_BAR_CHARS: MIN_BAR_CHARS,
    MAX_BAR_CHARS: MAX_BAR_CHARS,
    DEFAULT_BAR_CHARS: DEFAULT_BAR_CHARS,
    MAX_TITLE_LENGTH: MAX_TITLE_LENGTH,
    MAX_ARTIST_LENGTH: MAX_ARTIST_LENGTH,
    MAX_ALBUM_LENGTH: MAX_ALBUM_LENGTH,
    MAX_RECENT_TRACKS: MAX_RECENT_TRACKS,
    MAX_FAVORITES: MAX_FAVORITES,
    MAX_FAVORITES_FILE_LENGTH: MAX_FAVORITES_FILE_LENGTH,
    MAX_COVER_FILE_BYTES: MAX_COVER_FILE_BYTES,
    STATIONS: STATIONS,
    resolveStation: resolveStation,
    livemetaUrl: livemetaUrl,
    stationPageUrl: stationPageUrl,
    clampRefreshSeconds: clampRefreshSeconds,
    clampBarChars: clampBarChars,
    neutralizeMarkup: neutralizeMarkup,
    validateUuid: validateUuid,
    extractCoverUuid: extractCoverUuid,
    buildCoverUrl: buildCoverUrl,
    buildCoverThumbnailPath: buildCoverThumbnailPath,
    validateYear: validateYear,
    validateTimestamp: validateTimestamp,
    parseLivemetaResponse: parseLivemetaResponse,
    formatBarLabel: formatBarLabel,
    formatAlbumLine: formatAlbumLine,
    formatCopyText: formatCopyText,
    formatTooltipText: formatTooltipText,
    favoriteKey: favoriteKey,
    normalizeFavorite: normalizeFavorite,
    parseFavoritesJson: parseFavoritesJson,
    serializeFavorites: serializeFavorites,
    isFavorited: isFavorited,
    toggleFavorite: toggleFavorite,
    removeFavorite: removeFavorite,
    isCoverUuidReferenced: isCoverUuidReferenced,
    formatFavoriteSubtitle: formatFavoriteSubtitle,
    formatFavoritesForCopy: formatFavoritesForCopy
  }
}
