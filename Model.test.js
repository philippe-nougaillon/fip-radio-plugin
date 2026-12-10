"use strict"

const assert = require("assert")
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
    Model.buildCoverUrl(null, "3bff5a9b-9ce1-49fd-a302-4df81ac318b5"),
    "https://www.radiofrance.fr/pikapi/images/3bff5a9b-9ce1-49fd-a302-4df81ac318b5/240x240"
  )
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
  assert.strictEqual(
    parsed.current.coverUrl,
    "https://www.radiofrance.fr/pikapi/images/f876f093-72e1-4eb3-99ca-80ec79b6b787/240x240"
  )
  assert.strictEqual(parsed.recent.length, 2)
  assert.strictEqual(parsed.recent[0].title, "Brown Bag")
  assert.strictEqual(parsed.recent[0].artist, "Boogaloo Joe Jones")
  assert.strictEqual(parsed.recent[1].title, "Cinnamon")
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

testResolveStation()
testClamps()
testNeutralizeMarkup()
testCoverUuidValidation()
testParseSongAndRecent()
testParseShowFallback()
testOversizedAndMalformedResponses()
testTooltipSafetySink()

console.log("All phil.fip-radio Model tests passed!")
