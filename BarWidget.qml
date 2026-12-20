import QtQuick
import QtQuick.Layouts
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Commons as Commons
import qs.Ui
import "Model.js" as Model

BarWidget {
  id: root
  moduleName: "phil.fip-radio"
  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  Commons.Translations {
    id: strings
    directory: Qt.resolvedUrl("i18n")
  }

  property bool popupOpen: false
  property string activeTab: "live"
  property bool loading: false
  property bool fetchFailed: false
  property bool isSong: true
  property string currentTitle: ""
  property string currentArtist: ""
  property string currentAlbum: ""
  property int currentYear: 0
  property string currentCoverUuid: ""
  property string currentCoverUrl: ""
  property var recentTracks: []
  property var favorites: []
  property double lastUpdatedMs: 0
  property int retryCount: 0
  property bool _fetchSettled: false
  property bool _favoritesDirReady: false
  property string _pendingFavoritesJson: ""
  property string _lastWrittenFavoritesJson: ""
  property var _coverDownloadQueue: []
  property string _activeCoverDownloadUuid: ""
  property var _attemptedMissingCovers: ({})
  property string feedbackText: ""

  // Local optimistic state for autoRefresh so toggling responds immediately
  // and persists to shell.json when hosted in the bar.
  property var autoRefreshOverride: null

  readonly property string favoritesDir: {
    var xdg = Quickshell.env("XDG_DATA_HOME")
    var base = xdg && xdg !== "" ? xdg : (Quickshell.env("HOME") + "/.local/share")
    return base + "/fip-radio"
  }
  readonly property string favoritesPath: favoritesDir + "/favorites.json"
  readonly property string coversDir: favoritesDir + "/covers"

  readonly property var stationInfo: Model.resolveStation(setting("station", "fip"))
  readonly property bool autoRefresh: autoRefreshOverride !== null
    ? autoRefreshOverride === true
    : setting("autoRefresh", true) !== false
  readonly property int refreshSeconds: Model.clampRefreshSeconds(setting("refreshSeconds", Model.DEFAULT_REFRESH_SECONDS))
  readonly property int maxChars: Model.clampBarChars(setting("maxChars", Model.DEFAULT_BAR_CHARS))

  readonly property color foreground: Commons.Color.popups.text
  readonly property color urgent: bar ? bar.urgent : Commons.Color.urgent
  readonly property color dim: Util.alpha(foreground, 0.65)
  readonly property color subtle: Util.alpha(foreground, 0.82)
  readonly property string fontFamily: bar ? bar.fontFamily : Style.font.family

  readonly property string safeTitle: Model.neutralizeMarkup(currentTitle, Model.MAX_TITLE_LENGTH)
  readonly property string safeArtist: Model.neutralizeMarkup(currentArtist, Model.MAX_ARTIST_LENGTH)
  readonly property string safeAlbumLine: Model.formatAlbumLine(currentAlbum, currentYear)
  readonly property bool currentIsFavorited: Model.isFavorited(root.favorites, root.safeTitle, root.safeArtist)

  readonly property string barDisplayText: {
    var trackLabel = Model.formatBarLabel(safeTitle, safeArtist, root.isSong, root.maxChars)
    if (trackLabel !== "") return trackLabel
    if (root.loading) return strings.t("bar.loading")
    if (root.fetchFailed) return strings.t("bar.offline")
    return strings.t("bar.idle")
  }

  readonly property string barTooltip: Model.formatTooltipText(
    root.stationInfo.name,
    root.safeTitle,
    root.safeArtist,
    root.currentAlbum,
    root.currentYear,
    root.isSong,
    root.fetchFailed,
    function(k, fb) { return strings.t(k, fb) }
  )

  readonly property string statusBadgeText: {
    if (root.fetchFailed && root.safeTitle === "") return strings.t("popup.offline")
    if (root.loading && root.safeTitle === "") return strings.t("popup.loading")
    return root.isSong ? strings.t("popup.onAir") : strings.t("popup.liveShow")
  }

  readonly property string updatedTimeText: {
    if (root.lastUpdatedMs <= 0) return ""
    var locale = Qt.locale(Commons.I18n.formatLocale)
    var formatted = locale.toString(new Date(root.lastUpdatedMs), locale.timeFormat(Locale.ShortFormat))
    return Model.neutralizeMarkup(strings.t("popup.updatedAt").arg(formatted), 60)
  }

  readonly property string autoRefreshDetailText: root.autoRefresh
    ? Model.neutralizeMarkup(
        strings.t("popup.autoRefreshOn").arg(Commons.I18n.formatNumber(root.refreshSeconds)),
        80
      )
    : Model.neutralizeMarkup(strings.t("popup.autoRefreshOff"), 80)

  function close() {
    popupOpen = false
  }

  ShellIpc {
    target: root.moduleName === "phil.fip-radio" ? "phil.fip-radio" : ""
    function open(): void { root.activeTab = "live"; root.popupOpen = true }
    function close(): void { root.close() }
    function toggle(): void { root.popupOpen = !root.popupOpen }
    function refresh(): string { root.broadcast("refresh"); return "ok" }
    function favorite(): string { return root.toggleCurrentFavorite() }
    function favorites(): void { root.activeTab = "favorites"; root.popupOpen = true }
  }

  function formatTrackTime(timestampSec) {
    var sec = Number(timestampSec || 0)
    if (!isFinite(sec) || sec <= 0) return ""
    var locale = Qt.locale(Commons.I18n.formatLocale)
    return Model.neutralizeMarkup(locale.toString(new Date(sec * 1000), locale.timeFormat(Locale.ShortFormat)), 16)
  }

  function formatSavedDate(timestampMs) {
    var ms = Number(timestampMs || 0)
    if (!isFinite(ms) || ms <= 0) return ""
    var locale = Qt.locale(Commons.I18n.formatLocale)
    return Model.neutralizeMarkup(locale.toString(new Date(ms), locale.dateFormat(Locale.ShortFormat)), 24)
  }

  function showFeedback(message) {
    feedbackText = Model.neutralizeMarkup(message, 60)
    feedbackTimer.restart()
  }

  function saveFavorites() {
    var serialized = Model.serializeFavorites(root.favorites)
    root._lastWrittenFavoritesJson = serialized
    if (root._favoritesDirReady) {
      favoritesFile.setText(serialized)
      return
    }
    root._pendingFavoritesJson = serialized
    if (!mkdirProc.running) {
      mkdirProc.command = ["mkdir", "-p", "--", root.favoritesDir]
      mkdirProc.running = true
    }
  }

  function enqueueCoverDownload(rawUuid) {
    var uuid = Model.validateUuid(rawUuid)
    if (uuid === "") return
    if (root._activeCoverDownloadUuid === uuid) return
    if (root._coverDownloadQueue.indexOf(uuid) !== -1) return
    var nextQueue = root._coverDownloadQueue.slice()
    nextQueue.push(uuid)
    root._coverDownloadQueue = nextQueue
    root.drainCoverDownloadQueue()
  }

  function requestMissingCover(rawUuid) {
    var uuid = Model.validateUuid(rawUuid)
    if (uuid === "") return
    if (root._attemptedMissingCovers[uuid]) return
    var nextMap = Object.assign({}, root._attemptedMissingCovers)
    nextMap[uuid] = true
    root._attemptedMissingCovers = nextMap
    root.enqueueCoverDownload(uuid)
  }

  function drainCoverDownloadQueue() {
    if (coverDownloadProc.running) return
    if (!Array.isArray(root._coverDownloadQueue) || root._coverDownloadQueue.length === 0) return
    var nextQueue = root._coverDownloadQueue.slice()
    var uuid = Model.validateUuid(nextQueue.shift())
    root._coverDownloadQueue = nextQueue
    if (uuid === "") {
      Qt.callLater(root.drainCoverDownloadQueue)
      return
    }
    var destPath = Model.buildCoverThumbnailPath(root.coversDir, uuid)
    var url = Model.buildCoverUrl(uuid, "", "120x120")
    if (destPath === "" || url === "") {
      Qt.callLater(root.drainCoverDownloadQueue)
      return
    }
    root._activeCoverDownloadUuid = uuid
    coverDownloadProc.command = [
      "sh", "-c",
      "mkdir -p -- \"$1\" && [ -s \"$2\" ] && exit 0; tmp=\"$2.tmp.$$\"; if curl -fsS --proto =https --tlsv1.2 --max-time 8 --max-filesize \"$4\" -o \"$tmp\" -- \"$3\" && [ -s \"$tmp\" ]; then mv -f -- \"$tmp\" \"$2\"; else rm -f -- \"$tmp\"; exit 1; fi",
      "sh",
      root.coversDir,
      destPath,
      url,
      String(Model.MAX_COVER_FILE_BYTES)
    ]
    coverDownloadProc.running = true
  }

  function deleteCachedCoverIfUnused(rawUuid) {
    var uuid = Model.validateUuid(rawUuid)
    if (uuid === "") return
    if (Model.isCoverUuidReferenced(root.favorites, uuid)) return
    var destPath = Model.buildCoverThumbnailPath(root.coversDir, uuid)
    if (destPath === "") return
    Util.execArgv(["rm", "-f", "--", destPath])
  }

  function toggleFavoriteTrack(track) {
    var result = Model.toggleFavorite(root.favorites, track, root.stationInfo.key, Date.now())
    root.favorites = result.favorites
    root.saveFavorites()
    if (result.added && result.coverUuid !== "") {
      root.enqueueCoverDownload(result.coverUuid)
    } else if (!result.added && result.coverUuid !== "") {
      root.deleteCachedCoverIfUnused(result.coverUuid)
    }
    root.showFeedback(result.added ? strings.t("popup.addedToFavorites") : strings.t("popup.removedFromFavorites"))
    return result.added
  }

  function toggleCurrentFavorite() {
    if (root.safeTitle === "") return "empty"
    var added = root.toggleFavoriteTrack({
      title: root.safeTitle,
      artist: root.safeArtist,
      album: root.currentAlbum,
      year: root.currentYear,
      isSong: root.isSong,
      coverUuid: root.currentCoverUuid,
      coverUrl: root.currentCoverUrl
    })
    return added ? "added" : "removed"
  }

  function removeFavoriteTrack(title, artist, coverUuid) {
    var targetCoverUuid = Model.validateUuid(coverUuid)
    if (targetCoverUuid === "") {
      var targetKey = Model.favoriteKey(title, artist)
      for (var i = 0; i < root.favorites.length; i++) {
        var item = root.favorites[i]
        if (item && Model.favoriteKey(item.title, item.artist) === targetKey) {
          targetCoverUuid = Model.validateUuid(item.coverUuid)
          break
        }
      }
    }
    root.favorites = Model.removeFavorite(root.favorites, title, artist)
    root.saveFavorites()
    if (targetCoverUuid !== "") {
      root.deleteCachedCoverIfUnused(targetCoverUuid)
    }
    root.showFeedback(strings.t("popup.removedFromFavorites"))
  }

  function copyAllFavorites() {
    var payload = Model.formatFavoritesForCopy(root.favorites)
    if (payload === "") return
    Util.execArgv(["wl-copy", "--", payload])
    root.showFeedback(strings.t("popup.copiedAll"))
  }

  function toggleAutoRefresh() {
    var next = !root.autoRefresh
    root.autoRefreshOverride = next
    if (root.bar && root.bar.shell && typeof root.bar.shell.updateEntryInline === "function") {
      const entry = { id: root.moduleName }
      if (root.settings && typeof root.settings === "object") {
        for (const key in root.settings) {
          if (key !== "id") entry[key] = root.settings[key]
        }
      }
      entry.autoRefresh = next
      root.bar.shell.updateEntryInline(root.moduleName, entry)
    }
    if (next && root.safeTitle === "") root.refresh()
  }

  function refresh() {
    retryCount = 0
    retryTimer.stop()
    startFetch()
  }

  function startFetch() {
    if (fetchProc.running) return
    _fetchSettled = false
    loading = true
    fetchProc.command = [
      "curl",
      "-fsS",
      "--proto", "=https",
      "--tlsv1.2",
      "--max-time", "8",
      "--max-filesize", String(Model.MAX_RESPONSE_LENGTH),
      Model.livemetaUrl(root.stationInfo.key)
    ]
    fetchProc.running = true
  }

  function scheduleRetry() {
    if (retryCount >= 2) {
      loading = false
      fetchFailed = true
      return
    }
    retryCount++
    retryTimer.restart()
  }

  function copyTrack(title, artist, isSongItem) {
    var payload = Model.formatCopyText(title, artist, isSongItem)
    if (payload === "") return
    Util.execArgv(["wl-copy", "--", payload])
    root.showFeedback(strings.t("popup.copied"))
  }

  function openStationPage() {
    var url = Model.stationPageUrl(root.stationInfo.key)
    Util.execArgv(["xdg-open", url])
    root.close()
  }

  onSettingsChanged: {
    if (settings && settings.autoRefresh !== undefined && autoRefreshOverride !== null) {
      if ((settings.autoRefresh !== false) === autoRefreshOverride) {
        autoRefreshOverride = null
      }
    }
  }

  onStationInfoChanged: Qt.callLater(refresh)

  onPopupOpenChanged: {
    if (popupOpen && (root.safeTitle === "" || (Date.now() - root.lastUpdatedMs > 15000))) {
      root.refresh()
    }
  }

  Process {
    id: fetchProc
    stdout: StdioCollector {
      waitForEnd: true
      onStreamFinished: {
        if (root._fetchSettled) return
        root._fetchSettled = true
        var raw = String(text || "").trim()
        if (!raw) {
          root.scheduleRetry()
          return
        }
        var parsed = Model.parseLivemetaResponse(raw, Date.now())
        if (!parsed || !parsed.current) {
          root.scheduleRetry()
          return
        }
        root.isSong = parsed.current.isSong
        root.currentTitle = parsed.current.title
        root.currentArtist = parsed.current.artist
        root.currentAlbum = parsed.current.album
        root.currentYear = parsed.current.year
        root.currentCoverUuid = parsed.current.coverUuid
        root.currentCoverUrl = parsed.current.coverUrl
        root.recentTracks = parsed.recent
        root.lastUpdatedMs = Date.now()
        root.loading = false
        root.fetchFailed = false
        root.retryCount = 0
      }
    }
    onExited: function(exitCode) {
      if (exitCode !== 0 && !root._fetchSettled) {
        root._fetchSettled = true
        root.scheduleRetry()
      }
    }
  }

  FileView {
    id: favoritesFile
    path: root.favoritesPath
    watchChanges: true
    atomicWrites: true
    printErrors: false
    onLoaded: {
      var raw = String(text() || "")
      root._favoritesDirReady = true
      if (root._lastWrittenFavoritesJson !== "" && raw === root._lastWrittenFavoritesJson) return
      root.favorites = Model.parseFavoritesJson(raw, Date.now())
    }
    onLoadFailed: {
      // Keep any in-memory favorites if the file has not been created yet.
    }
    onFileChanged: reload()
  }

  Process {
    id: mkdirProc
    onExited: function(exitCode) {
      if (exitCode === 0) {
        root._favoritesDirReady = true
        if (root._pendingFavoritesJson !== "") {
          var payload = root._pendingFavoritesJson
          root._pendingFavoritesJson = ""
          favoritesFile.setText(payload)
        }
      }
    }
  }

  Process {
    id: coverDownloadProc
    onExited: function(exitCode) {
      root._activeCoverDownloadUuid = ""
      Qt.callLater(root.drainCoverDownloadQueue)
    }
  }

  Timer {
    id: retryTimer
    interval: 2500
    repeat: false
    onTriggered: root.startFetch()
  }

  Timer {
    id: feedbackTimer
    interval: 1800
    repeat: false
    onTriggered: root.feedbackText = ""
  }

  Timer {
    id: refreshTimer
    interval: root.refreshSeconds * 1000
    running: root.autoRefresh && (!root.bar || !root.bar.sessionLocked)
    repeat: true
    triggeredOnStart: true
    onTriggered: root.refresh()
  }

  Component.onCompleted: {
    if (!root.autoRefresh && root.currentTitle === "" && !root.fetchFailed) {
      root.refresh()
    }
  }

  WidgetButton {
    id: button
    anchors.fill: parent
    bar: root.bar
    centerFigures: false
    text: root.vertical ? "󰐹" : ("󰐹  " + root.barDisplayText)
    active: root.fetchFailed && root.safeTitle === ""
    dimmed: root.loading && root.safeTitle === ""
    tooltipText: root.popupOpen ? "" : root.barTooltip

    onPressed: function(mouseButton) {
      if (mouseButton === Qt.RightButton || mouseButton === Qt.MiddleButton) {
        root.refresh()
      } else {
        root.popupOpen = !root.popupOpen
      }
    }
  }

  PopupCard {
    id: popup
    anchorItem: root
    bar: root.bar
    owner: root
    open: root.popupOpen
    contentWidth: popup.fittedContentWidth(Style.space(340))
    contentHeight: popup.fittedContentHeight(column.implicitHeight)

    Column {
      id: column
      width: parent.width
      spacing: Style.space(10)

      RowLayout {
        width: parent.width
        spacing: Style.space(6)

        Button {
          Layout.fillWidth: true
          Layout.preferredWidth: 1
          iconText: "󰐹"
          text: Model.neutralizeMarkup(strings.t("popup.tabLive"), 40)
          selected: root.activeTab === "live"
          bordered: true
          foreground: root.foreground
          accent: Commons.Color.accent
          fontFamily: root.fontFamily
          fontSize: Style.font.bodySmall
          onClicked: root.activeTab = "live"
        }

        Button {
          Layout.fillWidth: true
          Layout.preferredWidth: 1
          iconText: "󰋑"
          text: Model.neutralizeMarkup(
            root.favorites.length > 0
              ? strings.t("popup.tabFavoritesCount").arg(Commons.I18n.formatNumber(root.favorites.length))
              : strings.t("popup.tabFavorites"),
            40
          )
          selected: root.activeTab === "favorites"
          bordered: true
          foreground: root.foreground
          accent: Commons.Color.accent
          fontFamily: root.fontFamily
          fontSize: Style.font.bodySmall
          onClicked: root.activeTab = "favorites"
        }
      }

      Column {
        id: liveView
        visible: root.activeTab === "live"
        width: parent.width
        spacing: Style.space(10)

        Row {
          spacing: Style.space(10)
          width: parent.width

          BorderSurface {
            width: Style.space(64)
            height: Style.space(64)
            radius: Style.spacing.labelGap
            color: Style.normalFillFor(root.foreground, Commons.Color.accent)
            borderSpec: Border.controlSpec("normal", root.foreground, Commons.Color.accent)

            SizedImage {
              id: coverArt
              anchors.fill: parent
              anchors.margins: Style.space(2)
              crop: true
              cache: false
              url: popup.visible && root.activeTab === "live" && root.currentCoverUrl !== "" ? root.currentCoverUrl : ""
              visible: String(url) !== ""
            }

            PlainText {
              anchors.centerIn: parent
              visible: coverArt.status !== Image.Ready
              text: "󰐹"
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.displayLarge
            }
          }

          Column {
            spacing: Style.space(3)
            width: parent.width - Style.space(74)

            PlainText {
              text: root.stationInfo.name + " · " + root.statusBadgeText
              color: root.fetchFailed && root.safeTitle === "" ? root.urgent : root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              elide: Text.ElideRight
              width: parent.width
            }

            PlainText {
              text: root.safeTitle !== ""
                ? root.safeTitle
                : (root.loading
                    ? strings.t("popup.loading")
                    : (root.fetchFailed ? strings.t("popup.error") : strings.t("popup.empty")))
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.subtitle
              font.bold: true
              wrapMode: Text.WordWrap
              maximumLineCount: 2
              elide: Text.ElideRight
              width: parent.width
            }

            PlainText {
              text: root.safeArtist
              color: root.subtle
              font.family: root.fontFamily
              font.pixelSize: Style.font.bodySmall
              elide: Text.ElideRight
              width: parent.width
              visible: text !== ""
            }

            PlainText {
              text: root.safeAlbumLine
              color: root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              elide: Text.ElideRight
              width: parent.width
              visible: text !== ""
            }
          }
        }

        RowLayout {
          width: parent.width
          spacing: Style.space(6)

          PanelActionButton {
            iconText: root.currentIsFavorited ? "󰋑" : "󰋕"
            foreground: root.currentIsFavorited ? Commons.Color.accent : root.foreground
            hoverColor: Commons.Color.accent
            fontFamily: root.fontFamily
            enabled: root.safeTitle !== ""
            tooltipText: Model.neutralizeMarkup(
              root.currentIsFavorited ? strings.t("popup.removeFavoriteTooltip") : strings.t("popup.addFavoriteTooltip"),
              80
            )
            onClicked: root.toggleCurrentFavorite()
          }

          PanelActionButton {
            iconText: root.loading ? "󰦖" : "󰑐"
            foreground: root.foreground
            fontFamily: root.fontFamily
            enabled: !root.loading
            tooltipText: Model.neutralizeMarkup(strings.t("popup.refreshTooltip"), 80)
            onClicked: root.refresh()
          }

          PanelActionButton {
            iconText: "󰆏"
            foreground: root.foreground
            fontFamily: root.fontFamily
            enabled: root.safeTitle !== ""
            tooltipText: Model.neutralizeMarkup(strings.t("popup.copyTooltip"), 80)
            onClicked: root.copyTrack(root.safeTitle, root.safeArtist, root.isSong)
          }

          PanelActionButton {
            iconText: "󰏌"
            foreground: root.foreground
            fontFamily: root.fontFamily
            tooltipText: Model.neutralizeMarkup(strings.t("popup.openPageTooltip"), 80)
            onClicked: root.openStationPage()
          }

          Item {
            Layout.fillWidth: true
          }

          PlainText {
            visible: root.feedbackText !== "" || root.updatedTimeText !== ""
            text: root.feedbackText !== "" ? root.feedbackText : root.updatedTimeText
            color: root.feedbackText !== "" ? root.foreground : root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            Layout.alignment: Qt.AlignVCenter
          }
        }

        PanelSeparator {
          visible: root.recentTracks.length > 0
          foreground: root.foreground
        }

        Column {
          id: recentSection
          visible: root.recentTracks.length > 0
          width: parent.width
          spacing: Style.space(6)

          PanelSectionHeader {
            width: parent.width
            text: Model.neutralizeMarkup(strings.t("popup.recentlyPlayed"), 60)
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          Repeater {
            model: root.recentTracks

            BorderSurface {
              id: trackRow
              required property var modelData
              readonly property string rowTitle: modelData ? Model.neutralizeMarkup(modelData.title, Model.MAX_TITLE_LENGTH) : ""
              readonly property string rowArtist: modelData ? Model.neutralizeMarkup(modelData.artist, Model.MAX_ARTIST_LENGTH) : ""
              readonly property string rowAlbum: modelData ? Model.neutralizeMarkup(modelData.album, Model.MAX_ALBUM_LENGTH) : ""
              readonly property int rowYear: modelData ? Model.validateYear(modelData.year) : 0
              readonly property bool rowIsSong: !!(modelData && modelData.isSong)
              readonly property string rowCoverUuid: modelData ? Model.extractCoverUuid(modelData.coverUuid, "", modelData.coverUrl) : ""
              readonly property string rowTime: modelData ? root.formatTrackTime(modelData.startSec) : ""
              readonly property bool rowFavorited: Model.isFavorited(root.favorites, rowTitle, rowArtist)
              property bool favHovered: false

              width: recentSection.width
              height: trackInner.implicitHeight + Style.space(8)
              radius: Style.spacing.labelGap
              color: (rowMouse.containsMouse || favHovered) ? Style.selectedFillFor(root.foreground, Commons.Color.accent) : "transparent"
              borderSpec: (rowMouse.containsMouse || favHovered)
                ? Border.controlSpec("normal", root.foreground, Commons.Color.accent)
                : Border.none()

              MouseArea {
                id: rowMouse
                anchors.fill: parent
                hoverEnabled: true
                cursorShape: Qt.PointingHandCursor
                onClicked: root.copyTrack(trackRow.rowTitle, trackRow.rowArtist, trackRow.rowIsSong)
              }

              RowLayout {
                id: trackInner
                anchors.left: parent.left
                anchors.right: parent.right
                anchors.verticalCenter: parent.verticalCenter
                anchors.leftMargin: Style.space(8)
                anchors.rightMargin: Style.space(6)
                spacing: Style.space(6)

                ColumnLayout {
                  Layout.fillWidth: true
                  spacing: Style.space(1)

                  PlainText {
                    Layout.fillWidth: true
                    text: trackRow.rowTitle
                    color: root.foreground
                    font.family: root.fontFamily
                    font.pixelSize: Style.font.bodySmall
                    elide: Text.ElideRight
                  }

                  PlainText {
                    Layout.fillWidth: true
                    visible: text !== ""
                    text: trackRow.rowArtist
                    color: root.dim
                    font.family: root.fontFamily
                    font.pixelSize: Style.font.caption
                    elide: Text.ElideRight
                  }
                }

                PlainText {
                  visible: trackRow.rowTime !== ""
                  text: trackRow.rowTime
                  color: root.dim
                  font.family: root.fontFamily
                  font.pixelSize: Style.font.caption
                  Layout.alignment: Qt.AlignVCenter
                }

                PanelActionButton {
                  iconText: trackRow.rowFavorited ? "󰋑" : "󰋕"
                  foreground: trackRow.rowFavorited ? Commons.Color.accent : root.dim
                  hoverColor: Commons.Color.accent
                  fontFamily: root.fontFamily
                  tooltipText: Model.neutralizeMarkup(
                    trackRow.rowFavorited ? strings.t("popup.removeFavoriteTooltip") : strings.t("popup.addFavoriteTooltip"),
                    80
                  )
                  Layout.alignment: Qt.AlignVCenter
                  onHovered: function(h) { trackRow.favHovered = h }
                  onClicked: root.toggleFavoriteTrack({
                    title: trackRow.rowTitle,
                    artist: trackRow.rowArtist,
                    album: trackRow.rowAlbum,
                    year: trackRow.rowYear,
                    isSong: trackRow.rowIsSong,
                    coverUuid: trackRow.rowCoverUuid
                  })
                }
              }

              PanelToolTip {
                visible: rowMouse.containsMouse && !trackRow.favHovered
                text: Model.neutralizeMarkup(strings.t("popup.clickToCopy"), 80)
                fontFamily: root.fontFamily
              }
            }
          }
        }

        PanelSeparator {
          foreground: root.foreground
        }

        RowLayout {
          width: parent.width
          spacing: Style.space(8)

          ColumnLayout {
            Layout.fillWidth: true
            spacing: Style.space(1)

            PlainText {
              Layout.fillWidth: true
              text: strings.t("popup.autoRefresh")
              color: root.foreground
              font.family: root.fontFamily
              font.pixelSize: Style.font.bodySmall
              elide: Text.ElideRight
            }

            PlainText {
              Layout.fillWidth: true
              text: root.autoRefreshDetailText
              color: root.dim
              font.family: root.fontFamily
              font.pixelSize: Style.font.caption
              elide: Text.ElideRight
            }
          }

          ToggleSwitch {
            checked: root.autoRefresh
            busy: false
            foreground: root.foreground
            onToggled: root.toggleAutoRefresh()
          }
        }
      }

      Column {
        id: favoritesView
        visible: root.activeTab === "favorites"
        width: parent.width
        spacing: Style.space(8)

        RowLayout {
          width: parent.width
          spacing: Style.space(6)

          PanelSectionHeader {
            Layout.fillWidth: true
            text: Model.neutralizeMarkup(
              strings.tn("popup.favoritesCount", root.favorites.length).arg(Commons.I18n.formatNumber(root.favorites.length)),
              60
            )
            foreground: root.foreground
            fontFamily: root.fontFamily
          }

          PlainText {
            visible: root.feedbackText !== ""
            text: root.feedbackText
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
            Layout.alignment: Qt.AlignVCenter
          }

          PanelActionButton {
            iconText: "󰆏"
            foreground: root.foreground
            fontFamily: root.fontFamily
            enabled: root.favorites.length > 0
            tooltipText: Model.neutralizeMarkup(strings.t("popup.copyAllFavoritesTooltip"), 80)
            onClicked: root.copyAllFavorites()
          }
        }

        Column {
          visible: root.favorites.length === 0
          width: parent.width
          spacing: Style.space(4)
          topPadding: Style.space(12)
          bottomPadding: Style.space(12)

          PlainText {
            anchors.horizontalCenter: parent.horizontalCenter
            text: "󰋕"
            color: root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.displayLarge
          }

          PlainText {
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            text: strings.t("popup.noFavorites")
            color: root.foreground
            font.family: root.fontFamily
            font.pixelSize: Style.font.bodySmall
          }

          PlainText {
            width: parent.width
            horizontalAlignment: Text.AlignHCenter
            wrapMode: Text.WordWrap
            text: strings.t("popup.noFavoritesHint")
            color: root.dim
            font.family: root.fontFamily
            font.pixelSize: Style.font.caption
          }
        }

        Flickable {
          id: favFlickable
          visible: root.favorites.length > 0
          width: parent.width
          height: Math.min(favListColumn.implicitHeight, Style.space(260))
          contentWidth: width
          contentHeight: favListColumn.implicitHeight
          clip: true
          interactive: false
          boundsBehavior: Flickable.StopAtBounds

          WheelScroll {
            flickable: favFlickable
          }

          Column {
            id: favListColumn
            width: favFlickable.width
            spacing: Style.space(4)

            Repeater {
              model: root.favorites

              BorderSurface {
                id: favRow
                required property var modelData
                readonly property string rowTitle: modelData ? Model.neutralizeMarkup(modelData.title, Model.MAX_TITLE_LENGTH) : ""
                readonly property string rowArtist: modelData ? Model.neutralizeMarkup(modelData.artist, Model.MAX_ARTIST_LENGTH) : ""
                readonly property bool rowIsSong: !modelData || modelData.isSong !== false
                readonly property string rowCoverUuid: modelData ? Model.extractCoverUuid(modelData.coverUuid, "", modelData.coverUrl) : ""
                readonly property string rowCoverPath: rowCoverUuid !== "" ? Model.buildCoverThumbnailPath(root.coversDir, rowCoverUuid) : ""
                readonly property string rowSubtitle: modelData
                  ? Model.formatFavoriteSubtitle(modelData.artist, modelData.album, modelData.year, modelData.stationName)
                  : ""
                readonly property string rowDate: modelData ? root.formatSavedDate(modelData.savedAt) : ""
                property bool removeHovered: false

                width: favListColumn.width
                height: Math.max(favInner.implicitHeight, Style.space(36)) + Style.space(8)
                radius: Style.spacing.labelGap
                color: (favRowMouse.containsMouse || removeHovered) ? Style.selectedFillFor(root.foreground, Commons.Color.accent) : "transparent"
                borderSpec: (favRowMouse.containsMouse || removeHovered)
                  ? Border.controlSpec("normal", root.foreground, Commons.Color.accent)
                  : Border.none()

                MouseArea {
                  id: favRowMouse
                  anchors.fill: parent
                  hoverEnabled: true
                  cursorShape: Qt.PointingHandCursor
                  onClicked: root.copyTrack(favRow.rowTitle, favRow.rowArtist, favRow.rowIsSong)
                }

                RowLayout {
                  id: favInner
                  anchors.left: parent.left
                  anchors.right: parent.right
                  anchors.verticalCenter: parent.verticalCenter
                  anchors.leftMargin: Style.space(6)
                  anchors.rightMargin: Style.space(6)
                  spacing: Style.space(8)

                  BorderSurface {
                    Layout.preferredWidth: Style.space(36)
                    Layout.preferredHeight: Style.space(36)
                    Layout.alignment: Qt.AlignVCenter
                    radius: Style.spacing.labelGap
                    color: Style.normalFillFor(root.foreground, Commons.Color.accent)
                    borderSpec: Border.controlSpec("normal", root.foreground, Commons.Color.accent)

                    SizedImage {
                      id: favCover
                      anchors.fill: parent
                      anchors.margins: Style.space(1)
                      crop: true
                      cache: false
                      url: popup.visible
                        && root.activeTab === "favorites"
                        && favRow.rowCoverPath !== ""
                        && root._activeCoverDownloadUuid !== favRow.rowCoverUuid
                        ? Util.fileUrl(favRow.rowCoverPath)
                        : ""
                      visible: String(url) !== ""
                      onStatusChanged: {
                        if (status === Image.Error && favRow.rowCoverUuid !== "") {
                          root.requestMissingCover(favRow.rowCoverUuid)
                        }
                      }
                    }

                    PlainText {
                      anchors.centerIn: parent
                      visible: favCover.status !== Image.Ready
                      text: "󰐹"
                      color: root.dim
                      font.family: root.fontFamily
                      font.pixelSize: Style.font.body
                    }
                  }

                  ColumnLayout {
                    Layout.fillWidth: true
                    spacing: Style.space(1)

                    PlainText {
                      Layout.fillWidth: true
                      text: favRow.rowTitle
                      color: root.foreground
                      font.family: root.fontFamily
                      font.pixelSize: Style.font.bodySmall
                      elide: Text.ElideRight
                    }

                    PlainText {
                      Layout.fillWidth: true
                      visible: text !== ""
                      text: favRow.rowSubtitle
                      color: root.dim
                      font.family: root.fontFamily
                      font.pixelSize: Style.font.caption
                      elide: Text.ElideRight
                    }
                  }

                  PlainText {
                    visible: favRow.rowDate !== ""
                    text: favRow.rowDate
                    color: root.dim
                    font.family: root.fontFamily
                    font.pixelSize: Style.font.caption
                    Layout.alignment: Qt.AlignVCenter
                  }

                  PanelActionButton {
                    iconText: "󰅖"
                    foreground: root.dim
                    hoverColor: root.urgent
                    fontFamily: root.fontFamily
                    tooltipText: Model.neutralizeMarkup(strings.t("popup.removeFavoriteTooltip"), 80)
                    Layout.alignment: Qt.AlignVCenter
                    onHovered: function(h) { favRow.removeHovered = h }
                    onClicked: root.removeFavoriteTrack(favRow.rowTitle, favRow.rowArtist, favRow.rowCoverUuid)
                  }
                }

                PanelToolTip {
                  visible: favRowMouse.containsMouse && !favRow.removeHovered
                  text: Model.neutralizeMarkup(strings.t("popup.clickToCopy"), 80)
                  fontFamily: root.fontFamily
                }
              }
            }
          }
        }
      }
    }
  }
}
