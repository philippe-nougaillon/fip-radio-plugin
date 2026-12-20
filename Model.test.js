"use strict"

const assert = require("assert")
const fs = require("fs")
const path = require("path")
const Model = require("./Model.js")

const NOW_MS = 1796926200 * 1000

function testResolveStation() {
  assert.strictEqual(Model.resolveStation("fip").id, 7)
  assert.strictEqual(Model.resolveStation("fip_jazz").id, 65)
  assert.strictEqual(Model.resolveStation(" FIP_ROCK ").id, 64)
  assert.strictEqual(Model.resolveStation("../etc/passwd").id, 7)
  assert.strictEqual(Model.resolveStation(null).id, 7)
  assert.strictEqual(Model.livemetaUrl("fip"), "https://api.radiofrance.fr/livemeta/pull/7")
  assert.strictEqual(Model.stationPageUrl("fip"), "https://www.radiofrance.fr/fip/titres-diffuses")
  assert.strictEqual(Model.stationPageUrl("fip_jazz"), "https://www.radiofrance.fr/fip/radio-jazz/titres-diffuses")
}

function testClamps() {
  assert.strictEqual(Model.clampRefreshSeconds(1), 15)
  assert.strictEqual(Model.clampRefreshSeconds(9999), 300)
  assert.strictEqual(Model.clampRefreshSeconds("bad"), 30)
  assert.strictEqual(Model.clampBarChars(2), 16)
  assert.strictEqual(Model.clampBarChars(500), 80)
  assert.strictEqual(Model.clampBarChars(undefined), 42)
}

function testNeutralizeMarkup() {
  const tracker = '<img src="https://example.invalid/tracker">Radio Free Europe'
  const cleaned = Model.neutralizeMarkup(tracker, 120)
  assert.strictEqual(cleaned, "Radio Free Europe")
  assert(!cleaned.includes("<") && !cleaned.includes(">"))

  const encoded = "&lt;script&gt;alert(1)&lt;/script&gt;Miles &amp; Coltrane"
  const cleanedEncoded = Model.neutralizeMarkup(encoded, 120)
  assert.strictEqual(cleanedEncoded, "alert(1) Miles & Coltrane")
  assert(!cleanedEncoded.includes("<") && !cleanedEncoded.includes(">"))

  const entities = "L&#39;album du Club&nbsp;: &quot;Jazz&quot; &#x202e;test"
  const cleanedEntities = Model.neutralizeMarkup(entities, 120)
  assert.strictEqual(cleanedEntities, 'L\'album du Club : "Jazz" test')
  assert(!cleanedEntities.includes("&"))
}

function testCoverUuidValidation() {
  assert.strictEqual(
    Model.buildCoverUrl("f876f093-72e1-4eb3-99ca-80ec79b6b787", ""),
    "https://www.radiofrance.fr/pikapi/images/f876f093-72e1-4eb3-99ca-80ec79b6b787/240x240"
  )
  assert.strictEqual(
    Model.buildCoverUrl("F876F093-72E1-4EB3-99CA-80EC79B6B787", "", "120x120"),
    "https://www.radiofrance.fr/pikapi/images/f876f093-72e1-4eb3-99ca-80ec79b6b787/120x120"
  )
  // Unsupported sizes fall back to 240x240
  assert.strictEqual(
    Model.buildCoverUrl("f876f093-72e1-4eb3-99ca-80ec79b6b787", "", "../evil"),
    "https://www.radiofrance.fr/pikapi/images/f876f093-72e1-4eb3-99ca-80ec79b6b787/240x240"
  )
  assert.strictEqual(
    Model.buildCoverUrl(null, "3bff5a9b-9ce1-49fd-a302-4df81ac318b5"),
    "https://www.radiofrance.fr/pikapi/images/3bff5a9b-9ce1-49fd-a302-4df81ac318b5/240x240"
  )
  assert.strictEqual(
    Model.extractCoverUuid("", "", "https://www.radiofrance.fr/pikapi/images/3bff5a9b-9ce1-49fd-a302-4df81ac318b5/240x240"),
    "3bff5a9b-9ce1-49fd-a302-4df81ac318b5"
  )
  assert.strictEqual(
    Model.extractCoverUuid("", "", "https://evil.invalid/pikapi/images/3bff5a9b-9ce1-49fd-a302-4df81ac318b5/240x240"),
    ""
  )
  assert.strictEqual(
    Model.buildCoverThumbnailPath("/home/user/.local/share/fip-radio/covers/", "F876F093-72E1-4EB3-99CA-80EC79B6B787"),
    "/home/user/.local/share/fip-radio/covers/f876f093-72e1-4eb3-99ca-80ec79b6b787.webp"
  )
  assert.strictEqual(Model.buildCoverThumbnailPath("/tmp/covers", "../../etc/passwd"), "")
  assert.strictEqual(Model.buildCoverThumbnailPath("", "f876f093-72e1-4eb3-99ca-80ec79b6b787"), "")
  // Reject arbitrary URLs and traversal attempts
  assert.strictEqual(Model.buildCoverUrl("https://evil.invalid/x.png", "https://evil.invalid/y.png"), "")
  assert.strictEqual(Model.buildCoverUrl("../secret", ""), "")
}

function testParseSongAndRecent() {
  const payload = JSON.stringify({
    stationId: 7,
    levels: [
      { position: 0, items: ["show_1"] },
      { position: 2, items: ["song_1", "song_2", "song_3"] }
    ],
    steps: {
      show_1: {
        embedType: "expression",
        title: "FIP en direct",
        titleConcept: "FIP",
        start: 1796925600,
        end: 1796929200
      },
      song_1: {
        embedType: "song",
        title: "Cinnamon",
        authors: "Palehound",
        highlightedArtists: ["Palehound"],
        titreAlbum: "Dry food",
        anneeEditionMusique: 2016,
        coverUuid: "5b5e6949-55c7-4921-8ed0-d96d1773cb3d",
        start: 1796925852,
        end: 1796926058
      },
      song_2: {
        embedType: "song",
        title: "<b>Brown Bag</b>",
        authors: "Boogaloo Joe Jones & long session credit list",
        highlightedArtists: ["Boogaloo Joe Jones"],
        titreAlbum: "Right on Brother",
        anneeEditionMusique: 1970,
        coverUuid: "cfe2ea7e-92eb-4140-b1f5-260411f5e75d",
        start: 1796925924,
        end: 1796926225
      },
      song_3: {
        embedType: "song",
        title: '<img src="https://example.invalid/t">Radio free Europe',
        authors: "R.E.M.",
        highlightedArtists: ["R.E.M."],
        titreAlbum: "Murmur",
        anneeEditionMusique: 1983,
        coverUuid: "f876f093-72e1-4eb3-99ca-80ec79b6b787",
        start: 1796926058,
        end: 1796926297
      }
    }
  })

  const parsed = Model.parseLivemetaResponse(payload, NOW_MS)
  assert(parsed && parsed.current)
  assert.strictEqual(parsed.current.isSong, true)
  assert.strictEqual(parsed.current.title, "Radio free Europe")
  assert.strictEqual(parsed.current.artist, "R.E.M.")
  assert.strictEqual(parsed.current.album, "Murmur")
  assert.strictEqual(parsed.current.year, 1983)
  assert.strictEqual(parsed.current.coverUuid, "f876f093-72e1-4eb3-99ca-80ec79b6b787")
  assert.strictEqual(
    parsed.current.coverUrl,
    "https://www.radiofrance.fr/pikapi/images/f876f093-72e1-4eb3-99ca-80ec79b6b787/240x240"
  )
  assert.strictEqual(parsed.recent.length, 2)
  assert.strictEqual(parsed.recent[0].title, "Brown Bag")
  assert.strictEqual(parsed.recent[0].artist, "Boogaloo Joe Jones")
  assert.strictEqual(parsed.recent[0].coverUuid, "cfe2ea7e-92eb-4140-b1f5-260411f5e75d")
  assert.strictEqual(parsed.recent[1].title, "Cinnamon")
  assert.strictEqual(parsed.recent[1].coverUuid, "5b5e6949-55c7-4921-8ed0-d96d1773cb3d")
}

function testParseShowFallback() {
  const payload = JSON.stringify({
    stationId: 7,
    levels: [{ position: 1, items: ["ep_0", "ep_1"] }],
    steps: {
      ep_0: {
        embedType: "expression",
        title: "Club Jazzafip du mercredi",
        titleConcept: "Club Jazzafip ",
        visual: "49243ea3-f00c-45a5-8f8f-6a3a903da604",
        start: 1796839200,
        end: 1796842800
      },
      ep_1: {
        embedType: "expression",
        title: "Des standards pas standards",
        titleConcept: "Club Jazzafip ",
        visual: "3bff5a9b-9ce1-49fd-a302-4df81ac318b5",
        start: 1796925600,
        end: 1796929200
      }
    }
  })

  const parsed = Model.parseLivemetaResponse(payload, NOW_MS)
  assert(parsed && parsed.current)
  assert.strictEqual(parsed.current.isSong, false)
  assert.strictEqual(parsed.current.title, "Des standards pas standards")
  assert.strictEqual(parsed.current.artist, "Club Jazzafip")
  assert.strictEqual(
    Model.formatBarLabel(parsed.current.title, parsed.current.artist, parsed.current.isSong, 42),
    "Club Jazzafip · Des standards pas standar…"
  )
}

function testOversizedAndMalformedResponses() {
  const huge = "x".repeat(Model.MAX_RESPONSE_LENGTH + 1)
  assert.strictEqual(Model.parseLivemetaResponse(huge, NOW_MS), null)
  assert.strictEqual(Model.parseLivemetaResponse("{invalid", NOW_MS), null)
  assert.strictEqual(Model.parseLivemetaResponse("{}", NOW_MS), null)
}

function testTooltipSafetySink() {
  const tooltip = Model.formatTooltipText(
    "<b>FIP</b>",
    '<img src="https://example.invalid/x">Track',
    '<a href="https://evil.invalid">Artist</a>',
    "<i>Album</i>",
    1983,
    true,
    false
  )
  assert(!tooltip.includes("<") && !tooltip.includes(">"))
  assert(tooltip.includes("FIP"))
  assert(tooltip.includes("Track"))
  assert(tooltip.includes("Artist"))
  assert(tooltip.includes("Album"))
  assert(tooltip.includes("1983"))
}

function testFavoritesToggleAndDedupe() {
  let favs = []
  const uuidA = "f876f093-72e1-4eb3-99ca-80ec79b6b787"
  const uuidB = "5b5e6949-55c7-4921-8ed0-d96d1773cb3d"
  const trackA = {
    title: "Radio free Europe",
    artist: "R.E.M.",
    album: "Murmur",
    year: 1983,
    isSong: true,
    coverUuid: uuidA
  }
  const res1 = Model.toggleFavorite(favs, trackA, "fip_rock", NOW_MS)
  assert.strictEqual(res1.added, true)
  assert.strictEqual(res1.coverUuid, uuidA)
  assert.strictEqual(res1.favorites.length, 1)
  assert.strictEqual(res1.favorites[0].station, "fip_rock")
  assert.strictEqual(res1.favorites[0].stationName, "FIP Rock")
  assert.strictEqual(res1.favorites[0].coverUuid, uuidA)
  assert.strictEqual(res1.favorites[0].savedAt, NOW_MS)
  assert.strictEqual(Model.isFavorited(res1.favorites, "radio free europe", "r.e.m."), true)
  assert.strictEqual(Model.isCoverUuidReferenced(res1.favorites, uuidA), true)

  const trackB = {
    title: "Cinnamon",
    artist: "Palehound",
    album: "Dry food",
    year: 2016,
    isSong: true,
    coverUrl: "https://www.radiofrance.fr/pikapi/images/" + uuidB + "/240x240"
  }
  const res2 = Model.toggleFavorite(res1.favorites, trackB, "fip", NOW_MS + 1000)
  assert.strictEqual(res2.added, true)
  assert.strictEqual(res2.coverUuid, uuidB)
  assert.strictEqual(res2.favorites.length, 2)
  assert.strictEqual(res2.favorites[0].title, "Cinnamon")
  assert.strictEqual(res2.favorites[0].coverUuid, uuidB)
  assert.strictEqual(res2.favorites[1].title, "Radio free Europe")

  // Second track sharing uuidB keeps cover referenced when one is removed
  const res2b = Model.toggleFavorite(res2.favorites, {
    title: "Another Song",
    artist: "Palehound",
    album: "Dry food",
    year: 2016,
    isSong: true,
    coverUuid: uuidB
  }, "fip", NOW_MS + 1500)
  assert.strictEqual(Model.isCoverUuidReferenced(res2b.favorites, uuidB), true)
  const afterRemoveOne = Model.removeFavorite(res2b.favorites, "Another Song", "Palehound")
  assert.strictEqual(Model.isCoverUuidReferenced(afterRemoveOne, uuidB), true)

  // Toggling an existing track removes it and reports its coverUuid
  const res3 = Model.toggleFavorite(res2.favorites, { title: "RADIO FREE EUROPE", artist: "R.E.M." }, "fip", NOW_MS + 2000)
  assert.strictEqual(res3.added, false)
  assert.strictEqual(res3.coverUuid, uuidA)
  assert.strictEqual(res3.favorites.length, 1)
  assert.strictEqual(res3.favorites[0].title, "Cinnamon")
  assert.strictEqual(Model.isFavorited(res3.favorites, "Radio free Europe", "R.E.M."), false)
  assert.strictEqual(Model.isCoverUuidReferenced(res3.favorites, uuidA), false)

  // Explicit removal
  const res4 = Model.removeFavorite(res3.favorites, "Cinnamon", "Palehound")
  assert.strictEqual(res4.length, 0)
  assert.strictEqual(Model.isCoverUuidReferenced(res4, uuidB), false)
}

function testFavoritesSerializationAndSafety() {
  const validUuid = "cfe2ea7e-92eb-4140-b1f5-260411f5e75d"
  const maliciousJson = JSON.stringify([
    {
      title: '<img src="https://example.invalid/t">Brown Bag',
      artist: '<a href="https://evil.invalid">Boogaloo Joe Jones</a>',
      album: '<b>Right on Brother</b>',
      year: 1970,
      isSong: true,
      coverUuid: validUuid.toUpperCase(),
      station: "../../etc/passwd",
      savedAt: NOW_MS
    },
    {
      title: "brown bag",
      artist: "boogaloo joe jones",
      album: "Duplicate should be skipped",
      year: 1970,
      isSong: true,
      station: "fip",
      savedAt: NOW_MS
    },
    {
      title: "Legacy Track Without Cover",
      artist: "Some Artist",
      coverUuid: "../../etc/passwd",
      coverUrl: "https://evil.invalid/tracker.png",
      savedAt: NOW_MS
    },
    {
      title: "",
      artist: "",
      savedAt: NOW_MS
    }
  ])

  const parsed = Model.parseFavoritesJson(maliciousJson, NOW_MS)
  assert.strictEqual(parsed.length, 2)
  assert.strictEqual(parsed[0].title, "Brown Bag")
  assert.strictEqual(parsed[0].artist, "Boogaloo Joe Jones")
  assert.strictEqual(parsed[0].album, "Right on Brother")
  assert.strictEqual(parsed[0].coverUuid, validUuid)
  assert.strictEqual(parsed[0].station, "fip")
  assert.strictEqual(parsed[0].stationName, "FIP")
  assert(!parsed[0].title.includes("<") && !parsed[0].artist.includes("<"))
  assert.strictEqual(parsed[1].title, "Legacy Track Without Cover")
  assert.strictEqual(parsed[1].coverUuid, "")

  // Round-trip serialization
  const serialized = Model.serializeFavorites(parsed)
  const reparsed = Model.parseFavoritesJson(serialized, NOW_MS)
  assert.strictEqual(reparsed.length, 2)
  assert.strictEqual(reparsed[0].title, "Brown Bag")
  assert.strictEqual(reparsed[0].coverUuid, validUuid)
  assert.strictEqual(reparsed[1].coverUuid, "")

  // Malformed and oversized files
  assert.deepStrictEqual(Model.parseFavoritesJson("{bad json", NOW_MS), [])
  assert.deepStrictEqual(Model.parseFavoritesJson("{}", NOW_MS), [])
  assert.deepStrictEqual(Model.parseFavoritesJson("x".repeat(Model.MAX_FAVORITES_FILE_LENGTH + 1), NOW_MS), [])

  // Subtitle and copy formatting
  assert.strictEqual(
    Model.formatFavoriteSubtitle("R.E.M.", "Murmur", 1983, "FIP"),
    "R.E.M. · Murmur (1983)"
  )
  assert.strictEqual(
    Model.formatFavoriteSubtitle("", "", 0, "FIP Jazz"),
    "FIP Jazz"
  )
  assert.strictEqual(
    Model.formatFavoritesForCopy([
      { title: "Brown Bag", artist: "Boogaloo Joe Jones", isSong: true },
      { title: "Cinnamon", artist: "Palehound", isSong: true }
    ]),
    "Brown Bag — Boogaloo Joe Jones\nCinnamon — Palehound"
  )
}

function testI18nCatalogs() {
  const i18nDir = path.join(__dirname, "i18n")
  const files = fs.readdirSync(i18nDir).filter((f) => f.endsWith(".json")).sort()
  assert(files.includes("en.json"))
  assert(files.includes("fr.json"))
  assert(files.includes("de.json"))
  assert(files.includes("es.json"))
  assert(files.includes("ar.json"))

  const en = JSON.parse(fs.readFileSync(path.join(i18nDir, "en.json"), "utf8"))
  const enKeys = Object.keys(en).sort()
  const requiredPlurals = {
    en: ["one", "other"],
    fr: ["one", "other"],
    de: ["one", "other"],
    es: ["one", "many", "other"],
    ar: ["zero", "one", "two", "few", "many", "other"]
  }

  for (const file of files) {
    const code = file.replace(/\.json$/, "")
    const cat = JSON.parse(fs.readFileSync(path.join(i18nDir, file), "utf8"))
    assert.deepStrictEqual(Object.keys(cat).sort(), enKeys, `Key mismatch in ${file}`)
    for (const key of enKeys) {
      if (typeof en[key] === "string") {
        assert.strictEqual(typeof cat[key], "string", `${file}:${key} must be a string`)
        assert(cat[key].length > 0, `${file}:${key} must not be empty`)
        const expectedPlaceholders = (en[key].match(/%\d+/g) || []).sort()
        const actualPlaceholders = (cat[key].match(/%\d+/g) || []).sort()
        assert.deepStrictEqual(actualPlaceholders, expectedPlaceholders, `Placeholder mismatch in ${file}:${key}`)
      } else {
        assert.strictEqual(typeof cat[key], "object", `${file}:${key} must be a plural object`)
        for (const form of requiredPlurals[code] || ["other"]) {
          assert.strictEqual(typeof cat[key][form], "string", `${file}:${key}.${form} missing`)
          assert(cat[key][form].length > 0, `${file}:${key}.${form} must not be empty`)
        }
      }
    }
  }
}

testResolveStation()
testClamps()
testNeutralizeMarkup()
testCoverUuidValidation()
testParseSongAndRecent()
testParseShowFallback()
testOversizedAndMalformedResponses()
testTooltipSafetySink()
testFavoritesToggleAndDedupe()
testFavoritesSerializationAndSafety()
testI18nCatalogs()

console.log("All phil.fip-radio Model tests passed!")
