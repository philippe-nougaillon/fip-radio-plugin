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
  property bool loading: false
  property bool fetchFailed: false
  property bool isSong: true
  property string currentTitle: ""
  property string currentArtist: ""
  property string currentAlbum: ""
  property int currentYear: 0
  property string currentCoverUrl: ""
  property var recentTracks: []
  property double lastUpdatedMs: 0
  property int retryCount: 0
  property bool _fetchSettled: false
  property string copiedText: ""

  // Local optimistic state for autoRefresh so toggling responds immediately
  // and persists to shell.json when hosted in the bar.
  property var autoRefreshOverride: null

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
    function open(): void { root.popupOpen = true }
    function close(): void { root.close() }
    function toggle(): void { root.popupOpen = !root.popupOpen }
    function refresh(): string { root.broadcast("refresh"); return "ok" }
  }

  function formatTrackTime(timestampSec) {
    var sec = Number(timestampSec || 0)
    if (!isFinite(sec) || sec <= 0) return ""
    var locale = Qt.locale(Commons.I18n.formatLocale)
    return Model.neutralizeMarkup(locale.toString(new Date(sec * 1000), locale.timeFormat(Locale.ShortFormat)), 16)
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
    copiedText = strings.t("popup.copied")
    copiedTimer.restart()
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

  Timer {
    id: retryTimer
    interval: 2500
    repeat: false
    onTriggered: root.startFetch()
  }

  Timer {
    id: copiedTimer
    interval: 1800
    repeat: false
    onTriggered: root.copiedText = ""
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
            url: popup.visible && root.currentCoverUrl !== "" ? root.currentCoverUrl : ""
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
          visible: root.copiedText !== "" || root.updatedTimeText !== ""
          text: root.copiedText !== "" ? root.copiedText : root.updatedTimeText
          color: root.copiedText !== "" ? root.foreground : root.dim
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
            readonly property bool rowIsSong: !!(modelData && modelData.isSong)
            readonly property string rowTime: modelData ? root.formatTrackTime(modelData.startSec) : ""

            width: recentSection.width
            height: trackInner.implicitHeight + Style.space(8)
            radius: Style.spacing.labelGap
            color: rowMouse.containsMouse ? Style.selectedFillFor(root.foreground, Commons.Color.accent) : "transparent"
            borderSpec: rowMouse.containsMouse
              ? Border.controlSpec("normal", root.foreground, Commons.Color.accent)
              : Border.none()

            RowLayout {
              id: trackInner
              anchors.left: parent.left
              anchors.right: parent.right
              anchors.verticalCenter: parent.verticalCenter
              anchors.leftMargin: Style.space(8)
              anchors.rightMargin: Style.space(8)
              spacing: Style.space(8)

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
            }

            MouseArea {
              id: rowMouse
              anchors.fill: parent
              hoverEnabled: true
              cursorShape: Qt.PointingHandCursor
              onClicked: root.copyTrack(trackRow.rowTitle, trackRow.rowArtist, trackRow.rowIsSong)
            }

            PanelToolTip {
              visible: rowMouse.containsMouse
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
  }
}
