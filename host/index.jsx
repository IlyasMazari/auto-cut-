/** Mazari AutoCut host — ES3. Requires HostJSON. */
var MAZ_TICKS = 254016000000, MAZ_BP = "__AutoCut_Backup_", MAZ_TRASH = "__AutoCut_Trash_", MAZ_BIN = "_AutoCut_Backups";
function mazJson(ok, message, data) {
  var p = { ok: !!ok, message: message ? String(message) : "" }; if (data !== undefined) p.data = data;
  if (typeof HostJSON !== "undefined" && HostJSON && HostJSON.stringify) { try { return HostJSON.stringify(p); } catch (e) {} }
  return ok ? '{"ok":true,"message":"ok"}' : '{"ok":false,"message":"error"}';
}
function mazParse(text) {
  if (text === undefined || text === null || text === "") return {};
  if (typeof text === "object") return text;
  if (typeof HostJSON !== "undefined" && HostJSON && HostJSON.parse) { try { return HostJSON.parse(String(text)); } catch (e) { throw new Error("Invalid JSON"); } }
  throw new Error("HostJSON missing");
}
/** Live CEP progress via PlugPlug CSXSEvent (safe no-op if unavailable). */
function mazEmitProgress(pct, label) {
  try {
    var n = Math.round(Number(pct));
    if (isNaN(n)) n = 0;
    if (n < 0) n = 0;
    if (n > 100) n = 100;
    var payload = null;
    try {
      if (typeof HostJSON !== "undefined" && HostJSON && HostJSON.stringify) {
        payload = HostJSON.stringify({ pct: n, label: label ? String(label) : "" });
      }
    } catch (js) { payload = null; }
    if (!payload) {
      payload = '{"pct":' + n + ',"label":"' + String(label || "").replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"}';
    }
    if (typeof ExternalObject === "undefined") return;
    try {
      if (typeof $ !== "undefined" && $ && $.global && $.global.__mazPlugPlug === undefined) {
        try { $.global.__mazPlugPlug = new ExternalObject("lib:PlugPlugExternalObject"); }
        catch (eo) { $.global.__mazPlugPlug = false; }
      }
    } catch (initEo) {}
    var plugOk = false;
    try { plugOk = !!(typeof $ !== "undefined" && $ && $.global && $.global.__mazPlugPlug); } catch (po) { plugOk = false; }
    if (!plugOk) return;
    if (typeof CSXSEvent === "undefined") return;
    var ev = new CSXSEvent();
    ev.type = "com.mazari.autocut.progress";
    ev.data = payload;
    ev.dispatch();
  } catch (e) {}
}
function mazSec(t, fb) {
  try {
    if (t === undefined || t === null) return fb;
    if (typeof t.secs === "number" && !isNaN(t.secs)) return t.secs;
    if (typeof t.seconds === "number" && !isNaN(t.seconds)) return t.seconds;
    if (t.seconds !== undefined) { var n = Number(t.seconds); if (!isNaN(n)) return n; }
    if (typeof t.getSeconds === "function") return Number(t.getSeconds());
    if (t.ticks !== undefined) { var tk = Number(t.ticks); if (!isNaN(tk)) return tk / MAZ_TICKS; }
    var asNum = Number(t); if (!isNaN(asNum)) return asNum > 86400 ? asNum / MAZ_TICKS : asNum;
  } catch (e) {}
  return fb;
}
function mazTicksOf(t) {
  try {
    if (t === undefined || t === null) return null;
    if (t.ticks !== undefined && t.ticks !== null) { var tk = Number(t.ticks); if (!isNaN(tk)) return tk; }
  } catch (e) {}
  var s = mazSec(t, NaN); if (!isNaN(s)) return Math.round(s * MAZ_TICKS);
  return null;
}
function mazTrackItemNodeId(item) {
  try { if (item && item.nodeId !== undefined && item.nodeId !== null) return String(item.nodeId); } catch (e) {}
  return "";
}
function mazPath(clip) {
  try { if (clip && clip.projectItem && typeof clip.projectItem.getMediaPath === "function") return String(clip.projectItem.getMediaPath() || ""); } catch (e) {}
  return "";
}
function mazNormPath(p) {
  var s = String(p || ""), out = "", i, ch;
  for (i = 0; i < s.length; i++) {
    ch = s.charAt(i);
    if (ch === "\\") out += "/";
    else out += ch;
  }
  try { out = out.toLowerCase(); } catch (e) {}
  return out;
}
function mazProjectItemNodeId(clip) {
  try {
    if (clip && clip.projectItem && clip.projectItem.nodeId !== undefined && clip.projectItem.nodeId !== null) {
      return String(clip.projectItem.nodeId);
    }
  } catch (e) {}
  return "";
}
function mazFps(seq) {
  try { var tb = Number(seq.timebase); if (!isNaN(tb) && tb > 0) return MAZ_TICKS / tb; } catch (e) {}
  try {
    var s = seq.getSettings();
    if (s && s.videoFrameRate) {
      var fr = s.videoFrameRate;
      if (typeof fr.seconds === "number" && fr.seconds > 0) return 1 / fr.seconds;
      if (fr.ticks) { var tpf = Number(fr.ticks); if (tpf > 0) return MAZ_TICKS / tpf; }
      if (typeof fr === "number" && fr > 0) return fr;
    }
  } catch (e2) {}
  return 25;
}
function mazSeqDur(seq) { try { var raw = Number(seq.end); if (!isNaN(raw)) return raw > 86400 ? raw / MAZ_TICKS : raw; } catch (e) {} return 0; }
function mazInList(list, idx) { var n = Number(idx), i; if (!list || isNaN(n)) return false; for (i = 0; i < list.length; i++) if (Number(list[i]) === n) return true; return false; }
function mazKeys(map) { var out = [], k; for (k in map) if (map.hasOwnProperty(k) && map[k]) { var n = Number(k); if (!isNaN(n)) out.push(n); } out.sort(function (a, b) { return a - b; }); return out; }
function mazUfFind(p, x) { while (p[x] !== x) { p[x] = p[p[x]]; x = p[x]; } return x; }
/**
 * Port of autocut_ref autoCutProbeClipAudioStreamIndex — read the real
 * embedded 0:a:N index from Premiere TrackItem / ProjectItem / components / XMP.
 * Returns >= 0 on success, -1 when unknown.
 */
function mazProbeClipAudioStreamIndex(clip) {
  if (!clip) return -1;
  var propNames = ["audioStreamIndex", "sourceAudioStreamIndex", "mediaStreamIndex", "streamIndex", "audioChannelIndex"];
  var pi;
  for (pi = 0; pi < propNames.length; pi++) {
    try {
      if (clip[propNames[pi]] !== undefined && clip[propNames[pi]] !== null) {
        var direct = Number(clip[propNames[pi]]);
        if (!isNaN(direct) && direct >= 0) return Math.floor(direct);
      }
    } catch (dErr) {}
    try {
      if (clip.projectItem && clip.projectItem[propNames[pi]] !== undefined && clip.projectItem[propNames[pi]] !== null) {
        var fromPi = Number(clip.projectItem[propNames[pi]]);
        if (!isNaN(fromPi) && fromPi >= 0) return Math.floor(fromPi);
      }
    } catch (pErr) {}
  }
  try {
    if (clip.components && clip.components.numItems) {
      var ci;
      for (ci = 0; ci < clip.components.numItems; ci++) {
        try {
          var comp = clip.components[ci];
          if (!comp) continue;
          var cName = "";
          try { cName = String(comp.displayName || comp.matchName || ""); } catch (nErr) {}
          if (cName && cName.toLowerCase().indexOf("channel") !== -1) {
            if (comp.properties && comp.properties.numItems) {
              var pri;
              for (pri = 0; pri < comp.properties.numItems; pri++) {
                try {
                  var prop = comp.properties[pri];
                  if (!prop) continue;
                  var pName = "";
                  try { pName = String(prop.displayName || ""); } catch (pnErr) {}
                  if (pName && (pName.toLowerCase().indexOf("stream") !== -1 ||
                      pName.toLowerCase().indexOf("channel") !== -1 ||
                      pName.toLowerCase().indexOf("source") !== -1)) {
                    var pv = Number(prop.getValue ? prop.getValue() : prop);
                    if (!isNaN(pv) && pv >= 0 && pv < 32) return Math.floor(pv);
                  }
                } catch (propErr) {}
              }
            }
          }
        } catch (compErr) {}
      }
    }
  } catch (compScanErr) {}
  var metaBlobs = [];
  try {
    if (clip.projectItem && typeof clip.projectItem.getProjectMetadata === "function") {
      metaBlobs.push(String(clip.projectItem.getProjectMetadata() || ""));
    }
  } catch (m1) {}
  try {
    if (clip.projectItem && typeof clip.projectItem.getXMPMetadata === "function") {
      metaBlobs.push(String(clip.projectItem.getXMPMetadata() || ""));
    }
  } catch (m2) {}
  var mi;
  for (mi = 0; mi < metaBlobs.length; mi++) {
    var blob = metaBlobs[mi];
    if (!blob) continue;
    var match = blob.match(/AudioStream(?:Number|Index)[^0-9]*([0-9]+)/i);
    if (!match) match = blob.match(/StreamIndex[^0-9]*([0-9]+)/i);
    if (!match) match = blob.match(/AudioChannel(?:Type|Index|Number)?[^0-9]*([0-9]+)/i);
    if (!match) match = blob.match(/Column\.Intrinsic\.AudioChannel[^0-9]*([0-9]+)/i);
    if (match) {
      var parsed = Number(match[1]);
      if (!isNaN(parsed) && parsed >= 0) return Math.floor(parsed);
    }
  }
  return -1;
}
/**
 * Assign sourceAudioStreamIndex: prefer Premiere-probed index; else rank
 * overlapping same-mediaPath clips by ascending track index (A5 < A6 → 0, 1).
 * Probed clips are never overwritten by the track-order heuristic.
 */
function mazAssignStreams(clips) {
  var byPath = {}, i, j, k, path;
  for (i = 0; i < clips.length; i++) {
    path = String(clips[i].mediaPath || "");
    var probed = clips[i].probedStreamIndex;
    if (probed === undefined || probed === null) probed = -1;
    probed = Number(probed);
    if (!isNaN(probed) && probed >= 0) {
      clips[i].sourceAudioStreamIndex = Math.floor(probed);
      clips[i].streamAssignMethod = "premiere-probe";
    } else {
      clips[i].sourceAudioStreamIndex = 0;
      clips[i].streamAssignMethod = "pending";
    }
    if (!path) continue;
    if (!byPath[path]) byPath[path] = [];
    byPath[path].push(i);
  }
  for (path in byPath) {
    if (!byPath.hasOwnProperty(path)) continue;
    var idxs = byPath[path], parent = [];
    for (i = 0; i < idxs.length; i++) parent[i] = i;
    for (i = 0; i < idxs.length; i++) for (j = i + 1; j < idxs.length; j++) {
      var A = clips[idxs[i]], B = clips[idxs[j]];
      if (A.startSeconds < (B.endSeconds + 0.25) && B.startSeconds < (A.endSeconds + 0.25)) {
        parent[mazUfFind(parent, j)] = mazUfFind(parent, i);
      }
    }
    var clusters = {};
    for (i = 0; i < idxs.length; i++) {
      k = mazUfFind(parent, i);
      if (!clusters[k]) clusters[k] = [];
      clusters[k].push(idxs[i]);
    }
    for (k in clusters) {
      if (!clusters.hasOwnProperty(k)) continue;
      var members = clusters[k], trackSet = {}, tOrder = [], t;
      for (i = 0; i < members.length; i++) trackSet[clips[members[i]].trackIndex] = true;
      for (t in trackSet) if (trackSet.hasOwnProperty(t)) tOrder.push(Number(t));
      tOrder.sort(function (a, b) { return a - b; });
      var map = {};
      for (i = 0; i < tOrder.length; i++) map[tOrder[i]] = i;
      for (i = 0; i < members.length; i++) {
        if (clips[members[i]].streamAssignMethod === "premiere-probe") continue;
        var ti = Number(clips[members[i]].trackIndex);
        clips[members[i]].sourceAudioStreamIndex = map[ti] !== undefined ? map[ti] : 0;
        clips[members[i]].streamAssignMethod = "track-order";
      }
    }
  }
}
/**
 * Locate a TrackItem on one kind (video|audio).
 * mode "exact": object identity or track-item nodeId only (autocut_ref style).
 * mode "ticks": start.ticks + end.ticks — used only when scanning videoTracks for
 * linked items so A/V pairs that share timeline bounds are not forced equal.
 */
function mazLocateItemOnKind(seq, item, kind, mode) {
  if (!seq || !item) return null;
  var wantNode = mazTrackItemNodeId(item);
  var wantS = mazTicksOf(item.start), wantE = mazTicksOf(item.end);
  var n = mazNumTracks(seq, kind), ti, ci, tr, clip;
  for (ti = 0; ti < n; ti++) {
    tr = mazDom(seq, kind, ti); if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        clip = tr.clips[ci]; if (!clip) continue;
        if (mode === "exact" || mode === "any") {
          if (clip === item) return { kind: kind, index: ti };
          if (wantNode) {
            var cn = mazTrackItemNodeId(clip);
            if (cn && cn === wantNode) return { kind: kind, index: ti };
          }
        }
        if (mode === "ticks" || mode === "any") {
          if (wantS !== null && wantE !== null) {
            var cs = mazTicksOf(clip.start), ce = mazTicksOf(clip.end);
            if (cs !== null && ce !== null && cs === wantS && ce === wantE) {
              return { kind: kind, index: ti };
            }
          }
        }
      } catch (e) {}
    }
  }
  return null;
}
function mazFindTrackForItem(seq, item) {
  if (!seq || !item) return null;
  // Pass 1 (ref parity): identity / nodeId — video then audio (never ticks yet).
  var found = mazLocateItemOnKind(seq, item, "video", "exact") || mazLocateItemOnKind(seq, item, "audio", "exact");
  if (found) return found;
  // Pass 2: ticks. Prefer video so linked video is not mislabeled as audio when
  // A/V clips share identical start/end (the old audio-first scan caused isoV=[]).
  found = mazLocateItemOnKind(seq, item, "video", "ticks");
  if (found) return found;
  return mazLocateItemOnKind(seq, item, "audio", "ticks");
}
/**
 * Tier 1 — Explicit Premiere link via clip.getLinkedItems().
 * Linked items are matched against videoTracks by nodeId OR (start.ticks,end.ticks)
 * without requiring video bounds to equal the source audio clip's bounds.
 */
function mazFindLinked(seq, clip) {
  var aMap = {}, vMap = {};
  if (!clip || typeof clip.getLinkedItems !== "function") return { audio: [], video: [], method: "none" };
  var linked = null; try { linked = clip.getLinkedItems(); } catch (e) { return { audio: [], video: [], method: "none" }; }
  if (!linked) return { audio: [], video: [], method: "none" };
  var count = 0, useAt = false, li, item, loc;
  try {
    if (linked.numItems !== undefined) { count = Number(linked.numItems) || 0; useAt = typeof linked.getItemAt === "function"; }
    else if (linked.length !== undefined) count = Number(linked.length) || 0;
  } catch (e2) { return { audio: [], video: [], method: "none" }; }
  for (li = 0; li < count; li++) {
    try { item = useAt ? linked.getItemAt(li) : linked[li]; } catch (e3) { item = null; }
    if (!item) continue;
    // Video first: exact (identity/nodeId), then ticks on videoTracks only.
    loc = mazLocateItemOnKind(seq, item, "video", "exact");
    if (!loc) loc = mazLocateItemOnKind(seq, item, "video", "ticks");
    if (loc) { vMap[loc.index] = true; continue; }
    // Audio: exact then ticks.
    loc = mazLocateItemOnKind(seq, item, "audio", "exact");
    if (!loc) loc = mazLocateItemOnKind(seq, item, "audio", "ticks");
    if (loc) aMap[loc.index] = true;
  }
  return { audio: mazKeys(aMap), video: mazKeys(vMap), method: "linked" };
}
/**
 * Tier 2 — Media / source fallback.
 * Same projectItem.nodeId or normalized getMediaPath(), overlapping timeline range.
 * kind: "video" | "audio". excludeTrackIdx skips the active audio track when scanning siblings.
 */
function mazFindTracksByMediaOverlap(seq, aClip, kind, excludeTrackIdx) {
  var map = {};
  if (!seq || !aClip) return mazKeys(map);
  var aStart = mazSec(aClip.start, NaN), aEnd = mazSec(aClip.end, NaN);
  if (isNaN(aStart) || isNaN(aEnd) || !(aEnd > aStart)) return mazKeys(map);
  var aPiNode = mazProjectItemNodeId(aClip);
  var aPath = mazNormPath(mazPath(aClip));
  if (!aPiNode && !aPath) return mazKeys(map);
  var n = mazNumTracks(seq, kind), ti, ci, tr, other, skip = excludeTrackIdx !== undefined && excludeTrackIdx !== null ? Number(excludeTrackIdx) : NaN;
  for (ti = 0; ti < n; ti++) {
    if (!isNaN(skip) && ti === skip) continue;
    tr = mazDom(seq, kind, ti); if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        other = tr.clips[ci]; if (!other) continue;
        var sameSource = false;
        if (aPiNode) {
          var oPiNode = mazProjectItemNodeId(other);
          if (oPiNode && oPiNode === aPiNode) sameSource = true;
        }
        if (!sameSource && aPath) {
          var oPath = mazNormPath(mazPath(other));
          if (oPath && oPath === aPath) sameSource = true;
        }
        if (!sameSource) continue;
        var oStart = mazSec(other.start, NaN), oEnd = mazSec(other.end, NaN);
        if (isNaN(oStart) || isNaN(oEnd)) continue;
        // Overlap: other.end > a.start && other.start < a.end
        if (oEnd > aStart && oStart < aEnd) map[ti] = true;
      } catch (e) {}
    }
  }
  return mazKeys(map);
}
function mazFindVideoByMediaOverlap(seq, aClip) {
  return mazFindTracksByMediaOverlap(seq, aClip, "video", null);
}
function mazFindAudioByMediaOverlap(seq, aClip, excludeTrackIdx) {
  return mazFindTracksByMediaOverlap(seq, aClip, "audio", excludeTrackIdx);
}
/**
 * Build the cut group for an analysis audio track.
 * Official Silences 1:1 default: target audio + linked video only.
 * Tier-2 sibling-audio media-overlap is opt-in via cutSiblingAudio (default false).
 */
function mazCharGroup(seq, trackIdx, cutSiblingAudio) {
  var aMap = {}, vMap = {}, ti = Number(trackIdx), method = "none";
  var allowSiblingAudio = !!cutSiblingAudio;
  aMap[ti] = true;
  try {
    var tr = mazDom(seq, "audio", ti), c;
    if (tr && tr.clips) for (c = 0; c < tr.clips.numItems; c++) {
      var clip = tr.clips[c]; if (!clip) continue;
      var selfLoc = mazFindTrackForItem(seq, clip);
      if (!selfLoc || selfLoc.kind !== "audio" || Number(selfLoc.index) !== ti) continue;
      // Tier 1: explicit Premiere links (autocut_ref autoCutCollectLinkedTrackSet parity)
      var linked = mazFindLinked(seq, clip), i;
      for (i = 0; i < linked.video.length; i++) vMap[linked.video[i]] = true;
      for (i = 0; i < linked.audio.length; i++) aMap[linked.audio[i]] = true;
      if (linked.video.length || linked.audio.length) method = "linked";
      // Tier 2 video: if still no V, resolve by shared media + timeline overlap
      if (mazKeys(vMap).length === 0) {
        var fallbackV = mazFindVideoByMediaOverlap(seq, clip), fi;
        for (fi = 0; fi < fallbackV.length; fi++) vMap[fallbackV[fi]] = true;
        if (fallbackV.length) method = method === "linked" ? "linked+media" : "media";
      }
      // Tier 2 audio: sibling A from same source media + overlap (Official off by default)
      if (allowSiblingAudio) {
        var fallbackA = mazFindAudioByMediaOverlap(seq, clip, ti), ai;
        for (ai = 0; ai < fallbackA.length; ai++) aMap[fallbackA[ai]] = true;
        if (fallbackA.length) method = method === "none" ? "media" : (method.indexOf("media") >= 0 ? method : method + "+media");
      }
    }
  } catch (e) {}
  return { audio: mazKeys(aMap), video: mazKeys(vMap), method: method };
}
function mazTc(seconds, fps) {
  if (!fps || fps <= 0 || isNaN(fps)) fps = 25;
  var fpsRounded = Math.round(fps); if (fpsRounded < 1) fpsRounded = 25;
  var totalFrames = Math.round(Number(seconds) * fps); if (totalFrames < 0) totalFrames = 0;
  var ff = totalFrames % fpsRounded, totalSecs = Math.floor(totalFrames / fpsRounded);
  var ss = totalSecs % 60, totalMins = Math.floor(totalSecs / 60), mm = totalMins % 60, hh = Math.floor(totalMins / 60);
  function p2(n) { n = Math.floor(Math.abs(n) || 0); return (n < 10 ? "0" : "") + n; }
  return p2(hh) + ":" + p2(mm) + ":" + p2(ss) + ":" + p2(ff);
}
function mazDom(seq, kind, idx) { try { var c = kind === "video" ? seq.videoTracks : seq.audioTracks; return c ? c[Number(idx)] : null; } catch (e) { return null; } }
function mazQe(qeSeq, kind, idx) {
  try {
    if (kind === "video") return typeof qeSeq.getVideoTrackAt === "function" ? qeSeq.getVideoTrackAt(Number(idx)) : null;
    return typeof qeSeq.getAudioTrackAt === "function" ? qeSeq.getAudioTrackAt(Number(idx)) : null;
  } catch (e) { return null; }
}
function mazSetLocked(dom, qe, locked) {
  try { if (dom && typeof dom.setLocked === "function") dom.setLocked(locked ? 1 : 0); } catch (e) {}
  try { if (qe) { if (typeof qe.setLocked === "function") qe.setLocked(!!locked); else if (qe.locked !== undefined) qe.locked = !!locked; } } catch (e2) {}
}
function mazSetTargeted(dom, targeted) { try { if (dom && typeof dom.setTargeted === "function") dom.setTargeted(!!targeted, true); } catch (e) {} }
/** Write Sync Lock via QE (setSyncLock + syncLock property). */
function mazSetSync(qe, on) {
  var ok = false, v = on ? true : false;
  if (!qe) return false;
  try {
    if (typeof qe.setSyncLock === "function") {
      qe.setSyncLock(v);
      ok = true;
    }
  } catch (e1) {}
  try {
    qe.syncLock = v;
    ok = true;
  } catch (e2) {}
  return ok;
}
function mazSetSyncDom(dom, on) {
  try {
    if (dom && typeof dom.setSyncLocked === "function") {
      dom.setSyncLocked(on ? true : false);
      return true;
    }
  } catch (e) {}
  return false;
}
function mazReadLocked(dom) { try { if (dom && typeof dom.isLocked === "function") return !!dom.isLocked(); } catch (e) {} return false; }
function mazReadTargeted(dom) { try { if (dom && typeof dom.isTargeted === "function") return !!dom.isTargeted(); } catch (e) {} return false; }
/**
 * Read Sync Lock from QE/DOM. Only treat explicit false/0 as OFF.
 * undefined/null/unreadable → null (caller defaults to ON / true).
 */
function mazReadSyncExplicit(qe, dom) {
  var val, got = false;
  try {
    if (qe && typeof qe.getSyncLock === "function") {
      val = qe.getSyncLock();
      got = true;
    }
  } catch (e0) { got = false; }
  if (!got) {
    try {
      if (qe && qe.syncLock !== undefined) {
        val = qe.syncLock;
        got = true;
      }
    } catch (e1) { got = false; }
  }
  if (!got) {
    try {
      if (dom && typeof dom.isSyncLocked === "function") {
        val = dom.isSyncLocked();
        got = true;
      }
    } catch (e2) { got = false; }
  }
  if (!got) return null;
  if (val === false || val === 0) return false;
  if (val === true || val === 1) return true;
  // undefined / null / other → unreadable
  return null;
}
function mazSetLinkedSel(on) {
  try { if (typeof app.setLinkedSelection === "function") { app.setLinkedSelection(!!on); return; } } catch (e) {}
  try { if (app.properties && app.properties.setProperty) app.properties.setProperty("ME.Linked Selection", on ? "true" : "false"); } catch (e2) {}
}
function mazSnapLinked() {
  var snap = { known: false, enabled: null };
  try { if (typeof app.isLinkedSelection === "function") { snap.enabled = !!app.isLinkedSelection(); snap.known = true; return snap; } } catch (e) {}
  try { if (app.properties && app.properties.getProperty) { var raw = app.properties.getProperty("ME.Linked Selection"); if (raw != null && String(raw) !== "") { snap.enabled = String(raw) === "true" || String(raw) === "1"; snap.known = true; } } } catch (e2) {}
  return snap;
}
function mazNumTracks(seq, kind) { try { var c = kind === "video" ? seq.videoTracks : seq.audioTracks; return c ? c.numTracks : 0; } catch (e) { return 0; } }
function mazSnapHeaders(seq, qeSeq) {
  var snap = { audio: [], video: [], linkedSelection: mazSnapLinked() };
  function kind(k) {
    var n = mazNumTracks(seq, k), i;
    for (i = 0; i < n; i++) {
      var dom = mazDom(seq, k, i), qe = mazQe(qeSeq, k, i);
      var wasLocked = mazReadLocked(dom) === true;
      // Unreadable Sync Lock APIs default to ON (Premiere native). Only explicit false/0 → OFF.
      var syncRead = mazReadSyncExplicit(qe, dom);
      var wasSyncLocked = (syncRead === false) ? false : true;
      snap[k].push({
        index: i,
        wasLocked: wasLocked,
        wasSyncLocked: wasSyncLocked,
        locked: wasLocked,
        targeted: mazReadTargeted(dom) === true,
        syncLock: wasSyncLocked
      });
    }
  }
  kind("audio"); kind("video"); return snap;
}
function mazUnlockAll(seq, qeSeq) { function kind(k) { var n = mazNumTracks(seq, k), i; for (i = 0; i < n; i++) mazSetLocked(mazDom(seq, k, i), mazQe(qeSeq, k, i), false); } kind("audio"); kind("video"); }
function mazRestoreHeaders(seq, qeSeq, snap) {
  if (!snap) return;
  // Re-acquire active QE sequence so track refs are fresh after isolate/cut
  try {
    if (typeof app.enableQE === "function") app.enableQE();
    if (typeof qe !== "undefined" && qe && qe.project && typeof qe.project.getActiveSequence === "function") {
      var qeFresh = qe.project.getActiveSequence();
      if (qeFresh) qeSeq = qeFresh;
    }
  } catch (qeRef) {}
  function kind(k, entries) {
    var i;
    if (!entries) return;
    for (i = 0; i < entries.length; i++) {
      var e = entries[i];
      if (!e) continue;
      var dom = mazDom(seq, k, e.index), qe = mazQe(qeSeq, k, e.index);
      mazSetLocked(dom, qe, e.wasLocked === true || e.locked === true);
      mazSetTargeted(dom, e.targeted === true);
      // Default ON when snapshot missing/unreadable (same as snap)
      var wasSyncLocked = true;
      if (e.wasSyncLocked === false || e.syncLock === false) wasSyncLocked = false;
      else if (e.wasSyncLocked === true || e.syncLock === true) wasSyncLocked = true;
      mazSetSync(qe, wasSyncLocked);
      mazSetSyncDom(dom, wasSyncLocked);
    }
  }
  try { kind("audio", snap.audio); } catch (e) {} try { kind("video", snap.video); } catch (e2) {}
  try { if (snap.linkedSelection && snap.linkedSelection.known) mazSetLinkedSel(!!snap.linkedSelection.enabled); } catch (e3) {}
}
function mazClipHasLinks(clip) {
  if (!clip || typeof clip.getLinkedItems !== "function") return false;
  try {
    var linked = clip.getLinkedItems();
    if (!linked) return false;
    var count = 0;
    if (linked.numItems !== undefined) count = Number(linked.numItems) || 0;
    else if (linked.length !== undefined) count = Number(linked.length) || 0;
    return count > 0;
  } catch (e) { return false; }
}
function mazGroupWasLinked(seq, group) {
  if (!seq || !group) return false;
  function scan(kind, indices) {
    var i, ci, tr, clip;
    for (i = 0; i < (indices || []).length; i++) {
      tr = mazDom(seq, kind, indices[i]);
      if (!tr || !tr.clips) continue;
      for (ci = 0; ci < tr.clips.numItems; ci++) {
        try {
          clip = tr.clips[ci];
          if (clip && mazClipHasLinks(clip)) return true;
        } catch (e) {}
      }
    }
    return false;
  }
  if (scan("audio", group.audio)) return true;
  if (scan("video", group.video)) return true;
  return false;
}
function mazClearAllClipSelection(seq) {
  if (!seq) return;
  function kind(k) {
    var n = mazNumTracks(seq, k), ti, ci, tr, clip;
    for (ti = 0; ti < n; ti++) {
      tr = mazDom(seq, k, ti); if (!tr || !tr.clips) continue;
      for (ci = 0; ci < tr.clips.numItems; ci++) {
        try {
          clip = tr.clips[ci];
          if (clip && typeof clip.setSelected === "function") clip.setSelected(false, true);
        } catch (e) {}
      }
    }
  }
  try { kind("video"); } catch (e) {}
  try { kind("audio"); } catch (e2) {}
}
/**
 * Re-link remaining V/A segments that share identical (start.ticks, end.ticks)
 * on the character group's tracks after razor/lift.
 */
function mazRelinkMatchingSegments(seq, audioIndices, videoIndices) {
  if (!seq) return 0;
  var buckets = {}, key, linkedCount = 0;
  function collect(kind, indices) {
    var i, ci, tr, clip, st, et, bkey;
    for (i = 0; i < (indices || []).length; i++) {
      tr = mazDom(seq, kind, indices[i]);
      if (!tr || !tr.clips) continue;
      for (ci = 0; ci < tr.clips.numItems; ci++) {
        try {
          clip = tr.clips[ci];
          if (!clip) continue;
          st = mazTicksOf(clip.start);
          et = mazTicksOf(clip.end);
          if (st === null || et === null) continue;
          bkey = String(st) + "|" + String(et);
          if (!buckets[bkey]) buckets[bkey] = { video: [], audio: [] };
          buckets[bkey][kind].push(clip);
        } catch (e) {}
      }
    }
  }
  collect("video", videoIndices);
  collect("audio", audioIndices);
  for (key in buckets) {
    if (!buckets.hasOwnProperty(key)) continue;
    var bucket = buckets[key];
    if (!bucket.video.length || !bucket.audio.length) continue;
    try {
      mazClearAllClipSelection(seq);
      var si, clip;
      for (si = 0; si < bucket.video.length; si++) {
        clip = bucket.video[si];
        if (clip && typeof clip.setSelected === "function") clip.setSelected(true, true);
      }
      for (si = 0; si < bucket.audio.length; si++) {
        clip = bucket.audio[si];
        if (clip && typeof clip.setSelected === "function") clip.setSelected(true, true);
      }
      if (typeof seq.linkSelection === "function") {
        seq.linkSelection();
        linkedCount++;
      }
    } catch (linkErr) {}
  }
  try { mazClearAllClipSelection(seq); } catch (e2) {}
  return linkedCount;
}
function mazIsolate(seq, qeSeq, audioIdx, videoIdx) {
  function kind(k, active) {
    var n = mazNumTracks(seq, k), i;
    for (i = 0; i < n; i++) {
      var on = mazInList(active, i), dom = mazDom(seq, k, i), qe = mazQe(qeSeq, k, i);
      // Keep sync-lock off during edits (autocut_ref autoCutIsolateCharacterGroup) via QE only
      if (k === "video" && i === 0 && !on) { mazSetLocked(dom, qe, true); mazSetTargeted(dom, false); mazSetSync(qe, false); continue; }
      if (on) { mazSetLocked(dom, qe, false); mazSetTargeted(dom, true); mazSetSync(qe, false); }
      else { mazSetLocked(dom, qe, true); mazSetTargeted(dom, false); mazSetSync(qe, false); }
    }
  }
  kind("audio", audioIdx || []); kind("video", videoIdx || []);
}
/** Official Eu near-edge test: |anchor - x| <= eps (eps = 0.005s). */
function mazNearEdge(anchor, x, eps) {
  var a = Number(anchor), v = Number(x), e = Number(eps);
  if (isNaN(a) || isNaN(v)) return false;
  if (isNaN(e) || e < 0) e = 0.005;
  return (a - e) <= v && v <= (a + e);
}
/**
 * Official Eu margin shrink: start += marginBefore, end -= marginAfter.
 * Skip margins within 0.005s of sequence start/end. mb=marginBefore, ma=marginAfter.
 */
function mazPrepareRanges(raw, mb, ma, seqDur, minS) {
  var prepared = [], i; if (!raw || !raw.length) return prepared;
  var marginBefore = Number(mb); if (isNaN(marginBefore)) marginBefore = 0;
  var marginAfter = Number(ma); if (isNaN(marginAfter)) marginAfter = 0;
  var dur = Number(seqDur); if (isNaN(dur) || dur < 0) dur = 0;
  var eps = 0.005;
  for (i = 0; i < raw.length; i++) {
    if (!raw[i]) continue;
    var F = Number(raw[i].start), R = Number(raw[i].end);
    if (isNaN(F) || isNaN(R)) continue;
    var nearStart = mazNearEdge(0, F, eps);
    var nearEnd = dur > 0 ? mazNearEdge(dur, R, eps) : false;
    // Official Eu: newStart = nearStart ? F : min(duration, F + marginBefore)
    var s = nearStart ? F : F + marginBefore;
    if (!nearStart && dur > 0 && s > dur) s = dur;
    // Official Eu: newEnd = nearEnd ? R : max(0, R - marginAfter)
    var e = nearEnd ? R : R - marginAfter;
    if (!nearEnd && e < 0) e = 0;
    if (s < 0) s = 0;
    if (dur > 0 && e > dur) e = dur;
    if (e > s) prepared.push({ start: s, end: e });
  }
  prepared.sort(function (a, b) { return a.start - b.start; });
  var merged = [];
  for (i = 0; i < prepared.length; i++) {
    var cur = prepared[i]; if (!merged.length) { merged.push({ start: cur.start, end: cur.end }); continue; }
    var last = merged[merged.length - 1]; if (cur.start <= last.end) { if (cur.end > last.end) last.end = cur.end; } else merged.push({ start: cur.start, end: cur.end });
  }
  var out = []; for (i = 0; i < merged.length; i++) if ((merged[i].end - merged[i].start) >= minS) out.push(merged[i]);
  out.sort(function (a, b) { return b.start - a.start; }); return out;
}
/** Snap seconds to exact sequence frame boundary: round(sec * fps) / fps. */
function mazSnapToFrame(sec, fps) {
  var f = Number(fps); if (!f || f <= 0 || isNaN(f)) f = 25;
  var s = Number(sec); if (isNaN(s)) return 0;
  if (s < 0) s = 0;
  return Math.round(s * f) / f;
}
function mazRazorTracks(qeSeq, seconds, fps, audioIdx, videoIdx) {
  var tc = mazTc(seconds, fps), ticks = String(Math.round(Number(seconds) * MAZ_TICKS));
  var formats = [tc, ticks, tc.replace(/:/g, ";")], razored = 0, lastErr = null, razoredAudio = [], razoredVideo = [];
  function razor(kind, index) {
    var idx = Number(index); if (isNaN(idx)) return false;
    var track = mazQe(qeSeq, kind, idx), fi; if (!track || typeof track.razor !== "function") return false;
    for (fi = 0; fi < formats.length; fi++) { try { track.razor(formats[fi]); return true; } catch (rz) { lastErr = rz; } }
    return false;
  }
  var i;
  for (i = 0; i < (audioIdx || []).length; i++) if (razor("audio", audioIdx[i])) { razored++; razoredAudio.push(Number(audioIdx[i])); }
  for (i = 0; i < (videoIdx || []).length; i++) if (razor("video", videoIdx[i])) { razored++; razoredVideo.push(Number(videoIdx[i])); }
  if (razored <= 0) throw new Error("QE razor failed at " + seconds + "s tc=" + tc + " (no sequence-wide fallback): " + String(lastErr));
  return { razored: razored, timecode: tc, razoredAudio: razoredAudio, razoredVideo: razoredVideo };
}
function mazFindQeClips(qeSeq, startSec, endSec, audioIdx, videoIdx) {
  var found = [], tol = 0.05;
  function scan(kind, indices) {
    var i, ii; for (i = 0; i < (indices || []).length; i++) {
      var ti = Number(indices[i]); if (isNaN(ti)) continue;
      var track = mazQe(qeSeq, kind, ti); if (!track) continue;
      var n = 0; try { n = track.numItems; } catch (e) { continue; }
      for (ii = 0; ii < n; ii++) {
        try {
          var item = track.getItemAt(ii); if (!item || String(item.type) !== "Clip") continue;
          var is = mazSec(item.start, NaN), ie = mazSec(item.end, NaN);
          if (isNaN(is) || isNaN(ie)) continue;
          if (is >= startSec - tol && ie <= endSec + tol) found.push({ item: item, start: is, end: ie, trackIndex: ti, kind: kind });
        } catch (e2) {}
      }
    }
  }
  scan("audio", audioIdx); scan("video", videoIdx); return found;
}
function mazLiftWindow(qeSeq, startSec, endSec, audioIdx, videoIdx) {
  if (endSec <= startSec) return 0;
  function pass() {
    var clips = mazFindQeClips(qeSeq, startSec, endSec, audioIdx, videoIdx), removed = 0, i;
    clips.sort(function (a, b) { return (b.end !== a.end) ? (b.end - a.end) : (b.start - a.start); });
    for (i = 0; i < clips.length; i++) {
      try {
        if (typeof clips[i].item.remove === "function") {
          try { clips[i].item.remove(false, false); } catch (r1) { try { clips[i].item.remove(); } catch (r2) {} }
          removed++;
        }
      } catch (e) {}
    }
    return removed;
  }
  var n = pass(); return n > 0 ? n : pass();
}
function mazEnableQE() { if (typeof app.enableQE !== "function") throw new Error("QE unavailable"); app.enableQE(); if (typeof qe === "undefined" || !qe || !qe.project) throw new Error("QE project missing"); var qeSeq = qe.project.getActiveSequence(); if (!qeSeq) throw new Error("QE sequence missing"); return qeSeq; }
function mazWalk(bin, visitor) {
  if (!bin || !bin.children) return false; var i;
  for (i = 0; i < bin.children.numItems; i++) {
    try { var child = bin.children[i]; if (!child) continue; if (visitor(child)) return true; var isBin = false; try { isBin = (typeof ProjectItemType !== "undefined" && child.type === ProjectItemType.BIN) || child.type === 2; } catch (e) {} if (isBin && mazWalk(child, visitor)) return true; } catch (e2) {}
  }
  return false;
}
function mazIsSeqItem(item) { try { if (item && typeof item.isSequence === "function" && item.isSequence()) return true; } catch (e) {} try { if (item && typeof item.getSequence === "function" && item.getSequence()) return true; } catch (e2) {} return false; }
function mazSeqFromItem(item) { try { if (item && typeof item.getSequence === "function") return item.getSequence(); } catch (e) {} return null; }
function mazCollectIds() { var map = {}, i; try { if (app.project.sequences) for (i = 0; i < app.project.sequences.numSequences; i++) try { map[String(app.project.sequences[i].sequenceID)] = true; } catch (e) {} } catch (e2) {} return map; }
function mazOpenSeq(seq, projectItem) {
  if (!seq) return false;
  try {
    if (typeof app.project.openSequence === "function") {
      app.project.openSequence(String(seq.sequenceID));
      return true;
    }
  } catch (e1) {}
  try {
    app.project.activeSequence = seq;
    return true;
  } catch (e2) {}
  try {
    if (projectItem && typeof projectItem.openInTimeline === "function") {
      projectItem.openInTimeline();
      return true;
    }
  } catch (e3) {}
  try {
    if (typeof seq.openInTimeline === "function") {
      seq.openInTimeline();
      return true;
    }
  } catch (e4) {}
  return false;
}
function mazRenameSeq(seq, name) { try { if (seq) seq.name = String(name); } catch (e) {} }
function mazFindSeq(opts) {
  var wantId = opts && opts.sequenceId ? String(opts.sequenceId) : "";
  var wantNode = opts && opts.nodeId ? String(opts.nodeId) : "";
  var wantName = opts && opts.name ? String(opts.name) : "";
  var wantPrefix = opts && opts.namePrefix ? String(opts.namePrefix) : "";
  var found = null, prefixFound = null, i;
  try {
    if (app.project.sequences) {
      for (i = 0; i < app.project.sequences.numSequences; i++) {
        try {
          var s = app.project.sequences[i];
          if (!s) continue;
          var sn = String(s.name || ""), sid = String(s.sequenceID || "");
          if (wantId && sid === wantId) {
            return { sequence: s, sequenceId: sid, name: sn, nodeId: "", projectItem: null };
          }
          if (wantName && sn === wantName) {
            found = { sequence: s, sequenceId: sid, name: sn, nodeId: "", projectItem: null };
          }
          if (!prefixFound && wantPrefix && sn.indexOf(wantPrefix) === 0) {
            prefixFound = { sequence: s, sequenceId: sid, name: sn, nodeId: "", projectItem: null };
          }
        } catch (e) {}
      }
    }
  } catch (e2) {}
  mazWalk(app.project.rootItem, function (item) {
    if (!mazIsSeqItem(item)) return false;
    try {
      var itemName = String(item.name || "");
      var linked = mazSeqFromItem(item);
      var linkedId = linked ? String(linked.sequenceID || "") : "";
      if (wantNode && item.nodeId != null && String(item.nodeId) === wantNode) {
        found = { sequence: linked, sequenceId: linkedId || wantId, name: itemName, nodeId: wantNode, projectItem: item };
        return true;
      }
      if (wantId && linked && linkedId === wantId) {
        found = { sequence: linked, sequenceId: wantId, name: itemName, nodeId: item.nodeId != null ? String(item.nodeId) : "", projectItem: item };
        return true;
      }
      if (wantName && (itemName === wantName || (linked && String(linked.name || "") === wantName))) {
        found = { sequence: linked, sequenceId: linkedId, name: itemName, nodeId: item.nodeId != null ? String(item.nodeId) : "", projectItem: item };
        return false;
      }
      if (!prefixFound && wantPrefix && itemName.indexOf(wantPrefix) === 0) {
        prefixFound = { sequence: linked, sequenceId: linkedId, name: itemName, nodeId: item.nodeId != null ? String(item.nodeId) : "", projectItem: item };
      }
    } catch (e) {}
    return false;
  });
  return found || prefixFound;
}
function mazBackupBin() { try { var root = app.project.rootItem, existing = null; mazWalk(root, function (item) { try { if (((typeof ProjectItemType !== "undefined" && item.type === ProjectItemType.BIN) || item.type === 2) && String(item.name || "") === MAZ_BIN) { existing = item; return true; } } catch (e) {} return false; }); if (existing) return existing; if (root.createBin) return root.createBin(MAZ_BIN); } catch (e) {} return null; }
function mazMoveBackup(item) { try { if (!item || typeof item.moveBin !== "function") return false; var bin = mazBackupBin(); if (!bin) return false; item.moveBin(bin); return true; } catch (e) { return false; } }
/** Match autocut_ref autoCutDeleteSequence — direct deleteSequence. */
function mazDeleteSeq(seq) {
  if (!seq) return false;
  try {
    app.project.deleteSequence(seq);
    return true;
  } catch (e) {
    return false;
  }
}
/**
 * Delete a backup sequence via deleteSequence ONLY.
 * NEVER call .deleteBin() on a sequence ProjectItem (aborts ExtendScript).
 */
function mazDeleteBackupEntry(entry) {
  if (!entry || !entry.sequence) return false;
  try {
    app.project.deleteSequence(entry.sequence);
    return true;
  } catch (e0) {
    return false;
  }
}
/**
 * Close a sequence's Timeline tab via QE so deleteSequence is not blocked.
 * Does not use activate-close loops. Returns true if a close was attempted successfully.
 */
function mazCloseSeqTimelineTab(seq) {
  if (!seq) return false;
  var targetId = String(seq.sequenceID || "");
  var targetName = String(seq.name || "");
  var closed = false;
  try {
    if (typeof app.enableQE === "function") app.enableQE();
  } catch (en) {}
  try {
    if (typeof qe === "undefined" || !qe || !qe.project) return false;
    var qeProj = qe.project;
    var qeSeq = null;
    try {
      if (targetId && typeof qeProj.getSequenceByID === "function") {
        qeSeq = qeProj.getSequenceByID(targetId);
      }
    } catch (byId) { qeSeq = null; }
    if (!qeSeq) {
      try {
        var n = 0, qi;
        if (typeof qeProj.numSequences === "number") n = qeProj.numSequences;
        else if (typeof qeProj.numSequences === "function") n = qeProj.numSequences();
        for (qi = 0; qi < n; qi++) {
          try {
            var cand = null;
            if (typeof qeProj.getSequenceAt === "function") cand = qeProj.getSequenceAt(qi);
            else if (typeof qeProj.getSequence === "function") cand = qeProj.getSequence(qi);
            if (!cand) continue;
            var cid = "";
            try { cid = String(cand.guid || cand.id || cand.sequenceID || ""); } catch (gid) {}
            var cname = "";
            try { cname = String(cand.name || ""); } catch (gn) {}
            if ((targetId && cid && cid === targetId) || (targetName && cname && cname === targetName)) {
              qeSeq = cand;
              break;
            }
          } catch (walk) {}
        }
      } catch (loopErr) {}
    }
    if (!qeSeq) {
      try {
        if (typeof qeProj.getActiveSequence === "function") {
          var qeAct = qeProj.getActiveSequence();
          if (qeAct) {
            var actId = "";
            try { actId = String(qeAct.guid || qeAct.id || qeAct.sequenceID || ""); } catch (aid) {}
            var actName = "";
            try { actName = String(qeAct.name || ""); } catch (an) {}
            if ((targetId && actId && actId === targetId) ||
                (targetName && actName && actName === targetName) ||
                (targetName && actName.indexOf(MAZ_BP) === 0)) {
              qeSeq = qeAct;
            }
          }
        }
      } catch (actErr) {}
    }
    if (qeSeq && typeof qeSeq.close === "function") {
      try { qeSeq.close(); closed = true; } catch (cl) {}
    }
  } catch (e) {}
  return closed;
}
function mazCloseBackupTabIfActive() {
  try {
    var act = app.project.activeSequence;
    if (!act) return false;
    if (String(act.name || "").indexOf(MAZ_BP) !== 0) return false;
    try {
      if (typeof app.enableQE === "function") app.enableQE();
      if (typeof qe !== "undefined" && qe && qe.project && typeof qe.project.getActiveSequence === "function") {
        var qeAct = qe.project.getActiveSequence();
        if (qeAct && typeof qeAct.close === "function") {
          qeAct.close();
          return true;
        }
      }
    } catch (qeClose) {}
  } catch (e) {}
  return false;
}
function mazBackupBinChildCount(bin) {
  try {
    if (bin && bin.children && bin.children.numItems !== undefined) return Number(bin.children.numItems) || 0;
  } catch (e) {}
  return -1;
}
/** Read track mute via isMuted() / mute property (Official solo-prep parity). */
function mazTrackIsMuted(track) {
  try { if (track && typeof track.isMuted === "function") return !!track.isMuted(); } catch (e) {}
  try { if (track && track.mute !== undefined) return !!track.mute; } catch (e2) {}
  return false;
}
/** Write track mute via setMute(1|0) with mute-property fallback. */
function mazTrackSetMute(track, muted) {
  var on = muted ? 1 : 0;
  try { if (track && typeof track.setMute === "function") { track.setMute(on); return true; } } catch (e) {}
  try { if (track && typeof track.setMute === "function") { track.setMute(!!muted); return true; } } catch (e2) {}
  try { if (track) { track.mute = !!muted; return true; } } catch (e3) {}
  return false;
}
/**
 * Native Premiere Waveform Audio exporter FourCCs (NOT Dbx 1VWC/4VWC):
 * ExporterClassID 1061109567 = '????', ExporterFileType 1463899717 = 'WAVE'.
 * Dbx temp .epr was rejected by exportAsMediaDirect (ok=true, bytes=0).
 */
function mazEprFileUsable(f) {
  try {
    if (!f || !f.exists) return false;
    var n = Number(f.length);
    return !isNaN(n) && n > 200;
  } catch (e) { return false; }
}
function mazEprNameScore(name) {
  var n = String(name || "").toLowerCase();
  var score = 0;
  if (n.indexOf("waveform") >= 0) score += 40;
  if (n.indexOf("wav") >= 0) score += 20;
  if (n.indexOf("16khz") >= 0 || n.indexOf("16 khz") >= 0 || n.indexOf("16000") >= 0) score += 30;
  if (n.indexOf("48khz") >= 0 || n.indexOf("48 khz") >= 0) score += 15;
  if (n.indexOf("16-bit") >= 0 || n.indexOf("16bit") >= 0 || n.indexOf("16 bit") >= 0) score += 10;
  if (n.indexOf("mono") >= 0) score += 12;
  if (n.indexOf("audio") >= 0) score += 5;
  return score;
}
function mazCollectEprMatches(folder, depth, out) {
  if (!folder || depth > 6) return;
  var items = null, i, it, name;
  try { items = folder.getFiles(); } catch (e) { return; }
  if (!items || !items.length) return;
  for (i = 0; i < items.length; i++) {
    it = items[i];
    if (!it) continue;
    try {
      if (it instanceof Folder) {
        mazCollectEprMatches(it, depth + 1, out);
        continue;
      }
      name = String(it.name || "");
      if (!/\.epr$/i.test(name)) continue;
      if (!/(waveform|wav|48khz|16khz|16-bit|wave)/i.test(name)) continue;
      if (!mazEprFileUsable(it)) continue;
      out.push({ file: it, score: mazEprNameScore(name), path: String(it.fsName || "") });
    } catch (e2) {}
  }
}
function mazPushSearchRoot(list, folder) {
  try {
    if (folder && (folder instanceof Folder) && folder.exists) list.push(folder);
  } catch (e) {}
}
/**
 * Locate a native Premiere/AME Waveform Audio .epr (MediaIO systempresets / EncoderPresets).
 * Cached on $.global.__mazWavEprCache for the ExtendScript session.
 * @returns {File|null}
 */
function mazFindPremiereWavEpr() {
  try {
    if (typeof $ !== "undefined" && $ && $.global && $.global.__mazWavEprCache) {
      var cached = new File(String($.global.__mazWavEprCache));
      if (mazEprFileUsable(cached)) return cached;
      try { $.global.__mazWavEprCache = null; } catch (c0) {}
    }
  } catch (c1) {}

  var roots = [], matches = [], i, best = null, years = ["2026", "2025", "2024", "2023", "2022"], yi, base;
  var products = ["Adobe Premiere Pro", "Adobe Media Encoder"];

  // 1) Exact MediaIO WAVE + EncoderPresets folders (fast path)
  for (yi = 0; yi < years.length; yi++) {
    for (i = 0; i < products.length; i++) {
      base = "C:/Program Files/Adobe/" + products[i] + " " + years[yi];
      try { mazPushSearchRoot(roots, new Folder(base + "/MediaIO/systempresets/3F3F3F3F_57415645")); } catch (e0) {}
      try { mazPushSearchRoot(roots, new Folder(base + "/MediaIO/systempresets")); } catch (e1) {}
      try { mazPushSearchRoot(roots, new Folder(base + "/Settings/EncoderPresets")); } catch (e2) {}
    }
  }

  // 2) Folder.appPackage / commonFiles / Documents (version-agnostic)
  try {
    if (Folder.appPackage && Folder.appPackage.exists) {
      mazPushSearchRoot(roots, new Folder(Folder.appPackage.fsName + "/MediaIO/systempresets/3F3F3F3F_57415645"));
      mazPushSearchRoot(roots, new Folder(Folder.appPackage.fsName + "/MediaIO/systempresets"));
      mazPushSearchRoot(roots, new Folder(Folder.appPackage.fsName + "/Settings/EncoderPresets"));
    }
  } catch (e3) {}
  try {
    if (Folder.commonFiles && Folder.commonFiles.exists) {
      mazPushSearchRoot(roots, new Folder(Folder.commonFiles.fsName + "/Adobe"));
    }
  } catch (e4) {}
  try {
    if (Folder.myDocuments && Folder.myDocuments.exists) {
      mazPushSearchRoot(roots, new Folder(Folder.myDocuments.fsName + "/Adobe/Adobe Media Encoder"));
      mazPushSearchRoot(roots, new Folder(Folder.myDocuments.fsName + "/Adobe/Premiere Pro"));
    }
  } catch (e5) {}

  for (i = 0; i < roots.length; i++) {
    try { mazCollectEprMatches(roots[i], 0, matches); } catch (e6) {}
  }

  // 3) Last resort: shallow scan of Premiere/AME install roots only
  if (!matches.length) {
    var installRoots = [];
    for (yi = 0; yi < years.length; yi++) {
      for (i = 0; i < products.length; i++) {
        try { mazPushSearchRoot(installRoots, new Folder("C:/Program Files/Adobe/" + products[i] + " " + years[yi])); } catch (e7) {}
      }
    }
    try { if (Folder.appPackage) mazPushSearchRoot(installRoots, Folder.appPackage); } catch (e8) {}
    for (i = 0; i < installRoots.length; i++) {
      try { mazCollectEprMatches(installRoots[i], 0, matches); } catch (e9) {}
      if (matches.length) break;
    }
  }

  for (i = 0; i < matches.length; i++) {
    if (!best || matches[i].score > best.score) best = matches[i];
  }
  if (!best || !best.file) return null;
  try {
    if (typeof $ !== "undefined" && $ && $.global) $.global.__mazWavEprCache = String(best.file.fsName);
  } catch (c2) {}
  return best.file;
}
function mazNormalizeExportPath(p) {
  var f = new File(String(p || ""));
  try { return String(f.fsName || p || ""); } catch (e) { return String(p || ""); }
}
function mazSetSeqInOutSeconds(seq, inSec, outSec) {
  var a = Number(inSec), b = Number(outSec);
  if (isNaN(a) || isNaN(b) || !(b > a)) return false;
  var inTicks = Math.round(a * MAZ_TICKS), outTicks = Math.round(b * MAZ_TICKS);
  try { if (typeof seq.setInPoint === "function") seq.setInPoint(a); } catch (e1) {
    try { seq.setInPoint(String(inTicks)); } catch (e2) { return false; }
  }
  try { if (typeof seq.setOutPoint === "function") seq.setOutPoint(b); } catch (e3) {
    try { seq.setOutPoint(String(outTicks)); } catch (e4) { return false; }
  }
  return true;
}
function mazRestoreSeqInOut(seq, origIn, origOut) {
  try {
    if (origIn !== null && origIn !== undefined) {
      if (typeof seq.setInPoint === "function") {
        try { seq.setInPoint(origIn); } catch (e1) {
          try { seq.setInPoint(String(origIn)); } catch (e2) {}
        }
      }
    }
  } catch (e3) {}
  try {
    if (origOut !== null && origOut !== undefined) {
      if (typeof seq.setOutPoint === "function") {
        try { seq.setOutPoint(origOut); } catch (e4) {
          try { seq.setOutPoint(String(origOut)); } catch (e5) {}
        }
      }
    }
  } catch (e6) {}
}
/**
 * Timeline-truth solo WAV export using a native Premiere Waveform Audio .epr
 * (Dbx 1VWC/4VWC temp presets return ok=true,bytes=0 on stock Premiere).
 * Snapshots mute + In/Out, mutes all audio except trackIndex, exports via exportAsMediaDirect,
 * always restores mute/InOut in finally. Caller falls back to -map 0:a:N on failure / missing EPR.
 */
function renderSoloTrackWav(trackIndex, outWavPath, inSec, outSec) {
  var seq = null, eprFile = null, muteSnap = [], i, restored = false;
  var origIn = null, origOut = null, scoped = false, exportOk = false, outLen = 0;
  var outFsPath = "", eprFsPath = "";
  try {
    if (!app || !app.project || !app.project.activeSequence) {
      return mazJson(false, "No active sequence.");
    }
    seq = app.project.activeSequence;
    var ti = Number(trackIndex);
    if (isNaN(ti) || ti < 0) return mazJson(false, "Invalid trackIndex.");
    var outPath = String(outWavPath || "");
    if (!outPath) return mazJson(false, "outWavPath required.");
    outFsPath = mazNormalizeExportPath(outPath);
    if (!outFsPath) return mazJson(false, "outWavPath required.");
    var aCount = mazNumTracks(seq, "audio");
    if (ti >= aCount) return mazJson(false, "trackIndex out of range.");

    eprFile = mazFindPremiereWavEpr();
    if (!eprFile || !mazEprFileUsable(eprFile)) {
      throw new Error("No native Premiere Waveform Audio .epr found (MediaIO/systempresets or EncoderPresets)");
    }
    eprFsPath = mazNormalizeExportPath(eprFile.fsName);

    for (i = 0; i < aCount; i++) {
      try {
        var tr = seq.audioTracks[i];
        muteSnap.push({ index: i, muted: mazTrackIsMuted(tr) });
      } catch (snapErr) {
        muteSnap.push({ index: i, muted: false });
      }
    }

    try { origIn = seq.getInPoint ? seq.getInPoint() : seq.inPoint; } catch (gi) { origIn = null; }
    try { origOut = seq.getOutPoint ? seq.getOutPoint() : seq.outPoint; } catch (go) { origOut = null; }

    for (i = 0; i < aCount; i++) {
      try {
        mazTrackSetMute(seq.audioTracks[i], i === ti ? 0 : 1);
      } catch (muteErr) {}
    }

    var inN = Number(inSec), outN = Number(outSec);
    if (!isNaN(inN) && !isNaN(outN) && outN > inN) {
      scoped = mazSetSeqInOutSeconds(seq, inN, outN);
    }

    var workAreaType = scoped ? 1 : 0; // 1 = IN_TO_OUT, 0 = ENTIRE
    if (typeof seq.exportAsMediaDirect !== "function") {
      throw new Error("exportAsMediaDirect unavailable");
    }
    // Ensure parent folder exists for the output WAV
    try {
      var outParent = (new File(outFsPath)).parent;
      if (outParent && !outParent.exists) outParent.create();
    } catch (mkErr) {}
    exportOk = !!seq.exportAsMediaDirect(outFsPath, eprFsPath, workAreaType);
    var outFile = new File(outFsPath);
    if (outFile.exists) {
      try { outLen = Number(outFile.length) || 0; } catch (lenErr) { outLen = 0; }
    }
    if (!exportOk || outLen < 44) {
      throw new Error("exportAsMediaDirect failed or empty WAV (ok=" + exportOk + ", bytes=" + outLen + ", epr=" + eprFsPath + ")");
    }
    return mazJson(true, "Solo WAV exported.", {
      trackIndex: ti,
      outWavPath: outFsPath,
      eprPath: eprFsPath,
      eprName: String(eprFile.name || ""),
      bytes: outLen,
      scoped: scoped,
      inSec: scoped ? inN : null,
      outSec: scoped ? outN : null,
      exporterClassID: 1061109567,
      exporterFileType: 1463899717
    });
  } catch (e) {
    return mazJson(false, "renderSoloTrackWav failed: " + String(e), {
      trackIndex: Number(trackIndex),
      outWavPath: String(outWavPath || ""),
      eprPath: eprFsPath || null,
      error: String(e)
    });
  } finally {
    try {
      if (seq && muteSnap && muteSnap.length) {
        for (i = 0; i < muteSnap.length; i++) {
          try {
            mazTrackSetMute(seq.audioTracks[muteSnap[i].index], muteSnap[i].muted ? 1 : 0);
          } catch (rm) {}
        }
        restored = true;
      }
    } catch (rmAll) {}
    try { if (seq) mazRestoreSeqInOut(seq, origIn, origOut); } catch (rio) {}
    // Never delete installed system/user .epr presets — only path cache is session-scoped.
  }
}
function ping() { try { var name = null; try { if (app && app.project && app.project.activeSequence) name = String(app.project.activeSequence.name || ""); } catch (e) {} return mazJson(true, "host ready", { hasApp: typeof app !== "undefined" && !!app, hasProject: !!(app && app.project), activeSequence: name }); } catch (e) { return mazJson(false, "ping failed"); } }
function getSequenceInfo() {
  try {
    if (!app || !app.project) return mazJson(false, "No Premiere project open.");
    var seq = app.project.activeSequence; if (!seq) return mazJson(false, "No active sequence.");
    var videoTracks = [], audioTracks = [], audioClips = [], ti, ci, tr, clip, vCount = mazNumTracks(seq, "video"), aCount = mazNumTracks(seq, "audio");
    for (ti = 0; ti < vCount; ti++) { try { tr = seq.videoTracks[ti]; videoTracks.push({ index: ti, name: (tr && tr.name) ? String(tr.name) : ("V" + (ti + 1)), clipCount: tr && tr.clips ? tr.clips.numItems : 0 }); } catch (e) { videoTracks.push({ index: ti, name: "V" + (ti + 1), clipCount: 0 }); } }
    for (ti = 0; ti < aCount; ti++) {
      try {
        tr = seq.audioTracks[ti]; audioTracks.push({ index: ti, name: (tr && tr.name) ? String(tr.name) : ("A" + (ti + 1)), clipCount: tr && tr.clips ? tr.clips.numItems : 0 });
        if (!tr || !tr.clips) continue;
        for (ci = 0; ci < tr.clips.numItems; ci++) {
          clip = tr.clips[ci]; if (!clip) continue;
          // Tier 1: getLinkedItems; Tier 2: media overlap for V (if empty) + sibling A always
          var linked = mazFindLinked(seq, clip);
          var vTracks = linked.video.slice(0), aTracks = linked.audio.slice(0), gi, aSeen = {}, vSeen = {};
          for (gi = 0; gi < aTracks.length; gi++) aSeen[aTracks[gi]] = true;
          for (gi = 0; gi < vTracks.length; gi++) vSeen[vTracks[gi]] = true;
          aSeen[ti] = true;
          if (mazKeys(vSeen).length === 0) {
            var mediaV = mazFindVideoByMediaOverlap(seq, clip);
            for (gi = 0; gi < mediaV.length; gi++) vSeen[mediaV[gi]] = true;
          }
          var mediaA = mazFindAudioByMediaOverlap(seq, clip, ti);
          for (gi = 0; gi < mediaA.length; gi++) aSeen[mediaA[gi]] = true;
          var probedStream = -1;
          try { probedStream = mazProbeClipAudioStreamIndex(clip); } catch (probeErr) { probedStream = -1; }
          audioClips.push({
            trackIndex: ti, trackName: "A" + (ti + 1), clipIndex: ci,
            name: clip.name ? String(clip.name) : "", mediaPath: mazPath(clip),
            nodeId: mazTrackItemNodeId(clip) || mazProjectItemNodeId(clip),
            startSeconds: mazSec(clip.start, 0), endSeconds: mazSec(clip.end, 0),
            inPointSeconds: mazSec(clip.inPoint, 0), outPointSeconds: mazSec(clip.outPoint, 0),
            linkedVideoTracks: mazKeys(vSeen), linkedAudioTracks: mazKeys(aSeen),
            probedStreamIndex: probedStream,
            sourceAudioStreamIndex: probedStream >= 0 ? probedStream : 0
          });
        }
      } catch (e) { audioTracks.push({ index: ti, name: "A" + (ti + 1), clipCount: 0 }); }
    }
    mazAssignStreams(audioClips);
    var inSec = 0, outSec = 0; try { inSec = mazSec(seq.getInPoint ? seq.getInPoint() : seq.inPoint, 0); outSec = mazSec(seq.getOutPoint ? seq.getOutPoint() : seq.outPoint, 0); } catch (e) {}
    return mazJson(true, "sequence inspected", { sequenceName: String(seq.name || ""), sequenceID: String(seq.sequenceID || ""), fps: mazFps(seq), inPointSeconds: inSec, outPointSeconds: outSec, videoTracks: videoTracks, audioTracks: audioTracks, audioClips: audioClips });
  } catch (e) { return mazJson(false, "getSequenceInfo failed: " + String(e)); }
}
function mazIsAutoCutDebrisName(name) {
  var sn = String(name || "");
  return sn.indexOf(MAZ_BP) === 0 || sn.indexOf(MAZ_TRASH) === 0;
}
function mazIsAutoCutBackupName(name) {
  return String(name || "").indexOf(MAZ_BP) === 0;
}
function mazIsBackupBinName(name) {
  var n = String(name || "");
  return n === MAZ_BIN || n === "_AutoCut_Backups" || n === "__AutoCut_Backups" || n === "AutoCut Backups";
}
/**
 * Locate _AutoCut_Backups / __AutoCut_Backups bins under rootItem.children and
 * pre-count children BEFORE deleteSequence (Premiere numItems goes stale after).
 * nameMatcher(name) → true when the child matches the purge target prefix(es).
 * Returns [{ bin, totalInBin, matchedInBin }].
 */
function mazPlanBackupBinPurge(nameMatcher) {
  var plans = [], i, ci;
  try {
    if (!app.project || !app.project.rootItem || !app.project.rootItem.children) return plans;
    for (i = 0; i < app.project.rootItem.children.numItems; i++) {
      try {
        var bin = app.project.rootItem.children[i];
        if (!bin) continue;
        var isBin = false;
        try {
          if (typeof ProjectItemType !== "undefined" && bin.type === ProjectItemType.BIN) isBin = true;
          else if (bin.type === 2) isBin = true;
        } catch (tErr) {}
        if (!isBin || !mazIsBackupBinName(bin.name)) continue;
        var totalInBin = 0, matchedInBin = 0;
        try {
          if (bin.children && bin.children.numItems !== undefined) {
            totalInBin = Number(bin.children.numItems) || 0;
            for (ci = 0; ci < bin.children.numItems; ci++) {
              try {
                var ch = bin.children[ci];
                if (!ch) continue;
                var cn = String(ch.name || "");
                if (nameMatcher && nameMatcher(cn)) matchedInBin++;
              } catch (cErr) {}
            }
          }
        } catch (countErr) {
          totalInBin = 0;
          matchedInBin = 0;
        }
        plans.push({ bin: bin, totalInBin: totalInBin, matchedInBin: matchedInBin });
      } catch (bErr) {}
    }
  } catch (e) {}
  return plans;
}
/**
 * After deleteSequence: if every pre-counted bin child matched the purge target,
 * deleteBin (do not trust stale children.numItems).
 */
function mazDeleteBackupBinsIfFullyMatched(plans) {
  var removedAny = false, i;
  if (!plans || !plans.length) return false;
  for (i = 0; i < plans.length; i++) {
    try {
      var plan = plans[i];
      var bin = plan && plan.bin;
      if (!bin || typeof bin.deleteBin !== "function") continue;
      var totalInBin = Number(plan.totalInBin) || 0;
      var matchedInBin = Number(plan.matchedInBin) || 0;
      if (totalInBin > 0 && totalInBin === matchedInBin) {
        try {
          bin.deleteBin();
          removedAny = true;
        } catch (dErr) {}
      }
    } catch (e) {}
  }
  return removedAny;
}
/**
 * Delete all __AutoCut_Backup_* and __AutoCut_Trash_* sequences via deleteSequence,
 * then remove empty _AutoCut_Backups / __AutoCut_Backups bins. Never deletes the
 * currently active sequence. Used by sweepOrphanBackups and createRevertSnapshot
 * (full trash purge). Done uses mazPurgeAutoCutBackupsOnly instead.
 */
function mazPurgeAutoCutDebris() {
  var removed = 0, removedBin = false, i, list = [], activeId = "", plans = [];
  try {
    if (app.project && app.project.activeSequence) {
      activeId = String(app.project.activeSequence.sequenceID || "");
    }
  } catch (eAct) { activeId = ""; }
  try {
    if (!app.project || !app.project.sequences) {
      return { removed: 0, removedBin: false };
    }
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      try {
        var s = app.project.sequences[i];
        if (!s) continue;
        var sid = String(s.sequenceID || "");
        if (activeId && sid && sid === activeId) continue;
        if (!mazIsAutoCutDebrisName(s.name)) continue;
        list.push(s);
      } catch (e) {}
    }
  } catch (e2) {}
  // Pre-count bin children (backup + trash) BEFORE deleteSequence — numItems goes stale after
  try { plans = mazPlanBackupBinPurge(mazIsAutoCutDebrisName); } catch (ePlan) { plans = []; }
  for (i = 0; i < list.length; i++) {
    try {
      app.project.deleteSequence(list[i]);
      removed++;
    } catch (e3) {
      try {
        if (mazDeleteSeq(list[i])) removed++;
      } catch (e4) {}
    }
  }
  try { removedBin = !!mazDeleteBackupBinsIfFullyMatched(plans); } catch (eForce) { removedBin = false; }
  if (!removedBin) {
    try { removedBin = !!mazRemoveEmptyBackupBin(); } catch (eBin) { removedBin = false; }
  } else {
    try { mazRemoveEmptyBackupBin(); } catch (eBin2) {}
  }
  return { removed: removed, removedBin: removedBin };
}
/**
 * Done-path purge: delete only lightweight __AutoCut_Backup_* sequences and remove
 * the empty _AutoCut_Backups bin when every bin child was a backup (no trash left).
 * Never deletes multi-thousand-cut __AutoCut_Trash_* (deferred to createRevertSnapshot / boot).
 */
function mazPurgeAutoCutBackupsOnly() {
  var removed = 0, removedBin = false, i, list = [], activeId = "", plans = [];
  try {
    if (app.project && app.project.activeSequence) {
      activeId = String(app.project.activeSequence.sequenceID || "");
    }
  } catch (eAct) { activeId = ""; }
  try {
    if (!app.project || !app.project.sequences) {
      return { removed: 0, removedBin: false };
    }
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      try {
        var s = app.project.sequences[i];
        if (!s) continue;
        var sid = String(s.sequenceID || "");
        if (activeId && sid && sid === activeId) continue;
        if (!mazIsAutoCutBackupName(s.name)) continue;
        list.push(s);
      } catch (e) {}
    }
  } catch (e2) {}
  // Pre-count: only __AutoCut_Backup_* counts as matched — trash keeps the bin alive
  try { plans = mazPlanBackupBinPurge(mazIsAutoCutBackupName); } catch (ePlan) { plans = []; }
  for (i = 0; i < list.length; i++) {
    try {
      try { mazCloseSeqTimelineTab(list[i]); } catch (cErr) {}
      app.project.deleteSequence(list[i]);
      removed++;
    } catch (e3) {
      try {
        if (mazDeleteSeq(list[i])) removed++;
      } catch (e4) {}
    }
  }
  // Restore active sequence focus after backup tab closes / deletes
  try {
    if (activeId && typeof app.project.openSequence === "function") {
      app.project.openSequence(String(activeId));
    }
  } catch (reAct) {}
  // totalInBin === matchedInBin → every child was a backup we just deleted → deleteBin
  try { removedBin = !!mazDeleteBackupBinsIfFullyMatched(plans); } catch (eForce) { removedBin = false; }
  if (!removedBin) {
    try { removedBin = !!mazRemoveEmptyBackupBin(); } catch (eBin) { removedBin = false; }
  } else {
    try { mazRemoveEmptyBackupBin(); } catch (eBin2) {}
  }
  return { removed: removed, removedBin: removedBin };
}
/** @deprecated Use mazPurgeAutoCutDebris — kept as thin alias for older call sites. */
function mazPurgeTrashSequences() {
  var r = mazPurgeAutoCutDebris();
  return r && typeof r.removed === "number" ? r.removed : 0;
}
function createRevertSnapshot() {
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    // Purge leftover backup/trash + empty bin before creating a fresh snapshot.
    try { mazPurgeAutoCutDebris(); } catch (purgeErr) {}
    var sequence = app.project.activeSequence, originalId = String(sequence.sequenceID), originalName = String(sequence.name || "Sequence");
    if (originalName.indexOf(MAZ_BP) === 0) return mazJson(false, "Active sequence is already a backup.");
    if (originalName.indexOf(MAZ_TRASH) === 0) return mazJson(false, "Active sequence is AutoCut trash.");
    if (typeof sequence.clone !== "function") return mazJson(false, "sequence.clone() unavailable.");
    var idsBefore = mazCollectIds(), cloneRet = null; try { cloneRet = sequence.clone(); } catch (e) { return mazJson(false, "clone failed: " + String(e)); }
    var stamp = new Date().getTime(), backupName = MAZ_BP + stamp, backup = null, i;
    try { if (app.project.sequences) for (i = 0; i < app.project.sequences.numSequences; i++) { try { var s = app.project.sequences[i]; if (!s) continue; var sid = String(s.sequenceID); if (sid !== originalId && !idsBefore[sid]) { backup = s; break; } } catch (e2) {} } } catch (e3) {}
    if (!backup && cloneRet && cloneRet.sequenceID && String(cloneRet.sequenceID) !== originalId) backup = cloneRet;
    if (!backup) return mazJson(false, "Could not locate cloned backup.");
    mazRenameSeq(backup, backupName);
    var backupId = String(backup.sequenceID), backupNodeId = "", projectItem = null;
    mazWalk(app.project.rootItem, function (item) { if (!mazIsSeqItem(item)) return false; try { var linked = mazSeqFromItem(item); if (linked && String(linked.sequenceID) === backupId) { projectItem = item; if (item.nodeId != null) backupNodeId = String(item.nodeId); return true; } } catch (e) {} return false; });
    if (projectItem) mazMoveBackup(projectItem);
    // Close backup Timeline tab if clone stole focus; keep backup hidden in bin
    try { mazCloseBackupTabIfActive(); } catch (closeErr) {}
    try {
      var orig = mazFindSeq({ sequenceId: originalId });
      mazOpenSeq(orig && orig.sequence ? orig.sequence : sequence, orig ? orig.projectItem : null);
    } catch (e4) {}
    return mazJson(true, "Revert snapshot created.", {
      ok: true,
      backupId: backupId,
      originalSequenceId: originalId,
      originalName: originalName,
      backupSequenceId: backupId,
      backupNodeId: backupNodeId,
      backupName: backupName,
      createdAt: stamp
    });
  } catch (e) { return mazJson(false, "createRevertSnapshot failed: " + String(e)); }
}
function mazParseBackupArgs(paramsJson) {
  var params = {}, raw = paramsJson;
  try {
    if (typeof paramsJson === "string") {
      var t = String(paramsJson).replace(/^\s+|\s+$/g, "");
      if (t.charAt(0) === "{") params = mazParse(t);
      else params = { backupId: t, backupSequenceId: t };
    } else if (paramsJson && typeof paramsJson === "object") {
      params = paramsJson;
    }
  } catch (e) {
    params = { backupId: String(raw || ""), backupSequenceId: String(raw || "") };
  }
  return params;
}
function mazFindBackupSeqFlat(backupId, backupName) {
  var found = null, prefixFound = null, i;
  try {
    if (!app.project || !app.project.sequences) return null;
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      try {
        var s = app.project.sequences[i];
        if (!s) continue;
        var sid = String(s.sequenceID || ""), sn = String(s.name || "");
        if (backupId && sid === String(backupId)) return s;
        if (backupName && sn === String(backupName)) found = s;
        if (!prefixFound && sn.indexOf(MAZ_BP) === 0) prefixFound = s;
      } catch (e) {}
    }
  } catch (e2) {}
  return found || prefixFound;
}
function mazFindSeqByIdFlat(seqId) {
  var i;
  if (!seqId) return null;
  try {
    if (!app.project || !app.project.sequences) return null;
    for (i = 0; i < app.project.sequences.numSequences; i++) {
      try {
        var s = app.project.sequences[i];
        if (s && String(s.sequenceID) === String(seqId)) return s;
      } catch (e) {}
    }
  } catch (e2) {}
  return null;
}
function mazFindChildBinByName(parent, name) {
  if (!parent || !parent.children || !name) return null;
  var want = String(name), i;
  for (i = 0; i < parent.children.numItems; i++) {
    try {
      var child = parent.children[i];
      if (!child) continue;
      var isBin = false;
      try {
        if (typeof ProjectItemType !== "undefined" && child.type === ProjectItemType.BIN) isBin = true;
        else if (child.type === 2) isBin = true;
      } catch (tErr) {}
      if (!isBin) continue;
      if (String(child.name || "") === want) return child;
    } catch (e) {}
  }
  return null;
}
/**
 * Instant sequence-switch revert (<500ms goal):
 * activate backup → rename to originalName → rename cut to __AutoCut_Trash_* →
 * move trash projectItem into _AutoCut_Backups (no deleteSequence).
 * Trash is purged later by next createRevertSnapshot or sweepOrphanBackups on boot
 * (Done only deletes lightweight __AutoCut_Backup_* so it stays instant).
 */
function revertAutoCut(paramsJson) {
  try {
    if (!app || !app.project) return mazJson(false, "No Premiere project open.");
    var params = mazParseBackupArgs(paramsJson);
    var backupId = params.backupId ? String(params.backupId) : (params.backupSequenceId ? String(params.backupSequenceId) : "");
    var backupName = params.backupName ? String(params.backupName) : "";
    var originalId = params.originalSequenceId ? String(params.originalSequenceId) : "";
    var originalName = params.originalName ? String(params.originalName) : "";
    if (!backupId && !backupName) {
      return mazJson(false, "No revert snapshot provided. Run Auto-Cut first.");
    }

    var backupSeq = mazFindBackupSeqFlat(backupId, backupName);
    if (!backupSeq) {
      return mazJson(false, "Backup sequence not found (id=" + backupId + ", name=" + backupName + ").");
    }

    var cutSeq = originalId ? mazFindSeqByIdFlat(originalId) : null;
    if (!cutSeq) {
      try {
        var actCut = app.project.activeSequence;
        if (actCut && String(actCut.sequenceID) !== String(backupSeq.sequenceID)) cutSeq = actCut;
      } catch (ce) {}
    }

    // 1) Activate backup immediately (sequence switch — do not walk clips)
    try {
      if (typeof app.project.openSequence === "function") {
        app.project.openSequence(String(backupSeq.sequenceID));
      }
    } catch (eOpen) {}
    try {
      app.project.activeSequence = backupSeq;
    } catch (eAct) {}

    // 2) Rename backup back to the pre-cut sequence name
    var restoreName = originalName || "Sequence";
    try { backupSeq.name = String(restoreName); } catch (eRn) {
      try { mazRenameSeq(backupSeq, restoreName); } catch (eRn2) {}
    }

    // 3) Defer cut-sequence GC: rename to trash + hide in backup bin (never block on deleteSequence)
    var trashedCut = false;
    var movedTrash = false;
    var trashName = "";
    if (cutSeq && String(cutSeq.sequenceID) !== String(backupSeq.sequenceID)) {
      trashName = MAZ_TRASH + String(new Date().getTime());
      try {
        cutSeq.name = trashName;
        trashedCut = true;
      } catch (eRnCut) {
        try {
          mazRenameSeq(cutSeq, trashName);
          trashedCut = true;
        } catch (eRnCut2) {
          trashedCut = false;
          trashName = "";
        }
      }
      if (trashedCut) {
        try {
          // Hide renamed trash under _AutoCut_Backups so it never clutters root Project panel
          var backupBin = null;
          try { backupBin = mazBackupBin(); } catch (eBin) { backupBin = null; }
          var trashItem = null;
          try { trashItem = cutSeq.projectItem; } catch (ePi) { trashItem = null; }
          if (!trashItem) {
            var trashId = String(cutSeq.sequenceID || "");
            mazWalk(app.project.rootItem, function (item) {
              if (!mazIsSeqItem(item)) return false;
              try {
                var linked = mazSeqFromItem(item);
                if (linked && String(linked.sequenceID) === trashId) {
                  trashItem = item;
                  return true;
                }
              } catch (eFind) {}
              return false;
            });
          }
          if (trashItem && backupBin && typeof trashItem.moveBin === "function") {
            try {
              trashItem.moveBin(backupBin);
              movedTrash = true;
            } catch (eMoveBin) {
              movedTrash = !!mazMoveBackup(trashItem);
            }
          } else if (trashItem) {
            movedTrash = !!mazMoveBackup(trashItem);
          }
        } catch (eMove) {
          movedTrash = false;
        }
      }
    }

    return mazJson(true, "Timeline restored to pre-Auto-Cut state.", {
      ok: true,
      restoredId: String(backupSeq.sequenceID),
      restoredSequenceId: String(backupSeq.sequenceID),
      restoredName: String(backupSeq.name || restoreName),
      restoredSequenceName: String(backupSeq.name || restoreName),
      deletedCutSequence: false,
      trashedCutSequence: trashedCut,
      trashMovedToBin: movedTrash,
      trashSequenceName: trashName,
      deletedBackupSequence: false,
      activated: true
    });
  } catch (err) {
    return mazJson(false, "revertAutoCut failed: " + String(err), { error: String(err) });
  }
}
/** Delete empty backup bins from rootItem.children only (no deep walk). */
function mazRemoveEmptyBackupBin() {
  var removedAny = false, names = {}, i;
  names[MAZ_BIN] = true;
  names["_AutoCut_Backups"] = true;
  names["__AutoCut_Backups"] = true;
  names["AutoCut Backups"] = true;
  try {
    if (!app.project || !app.project.rootItem || !app.project.rootItem.children) return false;
    // Walk a snapshot of indexes because deleteBin shifts children
    var n = app.project.rootItem.children.numItems;
    for (i = n - 1; i >= 0; i--) {
      try {
        var child = app.project.rootItem.children[i];
        if (!child) continue;
        var isBin = false;
        try {
          if (typeof ProjectItemType !== "undefined" && child.type === ProjectItemType.BIN) isBin = true;
          else if (child.type === 2) isBin = true;
        } catch (tErr) {}
        if (!isBin) continue;
        if (!names[String(child.name || "")]) continue;
        var childCount = -1;
        try {
          if (child.children && child.children.numItems !== undefined) {
            childCount = Number(child.children.numItems) || 0;
          }
        } catch (cErr) { childCount = mazBackupBinChildCount(child); }
        if (childCount === 0 && typeof child.deleteBin === "function") {
          child.deleteBin();
          removedAny = true;
        }
      } catch (e) {}
    }
  } catch (e2) {}
  return removedAny;
}
/**
 * Safe Done/orphan sweep: close backup timeline tabs, deleteSequence only,
 * then delete empty BIN folders. Never calls .deleteBin() on sequence items.
 * Always returns { removed, removedBin, errors, trace } — never throws.
 */
function mazSweepBackupSequences(preferId, preferName) {
  var removed = 0, removedBin = false, errors = [], trace = [], i, bi, ci;
  var origActiveId = "";
  var toDelete = [], seen = {};
  var binNames = {};
  binNames[MAZ_BIN] = true;
  binNames["_AutoCut_Backups"] = true;
  binNames["__AutoCut_Backups"] = true;
  binNames["AutoCut Backups"] = true;

  function enqueue(seq, name, projectItem) {
    var sid = "";
    var sn = name ? String(name) : "";
    try { if (seq) sid = String(seq.sequenceID || ""); } catch (e0) { sid = ""; }
    try { if (!sn && seq) sn = String(seq.name || ""); } catch (e1) {}
    try { if (!sn && projectItem) sn = String(projectItem.name || ""); } catch (e2) {}
    if (origActiveId && sid && sid === origActiveId) return;
    var matchId = preferId && sid && sid === String(preferId);
    var matchName = preferName && sn && sn === String(preferName);
    var matchPrefix = mazIsAutoCutDebrisName(sn);
    if (!(matchId || matchName || matchPrefix)) return;
    var key = sid || ("name:" + sn);
    if (seen[key]) {
      if (projectItem && !seen[key].projectItem) seen[key].projectItem = projectItem;
      if (seq && !seen[key].sequence) seen[key].sequence = seq;
      return;
    }
    var entry = {
      sequence: seq || null,
      sequenceId: sid,
      name: sn,
      projectItem: projectItem || null
    };
    seen[key] = entry;
    toDelete.push(entry);
  }

  try {
    try {
      if (app.project && app.project.activeSequence) {
        origActiveId = String(app.project.activeSequence.sequenceID || "");
      }
    } catch (aErr) { origActiveId = ""; }
    trace.push("origActiveId=" + (origActiveId || "(none)"));

    // 1) app.project.sequences[]
    try {
      if (app.project && app.project.sequences) {
        for (i = 0; i < app.project.sequences.numSequences; i++) {
          try {
            var s = app.project.sequences[i];
            if (!s) continue;
            enqueue(s, String(s.name || ""), null);
          } catch (loopErr) {
            errors.push(String(loopErr));
          }
        }
      }
    } catch (seqErr) {
      errors.push("sequences scan: " + String(seqErr));
    }

    // 2) Explicit rootItem.children backup bins → enqueue sequence children (projectItem for id only)
    try {
      if (app.project && app.project.rootItem && app.project.rootItem.children) {
        for (bi = 0; bi < app.project.rootItem.children.numItems; bi++) {
          try {
            var bin = app.project.rootItem.children[bi];
            if (!bin) continue;
            var isBin = false;
            try {
              if (typeof ProjectItemType !== "undefined" && bin.type === ProjectItemType.BIN) isBin = true;
              else if (bin.type === 2) isBin = true;
            } catch (tErr) {}
            if (!isBin) continue;
            if (!binNames[String(bin.name || "")]) continue;
            if (!bin.children) continue;
            for (ci = 0; ci < bin.children.numItems; ci++) {
              try {
                var child = bin.children[ci];
                if (!child) continue;
                var childName = String(child.name || "");
                var linked = null;
                try {
                  if (mazIsSeqItem(child)) linked = mazSeqFromItem(child);
                } catch (lErr) { linked = null; }
                enqueue(linked, childName, child);
              } catch (childErr) {
                errors.push("bin child: " + String(childErr));
              }
            }
          } catch (binErr) {
            errors.push("bin scan: " + String(binErr));
          }
        }
      }
    } catch (rootErr) {
      errors.push("rootItem backup-bin scan: " + String(rootErr));
    }

    trace.push("candidates=" + toDelete.length);

    for (i = 0; i < toDelete.length; i++) {
      try {
        var entry = toDelete[i];
        if (!entry || !entry.sequence) {
          errors.push("skip no-sequence: " + ((entry && entry.name) || "?"));
          trace.push("skip:" + ((entry && entry.name) || "?"));
          continue;
        }
        // Close open Timeline tab before deleteSequence (clone often leaves backup tab open)
        try {
          var didClose = mazCloseSeqTimelineTab(entry.sequence);
          trace.push("closeTab:" + entry.name + "=" + (didClose ? "1" : "0"));
        } catch (closeErr) {
          errors.push("closeTab: " + String(closeErr));
        }
        // Re-activate original cut sequence so delete is not blocked on backup being active
        try {
          if (origActiveId) {
            if (typeof app.project.openSequence === "function") {
              app.project.openSequence(String(origActiveId));
            } else {
              var origSeq = mazFindSeqByIdFlat(origActiveId);
              if (origSeq) app.project.activeSequence = origSeq;
            }
          }
        } catch (reAct) {
          errors.push("reactivate: " + String(reAct));
        }
        try {
          if (mazDeleteBackupEntry(entry)) {
            removed++;
            trace.push("deleted:" + entry.name);
          } else {
            errors.push("delete failed: " + (entry.name || entry.sequenceId || "?"));
            trace.push("deleteFail:" + (entry.name || "?"));
          }
        } catch (delErr) {
          errors.push("delete exception: " + String(delErr));
          trace.push("deleteEx:" + String(delErr));
        }
      } catch (itemErr) {
        errors.push("item: " + String(itemErr));
      }
    }

    // Ensure original timeline is active after deletes
    try {
      if (origActiveId) {
        if (typeof app.project.openSequence === "function") {
          app.project.openSequence(String(origActiveId));
        }
      }
    } catch (finalAct) {}

    // Only deleteBin on empty BIN folders — never on sequence ProjectItems
    try {
      removedBin = mazRemoveEmptyBackupBin();
      trace.push("removedBin=" + (removedBin ? "1" : "0"));
    } catch (binCleanErr) {
      errors.push("bin cleanup: " + String(binCleanErr));
    }
  } catch (outer) {
    errors.push("sweep outer: " + String(outer));
    trace.push("outer:" + String(outer));
  }
  return { removed: removed, removedBin: removedBin, errors: errors, trace: trace };
}
/**
 * Done cleanup — always returns valid JSON (never throws through evalScript).
 * Deletes only lightweight __AutoCut_Backup_*; defers heavy __AutoCut_Trash_* to
 * createRevertSnapshot / sweepOrphanBackups so Done never blocks.
 */
function discardRevertSnapshot(paramsJson) {
  try {
    var params = {};
    try { params = mazParseBackupArgs(paramsJson); } catch (pErr) { params = {}; }
    var backupId = params.backupId ? String(params.backupId) : (params.backupSequenceId ? String(params.backupSequenceId) : "");
    var backupName = params.backupName ? String(params.backupName) : "";
    // Done: backup sequences + empty bin only — never deleteSequence on __AutoCut_Trash_*
    var debris = { removed: 0, removedBin: false };
    try { debris = mazPurgeAutoCutBackupsOnly(); } catch (tErr) { debris = { removed: 0, removedBin: false }; }
    var totalRemoved = debris.removed || 0;
    var payload = {
      ok: totalRemoved > 0 || !!debris.removedBin,
      removed: totalRemoved,
      trashRemoved: 0,
      removedBin: !!debris.removedBin,
      errors: [],
      trace: ["done:backupsOnly", "removed=" + totalRemoved, "removedBin=" + (debris.removedBin ? "1" : "0")],
      backupId: backupId,
      backupName: backupName
    };
    if (totalRemoved <= 0 && !payload.removedBin) {
      return mazJson(false, "Done failed: no backup sequences removed (removed=0).", payload);
    }
    return mazJson(true, "Backup snapshots discarded.", payload);
  } catch (e) {
    return mazJson(false, "discardRevertSnapshot failed: " + String(e), {
      ok: false, removed: 0, trashRemoved: 0, error: String(e), errors: [String(e)], trace: ["fatal:" + String(e)]
    });
  }
}
/** Startup / Refresh orphan sweep — always returns valid JSON. */
function sweepOrphanBackups() {
  try {
    // Delete __AutoCut_Backup_* + __AutoCut_Trash_*, then empty _AutoCut_Backups / __AutoCut_Backups
    var debris = { removed: 0, removedBin: false };
    try { debris = mazPurgeAutoCutDebris(); } catch (dErr) { debris = { removed: 0, removedBin: false }; }
    var result = mazSweepBackupSequences("", "");
    return mazJson(true, "Orphan backup sweep complete.", {
      ok: true,
      removed: (debris.removed || 0) + (result.removed || 0),
      removedBin: !!(debris.removedBin || result.removedBin),
      errors: result.errors || [],
      trace: result.trace || []
    });
  } catch (e) {
    return mazJson(false, "sweepOrphanBackups failed: " + String(e), {
      ok: false, removed: 0, error: String(e), errors: [String(e)], trace: ["fatal:" + String(e)]
    });
  }
}
function runAutoCut(paramsJson) {
  var snap = null, seq = null, qeSeq = null, linkGroups = [];
  var outOk = false, outMsg = "", outData = null;
  var restoreMeta = { locks: false, syncLocks: false, relinkedSegments: 0, linkedSelection: false };
  try {
    if (!app || !app.project || !app.project.activeSequence) {
      return mazJson(false, "No active sequence.");
    }
    seq = app.project.activeSequence;
    mazEmitProgress(5, "Creating revert snapshot...");
    var params = mazParse(paramsJson), perTrack = params.perTrackRanges || {}, enabled = params.enabledTracks || [];
    var marginBeforeSec = Number(params.marginBeforeSec); if (isNaN(marginBeforeSec)) marginBeforeSec = 0.08;
    var marginAfterSec = Number(params.marginAfterSec); if (isNaN(marginAfterSec)) marginAfterSec = 0.08;
    var minSilenceSec = Number(params.minSilenceSec); if (isNaN(minSilenceSec)) minSilenceSec = 0.35;
    // Official 1:1 default: do not pull sibling audio via media-overlap unless explicitly enabled
    var cutSiblingAudio = !!params.cutSiblingAudio;
    var perTrackIndependent = !!params.perTrackIndependent, silenceMode = params.silenceMode ? String(params.silenceMode) : "keepSpaces";
    var et = [], ei; for (ei = 0; ei < enabled.length; ei++) { var en = Number(enabled[ei]); if (!isNaN(en) && en >= 0) et.push(en); } enabled = et;
    if ((perTrackIndependent || enabled.length > 1) && silenceMode !== "keepSpaces") silenceMode = "keepSpaces";
    // Pre-cut capture: locks, sync locks, targets, linked-selection + per-group wasLinked
    qeSeq = mazEnableQE();
    snap = mazSnapHeaders(seq, qeSeq);
    mazSetLinkedSel(false);
    var fps = mazFps(seq), seqDur = mazSeqDur(seq), trackKeys = {}, key;
    for (key in perTrack) if (perTrack.hasOwnProperty(key) && String(Number(key)) === String(key)) trackKeys[Number(key)] = true;
    for (ei = 0; ei < enabled.length; ei++) trackKeys[enabled[ei]] = true;
    var keys = mazKeys(trackKeys), deletedCount = 0, deletedSeconds = 0, summaries = [], errors = [], tk, r;
    var totalCuts = 0, cutIndex = 0, lastEmitCut = -999;
    var prepared = [];
    for (tk = 0; tk < keys.length; tk++) {
      var preIdx = keys[tk];
      var preRaw = perTrack[String(preIdx)] || [];
      // Eu parity: mb=marginBefore, ma=marginAfter → start+=before, end-=after
      var preWork = mazPrepareRanges(preRaw, marginBeforeSec, marginAfterSec, seqDur, minSilenceSec);
      totalCuts += preWork.length;
      prepared.push({ trackIdx: preIdx, work: preWork });
    }
    if (totalCuts < 1) totalCuts = 1;
    mazEmitProgress(10, "Cutting timeline...");
    for (tk = 0; tk < prepared.length; tk++) {
      var trackIdx = prepared[tk].trackIdx, trackName = "A" + (trackIdx + 1);
      var work = prepared[tk].work;
      var group = mazCharGroup(seq, trackIdx, cutSiblingAudio);
      var wasLinked = mazGroupWasLinked(seq, group);
      linkGroups.push({
        audio: group.audio.slice(0),
        video: group.video.slice(0),
        wasLinked: wasLinked,
        trackIndex: trackIdx
      });
      var groupName = trackName;
      try {
        var atr = seq.audioTracks[trackIdx];
        if (atr && atr.name) groupName = String(atr.name);
      } catch (gn) {}
      var summary = {
        trackName: trackName, trackIndex: trackIdx, trackLabel: trackName,
        isolatedVideoTracks: group.video.slice(0), isolatedAudioTracks: group.audio.slice(0),
        rangesProcessed: work.length, razorsApplied: 0, clipsLifted: 0, regionsCut: 0, regionsTotal: work.length,
        isolatedGroup: { audio: group.audio, video: group.video },
        linkMethod: group.method || "none",
        wasLinked: wasLinked,
        cutSiblingAudio: cutSiblingAudio,
        linkedLabels: [], errors: []
      };
      var li, labels = []; for (li = 0; li < group.video.length; li++) labels.push("V" + (group.video[li] + 1));
      for (li = 0; li < group.audio.length; li++) labels.push("A" + (group.audio[li] + 1));
      summary.linkedLabels = labels;
      try {
        mazIsolate(seq, qeSeq, group.audio, group.video);
        for (r = 0; r < work.length; r++) {
          cutIndex++;
          if (cutIndex === 1 || cutIndex === totalCuts || (cutIndex - lastEmitCut) >= 10) {
            lastEmitCut = cutIndex;
            var pctCut = 10 + Math.floor((cutIndex / totalCuts) * 80);
            if (pctCut > 90) pctCut = 90;
            mazEmitProgress(
              pctCut,
              "Cutting " + groupName + " (" + cutIndex + "/" + totalCuts + ")..."
            );
          }
          try {
            // Frame-accurate snap before razor/lift (Official batch-cut frame list parity)
            var cutStart = mazSnapToFrame(work[r].start, fps);
            var cutEnd = mazSnapToFrame(work[r].end, fps);
            if (!(cutEnd > cutStart)) {
              var skipMsg = "Skipped zero-width frame window on " + trackName + " [" + cutStart.toFixed(5) + "," + cutEnd.toFixed(5) + "]";
              summary.errors.push(skipMsg);
              errors.push({ trackIndex: trackIdx, trackName: trackName, start: cutStart, end: cutEnd, error: skipMsg });
              continue;
            }
            var rz1 = mazRazorTracks(qeSeq, cutStart, fps, group.audio, group.video);
            var rz2 = mazRazorTracks(qeSeq, cutEnd, fps, group.audio, group.video);
            summary.razorsApplied += (rz1.razored || 0) + (rz2.razored || 0);
            var lifted = mazLiftWindow(qeSeq, cutStart, cutEnd, group.audio, group.video);
            summary.clipsLifted += lifted;
            if (lifted <= 0) {
              var miss = "No clips lifted on " + trackName + " [" + cutStart.toFixed(3) + "," + cutEnd.toFixed(3) + "] group=" + labels.join("+");
              summary.errors.push(miss); errors.push({ trackIndex: trackIdx, trackName: trackName, start: cutStart, end: cutEnd, error: miss });
            } else {
              deletedCount++; deletedSeconds += (cutEnd - cutStart); summary.regionsCut++;
            }
          } catch (rangeErr) {
            var em = String(rangeErr); summary.errors.push(em);
            errors.push({ trackIndex: trackIdx, trackName: trackName, start: work[r].start, end: work[r].end, error: em });
          }
        }
      } catch (trackErr) {
        summary.error = String(trackErr); summary.errors.push(String(trackErr));
        errors.push({ trackIndex: trackIdx, trackName: trackName, error: String(trackErr) });
      }
      summaries.push(summary);
    }
    outOk = deletedCount > 0;
    outMsg = deletedCount > 0
      ? ("Auto-cut complete. Lifted " + deletedCount + " region(s), ~" + deletedSeconds.toFixed(2) + "s.")
      : "No regions cut.";
    outData = {
      deletedCount: deletedCount,
      deletedSeconds: deletedSeconds,
      silenceMode: silenceMode,
      cutSiblingAudio: cutSiblingAudio,
      forcedKeepSpaces: (perTrackIndependent || enabled.length > 1),
      trackSummaries: summaries,
      errors: errors,
      fps: fps
    };
  } catch (e) {
    outOk = false;
    outMsg = "runAutoCut failed: " + String(e);
    outData = { errors: [{ error: String(e) }] };
  } finally {
    // Match autocut_ref: restore track lock/sync/target headers only.
    // Do NOT run per-segment setSelected/linkSelection (causes timeline thrashing).
    try { mazEmitProgress(95, "Restoring track locks & sync locks..."); } catch (pe1) {}
    try {
      if (seq) {
        // Refresh QE sequence handle so syncLock writes hit live timeline tracks
        try {
          if (typeof app.enableQE === "function") app.enableQE();
          if (typeof qe !== "undefined" && qe && qe.project && typeof qe.project.getActiveSequence === "function") {
            var qeFresh = qe.project.getActiveSequence();
            if (qeFresh) qeSeq = qeFresh;
          }
        } catch (qeRef) {}
        mazRestoreHeaders(seq, qeSeq, snap);
        restoreMeta.locks = true;
        restoreMeta.syncLocks = true;
        if (snap && snap.linkedSelection && snap.linkedSelection.known) restoreMeta.linkedSelection = true;
      }
    } catch (restoreErr) {}
    try {
      // Single lightweight selection clear — no per-segment UI loop
      if (seq) mazClearAllClipSelection(seq);
    } catch (clearErr) {}
    restoreMeta.relinkedSegments = 0;
    try {
      if (!outData) outData = {};
      outData.postCutRestore = restoreMeta;
      outData.postCutRestoreMessage =
        "Post-cut state restored: locks=" + (restoreMeta.locks ? "restored" : "skipped") +
        ", syncLocks=" + (restoreMeta.syncLocks ? "restored" : "skipped") +
        ", relinkedSegments=0";
      if (outMsg) outMsg = outMsg + " " + outData.postCutRestoreMessage;
    } catch (metaErr) {}
    try {
      if (outOk) mazEmitProgress(100, "Auto-Cut complete");
    } catch (pe2) {}
  }
  return mazJson(outOk, outMsg, outData);
}
