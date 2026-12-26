.pragma library

var MIN_POLL_SECONDS = 30
var MAX_POLL_SECONDS = 900
var PULLS_URL = "https://github.com/pulls"
var MAX_PINGS_PER_POLL = 3
var MAX_OPEN = 100
var MAX_MERGED = 50
var MAX_TEXT = 256
var MAX_ANSWER_BYTES = 1024 * 1024
var MAX_ERROR_BYTES = 4096
var AVATAR_URL = /^https:\/\/avatars\.githubusercontent\.com\/[A-Za-z0-9\/._~?=&%-]+$/
var REPO_URL = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/
var PR_URL = /^https:\/\/github\.com\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+\/pull\/\d+$/
var REPO_NAME = /^[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}$/
var NODE_ID = /^[A-Za-z0-9_+\/=-]{1,128}$/
var REINTERPRETED = /[\\<&\x00-\x1f]|:\/\//

var VIEWER_FIELDS = "avatarUrl(size:64) "
  + "open:pullRequests(first:" + MAX_OPEN + ",states:OPEN,orderBy:{field:UPDATED_AT,direction:DESC})"
  + "{nodes{number title url isDraft baseRefName repository{nameWithOwner isPrivate}"
  + " commits(last:1){nodes{commit{oid statusCheckRollup{state}}}}}}"
  + " merged:pullRequests(first:" + MAX_MERGED + ",states:MERGED,orderBy:{field:UPDATED_AT,direction:DESC})"
  + "{nodes{id number title url mergedAt baseRefName repository{nameWithOwner}}}"

function repoParts(projectUrl) {
  var match = String(projectUrl || "").match(/^https:\/\/github\.com\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/)
  return match ? { owner: match[1], name: match[2] } : null
}

function buildQuery(projectUrl) {
  var parts = repoParts(projectUrl)
  var project = parts ? " project:repository(owner:\"" + parts.owner + "\",name:\"" + parts.name + "\"){viewerHasStarred}" : ""
  return "query{viewer{" + VIEWER_FIELDS + "}" + project + "}"
}

function pollCommand(projectUrl, timeoutSeconds, missingExitCode) {
  var script = "command -v gh >/dev/null 2>&1 || exit " + missingExitCode + "; "
    + "{ timeout " + timeoutSeconds + ' gh "$@" 2>&1 >&3 3>&- | head -c ' + MAX_ERROR_BYTES + " >&2; } 3>&1"
    + " | head -c " + MAX_ANSWER_BYTES
  return ["bash", "-o", "pipefail", "-c", script, "bash", "api", "graphql", "-f", "query=" + buildQuery(projectUrl)]
}

function nextPollSeconds(pollSeconds, failedPolls) {
  var failures = Math.max(0, Math.min(10, Math.floor(Number(failedPolls) || 0)))
  return Math.min(MAX_POLL_SECONDS, clampPollSeconds(pollSeconds) * Math.pow(2, failures))
}

function clampPollSeconds(value) {
  var seconds = Math.round(Number(value))
  if (!isFinite(seconds)) return 60
  return Math.min(MAX_POLL_SECONDS, Math.max(MIN_POLL_SECONDS, seconds))
}

function ciState(rollup) {
  switch (rollup) {
  case "PENDING":
  case "EXPECTED":
    return "running"
  case "SUCCESS":
    return "passed"
  case "FAILURE":
  case "ERROR":
    return "failed"
  default:
    return "none"
  }
}

function shortText(value) {
  return typeof value === "string" ? value.slice(0, MAX_TEXT) : ""
}

function pullIdentity(node) {
  var repo = node && node.repository ? node.repository.nameWithOwner : null
  if (typeof repo !== "string" || !REPO_NAME.test(repo)) return null
  if (!Number.isSafeInteger(node.number) || node.number < 1) return null
  return { repo: repo, number: node.number }
}

function parsePulls(text) {
  var data = JSON.parse(text)
  var nodes = data && data.data && data.data.viewer && data.data.viewer.open
    ? data.data.viewer.open.nodes : null
  if (!Array.isArray(nodes)) throw new Error("unexpected answer from GitHub")
  var pulls = []
  var seen = {}
  for (var i = 0; i < Math.min(nodes.length, MAX_OPEN); i++) {
    var node = nodes[i]
    var identity = pullIdentity(node)
    if (!identity) continue
    var key = identity.repo + "#" + identity.number
    if (seen[key]) continue
    seen[key] = true
    var commitNodes = node.commits && Array.isArray(node.commits.nodes) ? node.commits.nodes : []
    var commit = commitNodes.length > 0 && commitNodes[0] ? commitNodes[0].commit : null
    var sha = commit ? shortText(commit.oid) : ""
    pulls.push({
      key: key,
      repo: identity.repo,
      number: identity.number,
      title: shortText(node.title),
      url: isPullUrl(node.url) ? node.url : "",
      draft: node.isDraft === true,
      private: node.repository.isPrivate !== false,
      base: shortText(node.baseRefName),
      sha: sha,
      ci: ciState(sha !== "" && commit.statusCheckRollup ? commit.statusCheckRollup.state : null)
    })
  }
  return pulls
}

function snapshot(pulls, previous, partialAnswer) {
  var seen = {}
  for (var key in previous || {}) if (previous.hasOwnProperty(key)) seen[key] = previous[key]
  for (var i = 0; i < pulls.length; i++) {
    var pull = pulls[i]
    var unknownInPartialAnswer = partialAnswer && (pull.ci === "none" || pull.sha === "")
    if (unknownInPartialAnswer && seen.hasOwnProperty(pull.key)) continue
    seen[pull.key] = { sha: pull.sha, ci: pull.ci }
  }
  return seen
}

function changes(previous, pulls) {
  if (!previous) return []
  var events = []
  for (var i = 0; i < pulls.length; i++) {
    var pull = pulls[i]
    var before = previous.hasOwnProperty(pull.key) ? previous[pull.key] : null
    var sameCommit = before !== null && before.sha === pull.sha
    if (pull.ci === "running") {
      if (!sameCommit || before.ci !== "running") events.push({ kind: "started", pull: pull })
    } else if (pull.ci === "passed" || pull.ci === "failed") {
      if (!sameCommit || before.ci !== pull.ci) events.push({ kind: pull.ci, pull: pull })
    }
  }
  return events
}

function countByState(pulls) {
  var counts = { running: 0, passed: 0, failed: 0, none: 0 }
  for (var i = 0; i < pulls.length; i++) counts[pulls[i].ci]++
  return counts
}

var PRIVATE_PING_BODY = "A pull request in a private repository\nOpen CI Ping to see which one"

function showsAsWritten(text) {
  return !REINTERPRETED.test(text)
}

function notification(event) {
  var pull = event.pull
  var titleLine = pull.title !== "" && showsAsWritten(pull.title) ? "\n" + pull.title : ""
  var body = pull.private ? PRIVATE_PING_BODY : pull.repo + " #" + pull.number + titleLine
  if (event.kind === "started") return { urgency: "low", timeoutMs: 6000, title: "⏳ CI running", body: body }
  if (event.kind === "passed") return { urgency: "normal", timeoutMs: 8000, title: "✅ CI passed", body: body }
  return { urgency: "critical", timeoutMs: 0, title: "❌ CI failed", body: body }
}

function notifications(events) {
  if (events.length <= MAX_PINGS_PER_POLL) return events.map(notification)
  var counts = { started: 0, passed: 0, failed: 0 }
  for (var i = 0; i < events.length; i++) counts[events[i].kind]++
  var parts = []
  if (counts.failed) parts.push(counts.failed + " failed")
  if (counts.passed) parts.push(counts.passed + " passed")
  if (counts.started) parts.push(counts.started + " running")
  var failed = counts.failed > 0
  var icon = failed ? "\u274c" : (counts.passed ? "\u2705" : "\u23f3")
  return [{
    urgency: failed ? "critical" : "normal",
    timeoutMs: failed ? 0 : 8000,
    title: icon + " CI on " + events.length + " pull requests",
    body: parts.join(" · ")
  }]
}

function pingCommand(ping) {
  return ["notify-send", "-a", "CI Ping", "-u", ping.urgency, "-t", String(ping.timeoutMs), "--", ping.title, ping.body]
}

function pingsToSend(events, notifyEnabled, notifyStarted) {
  if (!notifyEnabled) return []
  return notifications(events.filter(function(event) {
    return event.kind !== "started" || notifyStarted
  }))
}

function barLabel(openCount, counts, vertical) {
  var parts = ["\uf407"]
  if (openCount > 0) parts.push(String(openCount))
  if (counts.failed > 0) parts.push("\uf057")
  else if (counts.running > 0) parts.push("\udb81\udd1f")
  return parts.join(vertical ? "\n" : " ")
}

var PANEL_ORDER = { failed: 0, running: 1, passed: 2, none: 3 }
function sortForPanel(pulls) {
  return pulls.map(function(pull, index) { return { pull: pull, index: index } })
    .sort(function(a, b) { return (PANEL_ORDER[a.pull.ci] - PANEL_ORDER[b.pull.ci]) || (a.index - b.index) })
    .map(function(entry) { return entry.pull })
}

var CI_MARK = { failed: "", running: "", passed: "", none: "" }
var CI_LABEL = { failed: "Failed", running: "Running", passed: "Passed", none: "No CI" }
var PULL_ICON_OPEN = ""
var PULL_ICON_DRAFT = ""
var PULL_ICON_MERGED = "\uf419"

function pullIcon(pull) {
  return pull.draft ? PULL_ICON_DRAFT : PULL_ICON_OPEN
}

function pullSubtitle(pull) {
  return pull.repo + " #" + pull.number + (pull.base ? "  → " + pull.base : "") + (pull.draft ? "  ·  draft" : "")
}

var PALETTE_KEYS = {
  red: ["red", "color1"],
  green: ["green", "color2"],
  yellow: ["yellow", "color3"],
  purple: ["magenta", "purple", "color5"]
}

function themePalette(colorsToml) {
  var found = {}
  var lines = String(colorsToml || "").split("\n")
  for (var i = 0; i < lines.length; i++) {
    var match = lines[i].match(/^\s*([A-Za-z0-9_-]+)\s*=\s*["']?(#[0-9A-Fa-f]{6})/)
    if (match) found[match[1]] = match[2]
  }
  var palette = {}
  for (var role in PALETTE_KEYS) {
    palette[role] = ""
    var keys = PALETTE_KEYS[role]
    for (var k = 0; k < keys.length && !palette[role]; k++) palette[role] = found[keys[k]] || ""
  }
  return palette
}

function openUrl(pull) {
  return pull && pull.url ? pull.url : PULLS_URL
}

var MERGED_WINDOW_MS = 24 * 60 * 60 * 1000

function parseMerged(text, nowMs) {
  var data
  try {
    data = JSON.parse(text)
  } catch (parseError) {
    return []
  }
  var nodes = data && data.data && data.data.viewer && data.data.viewer.merged
    ? data.data.viewer.merged.nodes : null
  if (!Array.isArray(nodes)) return []
  var merged = []
  for (var i = 0; i < Math.min(nodes.length, MAX_MERGED); i++) {
    var node = nodes[i]
    var identity = pullIdentity(node)
    if (!identity || typeof node.id !== "string" || !NODE_ID.test(node.id)) continue
    var mergedMs = Date.parse(shortText(node.mergedAt))
    if (!isFinite(mergedMs) || nowMs - mergedMs > MERGED_WINDOW_MS) continue
    merged.push({
      id: node.id,
      repo: identity.repo,
      number: identity.number,
      title: shortText(node.title),
      url: isPullUrl(node.url) ? node.url : "",
      base: shortText(node.baseRefName),
      mergedMs: mergedMs
    })
  }
  return merged.sort(function(a, b) { return b.mergedMs - a.mergedMs })
}

function listOf(value) {
  if (Array.isArray(value)) return value
  if (value && typeof value === "object" && typeof value.length === "number") {
    var list = []
    for (var i = 0; i < value.length; i++) list.push(value[i])
    return list
  }
  return value ? [value] : []
}

function dismissedList(value) {
  var items = listOf(value)
  var entries = []
  for (var i = 0; i < items.length; i++) {
    var item = items[i]
    var saved = item && typeof item.id === "string" && NODE_ID.test(item.id) && typeof item.mergedMs === "number" && isFinite(item.mergedMs)
    if (saved) entries.push({ id: item.id, mergedMs: item.mergedMs })
  }
  return entries
}

function isDismissed(dismissed, id) {
  for (var i = 0; i < dismissed.length; i++) if (dismissed[i].id === id) return true
  return false
}

function withinWindow(merged, nowMs) {
  return merged.filter(function(pull) { return nowMs - pull.mergedMs <= MERGED_WINDOW_MS })
}

function visibleMerged(merged, dismissedValue, nowMs) {
  var dismissed = dismissedList(dismissedValue)
  return withinWindow(merged, nowMs).filter(function(pull) { return !isDismissed(dismissed, pull.id) })
}

function keepDismissed(dismissedValue, pullsToDismiss, nowMs) {
  var kept = withinWindow(dismissedList(dismissedValue), nowMs)
  for (var i = 0; i < pullsToDismiss.length; i++) {
    var pull = pullsToDismiss[i]
    if (!isDismissed(kept, pull.id)) kept.push({ id: pull.id, mergedMs: pull.mergedMs })
  }
  return kept
}

function hasStaleDismissed(dismissedValue, nowMs) {
  return listOf(dismissedValue).length !== keepDismissed(dismissedValue, [], nowMs).length
}

function timeAgo(thenMs, nowMs) {
  var minutes = Math.floor(Math.max(0, nowMs - thenMs) / 60000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return minutes + " min ago"
  return Math.floor(minutes / 60) + " h ago"
}

function mergedSubtitle(pull, nowMs) {
  return pull.repo + " #" + pull.number + " \u00b7 merged" + (pull.base ? " into " + pull.base : "") + " \u00b7 " + timeAgo(pull.mergedMs, nowMs)
}

function panelRows(openPulls, merged, dismissedValue, nowMs) {
  var rows = sortForPanel(openPulls).map(function(pull) { return { kind: "open", pull: pull } })
  var shown = visibleMerged(merged, dismissedValue, nowMs)
  if (shown.length > 0) rows.push({ kind: "header", pull: null })
  for (var i = 0; i < shown.length; i++) rows.push({ kind: "merged", pull: shown[i] })
  return rows
}

function parseViewer(text) {
  var data
  try {
    data = JSON.parse(text)
  } catch (parseError) {
    return { avatarUrl: "" }
  }
  var viewer = data && data.data && data.data.viewer ? data.data.viewer : null
  var avatarUrl = viewer ? shortText(viewer.avatarUrl) : ""
  return { avatarUrl: AVATAR_URL.test(avatarUrl) ? avatarUrl : "" }
}

function repositoryUrl(manifest) {
  var url = manifest ? String(manifest.repository || manifest.homepage || "") : ""
  url = url.replace(/\.git$/, "").replace(/\/$/, "")
  return REPO_URL.test(url) ? url : ""
}

function parseStarred(text) {
  var data
  try {
    data = JSON.parse(text)
  } catch (parseError) {
    return null
  }
  var project = data && data.data ? data.data.project : null
  return project && typeof project.viewerHasStarred === "boolean" ? project.viewerHasStarred : null
}

function isPullUrl(url) {
  return typeof url === "string" && PR_URL.test(url)
}

function argumentUrl(url, projectUrl) {
  return url !== "" && url === projectUrl ? url : PULLS_URL
}

function redirectPage(url) {
  var target = isPullUrl(url) ? url : PULLS_URL
  return "<!doctype html><meta charset=\"utf-8\"><meta name=\"referrer\" content=\"no-referrer\">"
    + "<meta http-equiv=\"refresh\" content=\"0;url=" + target + "\"><title>CI Ping</title>\n"
}
