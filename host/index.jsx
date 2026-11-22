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
    // Plain number (seconds or ticks)
    if (typeof t === "number" && !isNaN(t)) return t > 86400 ? t / MAZ_TICKS : t;
    // QETime / Time objects — prefer ticks (most reliable on QE track items).
    if (typeof t === "object") {
      if (t.ticks !== undefined && t.ticks !== null && String(t.ticks) !== "") {
        var tk0 = Number(t.ticks);
        if (!isNaN(tk0)) return tk0 / MAZ_TICKS;
      }
      if (typeof t.secs === "number" && !isNaN(t.secs)) return t.secs;
      if (typeof t.seconds === "number" && !isNaN(t.seconds)) return t.seconds;
      if (t.seconds !== undefined && t.seconds !== null) {
        var n0 = Number(t.seconds);
        if (!isNaN(n0)) return n0 > 86400 ? n0 / MAZ_TICKS : n0;
      }
      if (typeof t.getSeconds === "function") {
        var gs = Number(t.getSeconds());
        if (!isNaN(gs)) return gs > 86400 ? gs / MAZ_TICKS : gs;
      }
      if (typeof t.ticks === "function") {
        var tkFn = Number(t.ticks());
        if (!isNaN(tkFn)) return tkFn / MAZ_TICKS;
      }
    }
    if (t.ticks !== undefined) { var tk = Number(t.ticks); if (!isNaN(tk)) return tk / MAZ_TICKS; }
    var asNum = Number(t); if (!isNaN(asNum)) return asNum > 86400 ? asNum / MAZ_TICKS : asNum;
    // Last resort: numeric prefix from timecode/string
    var m = String(t).match(/([0-9]+(?:\.[0-9]+)?)/);
    if (m) {
      var p = Number(m[1]);
      if (!isNaN(p) && p < 86400) return p;
    }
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
 * Tier-2 sibling match: same mediaPath/projectItem AND identical start/end ticks
 * (strict multi-channel pair, e.g. dual-mono A5+A6). Avoids heuristic overlap expansion.
 */
function mazFindTracksByExactMediaBounds(seq, aClip, kind, excludeTrackIdx) {
  var map = {};
  if (!seq || !aClip) return mazKeys(map);
  var aStartTk = mazTicksOf(aClip.start), aEndTk = mazTicksOf(aClip.end);
  if (aStartTk === null || aEndTk === null) return mazKeys(map);
  var aPiNode = mazProjectItemNodeId(aClip);
  var aPath = mazNormPath(mazPath(aClip));
  if (!aPiNode && !aPath) return mazKeys(map);
  var n = mazNumTracks(seq, kind), ti, ci, tr, other;
  var skip = excludeTrackIdx !== undefined && excludeTrackIdx !== null ? Number(excludeTrackIdx) : NaN;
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
        var oStartTk = mazTicksOf(other.start), oEndTk = mazTicksOf(other.end);
        if (oStartTk === null || oEndTk === null) continue;
        if (oStartTk === aStartTk && oEndTk === aEndTk) map[ti] = true;
      } catch (e) {}
    }
  }
  return mazKeys(map);
}
/**
 * Resolve character/track group for an audio track.
 * opts.restrictAudio — when set (typically enabledTracks), never pull unrequested
 *   audio siblings (e.g. A5 when only A6 is selected). Video links still expand.
 * opts.firstClipOnly — stop after the first valid seed clip (faster for cut paths).
 */
function mazCharGroup(seq, trackIdx, opts) {
  var aMap = {}, vMap = {}, ti = Number(trackIdx), method = "none";
  var restrictAudio = null, firstClipOnly = false;
  if (opts) {
    if (opts.restrictAudio && opts.restrictAudio.length) restrictAudio = opts.restrictAudio;
    if (opts.firstClipOnly) firstClipOnly = true;
  }
  aMap[ti] = true;
  try {
    var tr = mazDom(seq, "audio", ti), c;
    if (tr && tr.clips) for (c = 0; c < tr.clips.numItems; c++) {
      var clip = tr.clips[c]; if (!clip) continue;
      var selfLoc = mazFindTrackForItem(seq, clip);
      if (!selfLoc || selfLoc.kind !== "audio" || Number(selfLoc.index) !== ti) continue;
      // Tier 1: explicit Premiere links
      var linked = mazFindLinked(seq, clip), i;
      for (i = 0; i < linked.video.length; i++) vMap[linked.video[i]] = true;
      for (i = 0; i < linked.audio.length; i++) {
        // Keep unselected dual-mono / game-audio siblings out of the cut group.
        if (restrictAudio && Number(linked.audio[i]) !== ti && !mazInList(restrictAudio, linked.audio[i])) continue;
        aMap[linked.audio[i]] = true;
      }
      if (linked.video.length || linked.audio.length) method = "linked";
      // Tier 2 video: exact media + identical ticks when no linked V
      if (mazKeys(vMap).length === 0) {
        var fallbackV = mazFindTracksByExactMediaBounds(seq, clip, "video", null), fi;
        for (fi = 0; fi < fallbackV.length; fi++) vMap[fallbackV[fi]] = true;
        if (fallbackV.length) method = method === "linked" ? "linked+media" : "media";
      }
      // Tier 2 audio: exact multi-channel siblings only when unrestricted or also enabled
      var fallbackA = mazFindTracksByExactMediaBounds(seq, clip, "audio", ti), ai, addedA = false;
      for (ai = 0; ai < fallbackA.length; ai++) {
        if (restrictAudio && !mazInList(restrictAudio, fallbackA[ai])) continue;
        aMap[fallbackA[ai]] = true;
        addedA = true;
      }
      if (addedA) method = method === "none" ? "media" : (method.indexOf("media") >= 0 ? method : method + "+media");
      if (firstClipOnly) break;
    }
  } catch (e) {}
  return { audio: mazKeys(aMap), video: mazKeys(vMap), method: method };
}
/**
 * Prefer a frozen Stage-4 group; otherwise compute with enabled-track audio scope.
 * Prevents Stage-5 post-razor link expansion (e.g. V1+A6 → V1+A5+A6).
 */
function mazPickCharGroup(seq, trackIdx, enabled, frozenGroups) {
  var key = String(trackIdx), fg = null;
  if (frozenGroups) {
    try { fg = frozenGroups[key] || frozenGroups[trackIdx] || null; } catch (e) { fg = null; }
  }
  if (fg && fg.audio && fg.audio.length) {
    var a = [], v = [], i;
    for (i = 0; i < fg.audio.length; i++) a.push(Number(fg.audio[i]));
    if (fg.video) for (i = 0; i < fg.video.length; i++) v.push(Number(fg.video[i]));
    return { audio: a, video: v, method: fg.method ? String(fg.method) : "frozen" };
  }
  return mazCharGroup(seq, trackIdx, { restrictAudio: enabled, firstClipOnly: true });
}
/**
 * Cut/validate track keys: when enabledTracks is non-empty, ONLY those tracks
 * (never stale perTrackRanges keys from prior runs / unchecked tracks).
 */
function mazResolveCutTrackKeys(perTrack, enabled) {
  var trackKeys = {}, key, ei;
  if (enabled && enabled.length) {
    for (ei = 0; ei < enabled.length; ei++) trackKeys[Number(enabled[ei])] = true;
    return mazKeys(trackKeys);
  }
  for (key in perTrack) {
    if (perTrack.hasOwnProperty(key) && String(Number(key)) === String(key)) trackKeys[Number(key)] = true;
  }
  return mazKeys(trackKeys);
}
function mazReadMuted(dom) {
  try { if (dom && typeof dom.isMuted === "function") return !!dom.isMuted(); } catch (e) {}
  try { if (dom && dom.mute !== undefined && dom.mute !== null) return !!dom.mute; } catch (e2) {}
  return false;
}
function mazSetMuted(dom, muted) {
  try {
    if (dom && typeof dom.setMute === "function") {
      dom.setMute(muted ? 1 : 0);
      return true;
    }
  } catch (e) {}
  try {
    if (dom) {
      dom.mute = !!muted;
      return true;
    }
  } catch (e2) {}
  return false;
}
/** QE solo read — null when unreadable (caller leaves untouched on restore). */
function mazReadSolo(qe) {
  try { if (qe && typeof qe.getSolo === "function") return !!qe.getSolo(); } catch (e0) {}
  try { if (qe && typeof qe.isSolo === "function") return !!qe.isSolo(); } catch (e1) {}
  try { if (qe && qe.solo !== undefined && qe.solo !== null) return !!qe.solo; } catch (e2) {}
  return null;
}
function mazSetSolo(qe, on) {
  var ok = false, v = on ? true : false;
  if (!qe) return false;
  try { if (typeof qe.setSolo === "function") { qe.setSolo(v); ok = true; } } catch (e1) {}
  try { qe.solo = v; ok = true; } catch (e2) {}
  return ok;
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
      var soloRead = mazReadSolo(qe);
      snap[k].push({
        index: i,
        wasLocked: wasLocked,
        wasSyncLocked: wasSyncLocked,
        locked: wasLocked,
        muted: mazReadMuted(dom),
        solo: soloRead,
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
      if (e.muted !== undefined && e.muted !== null) mazSetMuted(dom, !!e.muted);
      if (e.solo !== undefined && e.solo !== null) mazSetSolo(qe, !!e.solo);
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
/** Clear selection only on the given group tracks (faster than whole-sequence clear). */
function mazClearGroupClipSelection(seq, audioIndices, videoIndices) {
  if (!seq) return;
  function clearKind(kind, indices) {
    var i, ci, tr, clip;
    for (i = 0; i < (indices || []).length; i++) {
      tr = mazDom(seq, kind, indices[i]);
      if (!tr || !tr.clips) continue;
      for (ci = 0; ci < tr.clips.numItems; ci++) {
        try {
          clip = tr.clips[ci];
          if (clip && typeof clip.setSelected === "function") clip.setSelected(false, true);
        } catch (e) {}
      }
    }
  }
  try { clearKind("video", videoIndices); } catch (e) {}
  try { clearKind("audio", audioIndices); } catch (e2) {}
}
/**
 * Capture pre-cut clip-link relationships for a character group.
 * Records which V/A clips are linked (ticks, media, track sets) so post-razor
 * Keep segments can be re-linked after Stage 4/5.
 */
function mazCaptureClipLinkMap(seq, audioIndices, videoIndices) {
  var map = {
    audioTracks: (audioIndices || []).slice(0),
    videoTracks: (videoIndices || []).slice(0),
    wasLinked: false,
    entries: [],
    entryCount: 0
  };
  if (!seq) return map;
  var seen = {}, i, ci, tr, clip, linked, st, et, key, entry, li, aTracks, vTracks;
  function pushEntry(seedKind, seedTrack, seedClip) {
    if (!seedClip || !mazClipHasLinks(seedClip)) return;
    st = mazTicksOf(seedClip.start);
    et = mazTicksOf(seedClip.end);
    if (st === null || et === null) return;
    linked = mazFindLinked(seq, seedClip);
    aTracks = [];
    vTracks = [];
    if (seedKind === "audio") aTracks.push(Number(seedTrack));
    else vTracks.push(Number(seedTrack));
    for (li = 0; li < (linked.audio || []).length; li++) {
      if (!mazInList(aTracks, linked.audio[li])) aTracks.push(Number(linked.audio[li]));
    }
    for (li = 0; li < (linked.video || []).length; li++) {
      if (!mazInList(vTracks, linked.video[li])) vTracks.push(Number(linked.video[li]));
    }
    // Only keep entries that span both A and V (true A/V link groups).
    if (!aTracks.length || !vTracks.length) return;
    key = String(st) + "|" + String(et) + "|A" + aTracks.join(",") + "|V" + vTracks.join(",");
    if (seen[key]) return;
    seen[key] = true;
    entry = {
      startTicks: st,
      endTicks: et,
      startSec: mazSec(seedClip.start, NaN),
      endSec: mazSec(seedClip.end, NaN),
      audioTracks: aTracks,
      videoTracks: vTracks,
      mediaPath: mazNormPath(mazPath(seedClip)),
      projectItemNodeId: mazProjectItemNodeId(seedClip) || ""
    };
    map.entries.push(entry);
    map.wasLinked = true;
  }
  for (i = 0; i < (audioIndices || []).length; i++) {
    tr = mazDom(seq, "audio", audioIndices[i]);
    if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        clip = tr.clips[ci];
        if (clip) pushEntry("audio", audioIndices[i], clip);
      } catch (eA) {}
    }
  }
  for (i = 0; i < (videoIndices || []).length; i++) {
    tr = mazDom(seq, "video", videoIndices[i]);
    if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        clip = tr.clips[ci];
        if (clip) pushEntry("video", videoIndices[i], clip);
      } catch (eV) {}
    }
  }
  if (!map.wasLinked) {
    map.wasLinked = mazGroupWasLinked(seq, { audio: map.audioTracks, video: map.videoTracks });
  }
  map.entryCount = map.entries.length;
  return map;
}
/** True when this character group should keep A/V links across razor/delete. */
function mazShouldPreserveLinks(linkMap, group) {
  if (linkMap && linkMap.wasLinked) return true;
  if (group && group.method && String(group.method).indexOf("linked") >= 0) {
    if (group.video && group.video.length && group.audio && group.audio.length) return true;
  }
  return false;
}
/**
 * Fast probe: any unlinked audio AND unlinked video remain on the group tracks?
 * When false, the safety relink can no-op without building tick buckets.
 */
function mazGroupHasUnlinkedPairCandidate(seq, audioIndices, videoIndices) {
  var hasA = false, hasV = false, i, ci, tr, clip;
  if (!seq) return false;
  for (i = 0; i < (audioIndices || []).length && !hasA; i++) {
    tr = mazDom(seq, "audio", audioIndices[i]);
    if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        clip = tr.clips[ci];
        if (clip && !mazClipHasLinks(clip)) { hasA = true; break; }
      } catch (eA) {}
    }
  }
  if (!hasA) return false;
  for (i = 0; i < (videoIndices || []).length && !hasV; i++) {
    tr = mazDom(seq, "video", videoIndices[i]);
    if (!tr || !tr.clips) continue;
    for (ci = 0; ci < tr.clips.numItems; ci++) {
      try {
        clip = tr.clips[ci];
        if (clip && !mazClipHasLinks(clip)) { hasV = true; break; }
      } catch (eV) {}
    }
  }
  return hasA && hasV;
}
/**
 * Link V/A segments that share identical (start.ticks, end.ticks).
 * Used for:
 *   1) pre-cut / pre-delete ensure-linked pass (only when unlinked pairs exist)
 *   2) post-op fast safety pass (early-outs when everything already linked)
 * Skips already-linked clips. Collects all matching unlinked buckets first, then
 * links them in one pass (clear once / deselect per bucket — no full-group
 * re-scan between pairs).
 */
function mazRelinkMatchingSegments(seq, audioIndices, videoIndices) {
  if (!seq) return 0;
  if (!audioIndices || !audioIndices.length || !videoIndices || !videoIndices.length) return 0;
  // Fast path: nothing to do if every clip is already linked (or no V/A pair left).
  if (!mazGroupHasUnlinkedPairCandidate(seq, audioIndices, videoIndices)) return 0;
  var buckets = {}, key, linkedCount = 0, work = [], wi;
  function collect(kind, indices) {
    var i, ci, tr, clip, st, et, bkey;
    for (i = 0; i < (indices || []).length; i++) {
      tr = mazDom(seq, kind, indices[i]);
      if (!tr || !tr.clips) continue;
      for (ci = 0; ci < tr.clips.numItems; ci++) {
        try {
          clip = tr.clips[ci];
          if (!clip) continue;
          if (mazClipHasLinks(clip)) continue;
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
    if (!buckets[key].video.length || !buckets[key].audio.length) continue;
    work.push(buckets[key]);
  }
  if (!work.length) return 0;
  try { mazClearGroupClipSelection(seq, audioIndices, videoIndices); } catch (e0) {}
  for (wi = 0; wi < work.length; wi++) {
    try {
      var bucket = work[wi], si, clip, selected = 0;
      for (si = 0; si < bucket.video.length; si++) {
        clip = bucket.video[si];
        if (clip && typeof clip.setSelected === "function") {
          clip.setSelected(true, true);
          selected++;
        }
      }
      for (si = 0; si < bucket.audio.length; si++) {
        clip = bucket.audio[si];
        if (clip && typeof clip.setSelected === "function") {
          clip.setSelected(true, true);
          selected++;
        }
      }
      if (selected >= 2 && typeof seq.linkSelection === "function") {
        seq.linkSelection();
        linkedCount++;
      }
      // Deselect only this bucket (avoid full-group clear between pairs).
      for (si = 0; si < bucket.video.length; si++) {
        clip = bucket.video[si];
        if (clip && typeof clip.setSelected === "function") clip.setSelected(false, true);
      }
      for (si = 0; si < bucket.audio.length; si++) {
        clip = bucket.audio[si];
        if (clip && typeof clip.setSelected === "function") clip.setSelected(false, true);
      }
    } catch (linkErr) {}
  }
  try { mazClearGroupClipSelection(seq, audioIndices, videoIndices); } catch (e2) {}
  return linkedCount;
}
/**
 * Ensure the character group's current V/A clips are linked BEFORE razor/delete
 * so Premiere can keep sections linked naturally during the edit.
 * When capture already found real A/V links (entryCount>0) and no unlinked
 * leftovers remain, returns 0 without any selection thrash.
 */
function mazEnsureGroupPrelinked(seq, linkMap, group) {
  if (!mazShouldPreserveLinks(linkMap, group)) return 0;
  var aTracks = (linkMap && linkMap.audioTracks && linkMap.audioTracks.length)
    ? linkMap.audioTracks
    : ((group && group.audio) ? group.audio : []);
  var vTracks = (linkMap && linkMap.videoTracks && linkMap.videoTracks.length)
    ? linkMap.videoTracks
    : ((group && group.video) ? group.video : []);
  if (!aTracks.length || !vTracks.length) return 0;
  if (linkMap) linkMap.wasLinked = true;
  // Already linked at capture and still linked → do not one-by-one reselect.
  if (linkMap && linkMap.entryCount > 0 &&
      !mazGroupHasUnlinkedPairCandidate(seq, aTracks, vTracks)) {
    linkMap.skippedPrelinkAlreadyLinked = true;
    return 0;
  }
  return mazRelinkMatchingSegments(seq, aTracks, vTracks);
}
/**
 * Safety-only relink for wasLinked groups.
 * Skips maps marked skipSafetyRelink (linkedSelection preserved links during edit).
 * Early-outs when already linked.
 */
function mazRestoreClipLinks(seq, linkMaps) {
  var total = 0, i, map, aTracks, vTracks;
  if (!seq || !linkMaps || !linkMaps.length) return 0;
  for (i = 0; i < linkMaps.length; i++) {
    map = linkMaps[i];
    if (!map || !map.wasLinked) continue;
    if (map.skipSafetyRelink) continue;
    aTracks = map.audioTracks || [];
    vTracks = map.videoTracks || [];
    if (!aTracks.length || !vTracks.length) continue;
    total += mazRelinkMatchingSegments(seq, aTracks, vTracks);
  }
  return total;
}
/**
 * Shared post-edit cleanup: fast safety relink (only unlinked leftovers),
 * clear selection, then restore mute/solo/lock/sync/target/linkedSelection.
 * deferRelink=true skips the safety pass (used when linkedSelection kept
 * wasLinked groups intact during Stage 4 razor — avoids safetyRelinked thrash).
 */
function mazPostEditRestoreState(seq, qeSeq, snap, linkMaps, restoreMeta, deferRelink) {
  if (!restoreMeta) restoreMeta = {};
  try { mazSetLinkedSel(false); } catch (lsOff) {}
  try {
    if (!deferRelink && seq && linkMaps && linkMaps.length) {
      restoreMeta.relinkedSegments = mazRestoreClipLinks(seq, linkMaps);
      restoreMeta.safetyRelink = true;
    } else {
      restoreMeta.relinkedSegments = 0;
      if (deferRelink) {
        restoreMeta.safetyRelink = false;
        restoreMeta.safetyRelinkSkipped = true;
      }
    }
  } catch (relinkErr) {
    if (restoreMeta.relinkedSegments === undefined || restoreMeta.relinkedSegments === null) {
      restoreMeta.relinkedSegments = 0;
    }
  }
  try { if (seq) mazClearAllClipSelection(seq); } catch (clearErr) {}
  try {
    if (seq) {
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
      restoreMeta.mute = true;
      restoreMeta.solo = true;
      if (snap && snap.linkedSelection && snap.linkedSelection.known) restoreMeta.linkedSelection = true;
    }
  } catch (restoreErr) {}
  return restoreMeta;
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
/**
 * Resolve Stage 4/5 margin seconds.
 * CRITICAL: never fall back to 0.08 on Validate-baked ranges. Doing so re-applies
 * Margin Before on top of the client bake (e.g. 70ms + 80ms ≈ 150ms ≈ ~4 frames
 * at 25–30fps) and leaves extra frames before every speech cut.
 */
function mazResolveCutMargins(params) {
  var rangesFromValidate = !!(params && (params.rangesFromValidate || params.marginsAlreadyApplied));
  var reqB = Number(params && params.marginBeforeSec);
  var reqA = Number(params && params.marginAfterSec);
  var liveB = Number(params && params.liveMarginBeforeSec);
  var liveA = Number(params && params.liveMarginAfterSec);
  var mb = 0, ma = 0, mode = "identity";
  if (rangesFromValidate) {
    mb = 0;
    ma = 0;
    mode = "baked-skip";
  } else if (!isNaN(reqB) || !isNaN(reqA)) {
    mb = isNaN(reqB) ? 0 : reqB;
    ma = isNaN(reqA) ? 0 : reqA;
    if (mb < 0) mb = 0;
    if (ma < 0) ma = 0;
    mode = (mb === 0 && ma === 0) ? "identity" : "apply";
  } else if (!isNaN(liveB) || !isNaN(liveA)) {
    // Live margins present but apply slots omitted → treat as already baked.
    mb = 0;
    ma = 0;
    mode = "live-present-skip";
  } else {
    mb = 0.08;
    ma = 0.08;
    mode = "legacy-default";
  }
  return {
    rangesFromValidate: rangesFromValidate,
    marginBeforeSec: mb,
    marginAfterSec: ma,
    requestedBeforeSec: isNaN(reqB) ? null : reqB,
    requestedAfterSec: isNaN(reqA) ? null : reqA,
    liveBeforeSec: isNaN(liveB) ? null : liveB,
    liveAfterSec: isNaN(liveA) ? null : liveA,
    mode: mode
  };
}
/** Snap seconds to the sequence frame grid (nearest). */
function mazSnapSecToFrame(sec, fps) {
  var s = Number(sec), f = Number(fps);
  if (isNaN(s)) return 0;
  if (isNaN(f) || f <= 0) return s;
  return Math.round(s * f) / f;
}
/**
 * Directional frame snap for silence delete windows so keep-padding does not grow:
 * start → floor (earlier / into silence), end → ceil (later / into silence).
 */
function mazSnapSilenceWindow(startSec, endSec, fps) {
  var f = Number(fps), s = Number(startSec), e = Number(endSec);
  if (isNaN(s) || isNaN(e)) return { start: startSec, end: endSec };
  if (isNaN(f) || f <= 0) return { start: s, end: e };
  var s2 = Math.floor(s * f + 1e-9) / f;
  var e2 = Math.ceil(e * f - 1e-9) / f;
  if (e2 > s2) return { start: s2, end: e2 };
  return { start: mazSnapSecToFrame(s, f), end: mazSnapSecToFrame(e, f) };
}
function mazPrepareRanges(raw, mb, ma, seqDur, minS, fps) {
  var prepared = [], i, snapped; if (!raw || !raw.length) return prepared;
  for (i = 0; i < raw.length; i++) {
    if (!raw[i]) continue; var s = Number(raw[i].start) + ma, e = Number(raw[i].end) - mb;
    if (isNaN(s) || isNaN(e)) continue; if (s < 0) s = 0; if (seqDur > 0 && e > seqDur) e = seqDur;
    if (!(e > s)) continue;
    snapped = mazSnapSilenceWindow(s, e, fps);
    s = snapped.start; e = snapped.end;
    if (s < 0) s = 0; if (seqDur > 0 && e > seqDur) e = seqDur;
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
function mazRazorTracks(qeSeq, seconds, fps, audioIdx, videoIdx) {
  var snapped = mazSnapSecToFrame(seconds, fps);
  var tc = mazTc(snapped, fps), ticks = String(Math.round(Number(snapped) * MAZ_TICKS));
  // Prefer ticks (frame-exact) over timecode to avoid NDF/fpsRounded drift.
  var formats = [ticks, tc, tc.replace(/:/g, ";")], razored = 0, lastErr = null, razoredAudio = [], razoredVideo = [];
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
function mazIsClipType(item) {
  try {
    if (!item) return false;
    var t = String(item.type || "");
    if (!t) return true; // some builds omit type on real clips
    t = t.toLowerCase();
    if (t === "empty" || t === "transition") return false;
    return t === "clip" || t.indexOf("clip") >= 0;
  } catch (e) { return !!item; }
}
/** fps-aware tolerance; post-razor edges often sit 1–3 frames off section times. */
function mazLiftTol(fps) {
  var f = Number(fps);
  var frame = (!isNaN(f) && f > 0) ? (1 / f) : 0.04;
  var t = frame * 3;
  if (t < 0.05) t = 0.05;
  if (t > 0.12) t = 0.12;
  return t;
}
/**
 * Silence-piece matcher — NEVER match a long spanning clip to a short window.
 * (Bug: ov>=winDur*0.45 made one unsplit A/V clip match all 142 silences → delete=1 then 141 misses.)
 */
function mazClipInLiftWindow(is, ie, startSec, endSec, tol) {
  if (isNaN(is) || isNaN(ie) || !(ie > is)) return false;
  if (!(endSec > startSec)) return false;
  var lo = startSec - tol, hi = endSec + tol;
  var clipDur = ie - is, winDur = endSec - startSec;
  // Hard reject: clip much longer than the silence section (= unsplit timeline span).
  if (clipDur > (winDur + tol * 2 + 0.15)) return false;
  if (is >= lo && ie <= hi) return true;
  var mid = (is + ie) * 0.5;
  if (mid >= startSec && mid <= endSec && clipDur <= (winDur * 1.75 + tol)) return true;
  var ov = Math.min(ie, endSec) - Math.max(is, startSec);
  if (ov <= 0) return false;
  if (ov >= clipDur * 0.6 && clipDur <= (winDur * 1.75 + tol)) return true;
  return false;
}
function mazRemoveClipItem(item) {
  if (!item) return false;
  var ok = false;
  try {
    if (typeof item.remove === "function") {
      try { item.remove(false, false); ok = true; } catch (r1) {
        try { item.remove(0, 0); ok = true; } catch (r2) {
          try { item.remove(); ok = true; } catch (r3) { ok = false; }
        }
      }
    }
  } catch (e) { ok = false; }
  return ok;
}
/** Enumerate QE track items; do not trust stale numItems after mass razor. */
function mazForEachQeTrackItem(qeSeq, kind, trackIndex, fn) {
  var track = mazQe(qeSeq, kind, trackIndex);
  if (!track || typeof fn !== "function") return 0;
  var n = 0, ii, item, seen = 0, miss = 0, hardCap;
  try { n = Number(track.numItems) || 0; } catch (e0) { n = 0; }
  // After 100s of razors numItems can lag; keep scanning a bit past it.
  hardCap = n + 64;
  if (hardCap < 64) hardCap = 64;
  if (hardCap > 20000) hardCap = 20000;
  for (ii = 0; ii < hardCap; ii++) {
    item = null;
    try { item = track.getItemAt(ii); } catch (e1) { item = null; }
    if (!item) {
      miss++;
      if (ii >= n && miss >= 3) break;
      continue;
    }
    miss = 0;
    seen++;
    try { fn(item, ii, track); } catch (e2) {}
  }
  return seen;
}
function mazForEachDomTrackClip(seq, kind, trackIndex, fn) {
  var tr = null, n = 0, ci, clip;
  if (!seq || typeof fn !== "function") return 0;
  try { tr = kind === "video" ? seq.videoTracks[trackIndex] : seq.audioTracks[trackIndex]; } catch (e0) { tr = null; }
  if (!tr || !tr.clips) return 0;
  try { n = Number(tr.clips.numItems) || 0; } catch (e1) { return 0; }
  for (ci = 0; ci < n; ci++) {
    try {
      clip = tr.clips[ci];
      if (!clip) continue;
      fn(clip, ci, tr);
    } catch (e2) {}
  }
  return n;
}
function mazFindQeClips(qeSeq, startSec, endSec, audioIdx, videoIdx, fps) {
  var found = [], tol = mazLiftTol(fps);
  function scan(kind, indices) {
    var i, ti;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      mazForEachQeTrackItem(qeSeq, kind, ti, function (item) {
        if (!mazIsClipType(item)) return;
        var is = mazSec(item.start, NaN), ie = mazSec(item.end, NaN);
        if (isNaN(is) || isNaN(ie)) return;
        if (mazClipInLiftWindow(is, ie, startSec, endSec, tol)) {
          found.push({ item: item, start: is, end: ie, trackIndex: ti, kind: kind, source: "qe" });
        }
      });
    }
  }
  scan("audio", audioIdx); scan("video", videoIdx); return found;
}
/** Standard-DOM fallback — more reliable start/end seconds than QETime on some builds. */
function mazFindDomClips(seq, startSec, endSec, audioIdx, videoIdx, fps) {
  var found = [], tol = mazLiftTol(fps);
  function scan(kind, indices) {
    var i, ti;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      mazForEachDomTrackClip(seq, kind, ti, function (clip) {
        var is = mazSec(clip.start, NaN), ie = mazSec(clip.end, NaN);
        if (isNaN(is) || isNaN(ie)) return;
        if (mazClipInLiftWindow(is, ie, startSec, endSec, tol)) {
          found.push({ item: clip, start: is, end: ie, trackIndex: ti, kind: kind, source: "dom" });
        }
      });
    }
  }
  scan("audio", audioIdx); scan("video", videoIdx); return found;
}
function mazClipKey(kind, trackIndex, start, end) {
  return String(kind) + ":" + String(trackIndex) + ":" + Number(start).toFixed(4) + ":" + Number(end).toFixed(4);
}
/**
 * Build a sorted-by-start clip index for group tracks.
 * Always merges QE + DOM (never skip DOM when QE has a few stale unsplit clips).
 */
function mazBuildLiftClipIndex(qeSeq, audioIdx, videoIdx, seq) {
  var index = { audio: {}, video: {}, clipCount: 0, qeCount: 0, domCount: 0, seen: {} };
  function ensureList(kind, ti) {
    if (!index[kind][ti]) index[kind][ti] = [];
    return index[kind][ti];
  }
  function pushClip(kind, ti, item, is, ie, source) {
    var key, list;
    if (isNaN(is) || isNaN(ie) || !(ie > is)) return;
    key = mazClipKey(kind, ti, is, ie);
    if (index.seen[key]) return;
    index.seen[key] = true;
    list = ensureList(kind, ti);
    list.push({ item: item, start: is, end: ie, trackIndex: ti, kind: kind, alive: true, source: source });
    index.clipCount++;
    if (source === "qe") index.qeCount++;
    else index.domCount++;
  }
  function buildQe(kind, indices) {
    var i, ti;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      mazForEachQeTrackItem(qeSeq, kind, ti, function (item) {
        if (!mazIsClipType(item)) return;
        pushClip(kind, ti, item, mazSec(item.start, NaN), mazSec(item.end, NaN), "qe");
      });
    }
  }
  function buildDom(kind, indices) {
    var i, ti;
    if (!seq) return;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      mazForEachDomTrackClip(seq, kind, ti, function (clip) {
        pushClip(kind, ti, clip, mazSec(clip.start, NaN), mazSec(clip.end, NaN), "dom");
      });
    }
  }
  buildQe("audio", audioIdx);
  buildQe("video", videoIdx);
  buildDom("audio", audioIdx);
  buildDom("video", videoIdx);
  function sortKind(kind, indices) {
    var i, ti, list;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      list = index[kind][ti];
      if (list) list.sort(function (a, b) { return a.start - b.start; });
    }
  }
  sortKind("audio", audioIdx);
  sortKind("video", videoIdx);
  return index;
}
function mazFindClipsInIndex(index, startSec, endSec, audioIdx, videoIdx, fps) {
  var found = [], tol = mazLiftTol(fps), hi = endSec + tol;
  function scan(kind, indices) {
    var i, ii, ti, list, ent;
    for (i = 0; i < (indices || []).length; i++) {
      ti = Number(indices[i]); if (isNaN(ti)) continue;
      list = index && index[kind] ? index[kind][ti] : null;
      if (!list) continue;
      for (ii = 0; ii < list.length; ii++) {
        ent = list[ii];
        if (!ent || !ent.alive) continue;
        if (ent.start > hi) break;
        if (mazClipInLiftWindow(ent.start, ent.end, startSec, endSec, tol)) found.push(ent);
      }
    }
  }
  scan("audio", audioIdx);
  scan("video", videoIdx);
  return found;
}
function mazLiftWindowFromIndex(index, startSec, endSec, audioIdx, videoIdx, fps) {
  if (endSec <= startSec) return 0;
  var clips = mazFindClipsInIndex(index, startSec, endSec, audioIdx, videoIdx, fps), removed = 0, i;
  clips.sort(function (a, b) { return (b.end !== a.end) ? (b.end - a.end) : (b.start - a.start); });
  for (i = 0; i < clips.length; i++) {
    try {
      if (mazRemoveClipItem(clips[i].item)) {
        clips[i].alive = false;
        removed++;
      }
    } catch (e) {}
  }
  return removed;
}
/**
 * Ensure razor splits exist at section edges, then lift only contained silence pieces.
 * Used when the post-Stage-4 index under-reports clips (e.g. idx=2 after 568 razors).
 */
function mazEnsureRazorAndLift(qeSeq, seq, startSec, endSec, audioIdx, videoIdx, fps) {
  if (endSec <= startSec) return 0;
  function razorEdge(sec) {
    try { mazRazorTracks(qeSeq, sec, fps, audioIdx, videoIdx); } catch (rz0) {}
    // Sequence-level razor as backup when per-track razor reports OK but pieces don't appear.
    try {
      if (qeSeq && typeof qeSeq.razor === "function") {
        var snapped = mazSnapSecToFrame(sec, fps);
        var ticks = String(Math.round(Number(snapped) * MAZ_TICKS));
        var tc = mazTc(snapped, fps);
        try { qeSeq.razor(ticks); } catch (e0) {}
        try { qeSeq.razor(tc); } catch (e1) {}
      }
    } catch (e2) {}
  }
  razorEdge(startSec);
  razorEdge(endSec);
  return mazLiftWindow(qeSeq, startSec, endSec, audioIdx, videoIdx, fps, seq);
}
function mazLiftWindow(qeSeq, startSec, endSec, audioIdx, videoIdx, fps, seq) {
  if (endSec <= startSec) return 0;
  function passQe() {
    var clips = mazFindQeClips(qeSeq, startSec, endSec, audioIdx, videoIdx, fps), removed = 0, i;
    clips.sort(function (a, b) { return (b.end !== a.end) ? (b.end - a.end) : (b.start - a.start); });
    for (i = 0; i < clips.length; i++) {
      if (mazRemoveClipItem(clips[i].item)) removed++;
    }
    return removed;
  }
  function passDom() {
    if (!seq) return 0;
    var clips = mazFindDomClips(seq, startSec, endSec, audioIdx, videoIdx, fps), removed = 0, i;
    clips.sort(function (a, b) { return (b.end !== a.end) ? (b.end - a.end) : (b.start - a.start); });
    for (i = 0; i < clips.length; i++) {
      if (mazRemoveClipItem(clips[i].item)) removed++;
    }
    return removed;
  }
  var n = passQe();
  if (n > 0) return n;
  n = passDom();
  if (n > 0) return n;
  n = passQe();
  return n;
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
function ping() { try { var name = null; try { if (app && app.project && app.project.activeSequence) name = String(app.project.activeSequence.name || ""); } catch (e) {} return mazJson(true, "host ready", { hasApp: typeof app !== "undefined" && !!app, hasProject: !!(app && app.project), activeSequence: name }); } catch (e) { return mazJson(false, "ping failed"); } }
function getSequenceInfo() {
  try {
    if (!app || !app.project) return mazJson(false, "No Premiere project open.");
    var seq = app.project.activeSequence; if (!seq) return mazJson(false, "No active sequence.");
    var qeSeq = null;
    try { qeSeq = mazEnableQE(); } catch (qeErr) { qeSeq = null; }
    var videoTracks = [], audioTracks = [], audioClips = [], videoClips = [], characterGroups = [];
    var ti, ci, tr, clip, vCount = mazNumTracks(seq, "video"), aCount = mazNumTracks(seq, "audio");
    for (ti = 0; ti < vCount; ti++) {
      try {
        tr = seq.videoTracks[ti];
        var vDom = mazDom(seq, "video", ti), vQe = mazQe(qeSeq, "video", ti);
        var vSync = mazReadSyncExplicit(vQe, vDom);
        videoTracks.push({
          index: ti,
          name: (tr && tr.name) ? String(tr.name) : ("V" + (ti + 1)),
          clipCount: tr && tr.clips ? tr.clips.numItems : 0,
          isMuted: false,
          isLocked: mazReadLocked(vDom),
          isTargeted: mazReadTargeted(vDom),
          syncLock: vSync === null ? true : !!vSync
        });
        if (!tr || !tr.clips) continue;
        for (ci = 0; ci < tr.clips.numItems; ci++) {
          clip = tr.clips[ci]; if (!clip) continue;
          var vLinked = mazFindLinked(seq, clip);
          videoClips.push({
            trackKind: "video",
            trackIndex: ti,
            trackName: "V" + (ti + 1),
            clipIndex: ci,
            name: clip.name ? String(clip.name) : "",
            mediaPath: mazPath(clip),
            nodeId: mazTrackItemNodeId(clip) || mazProjectItemNodeId(clip),
            projectItemNodeId: mazProjectItemNodeId(clip),
            startSeconds: mazSec(clip.start, 0),
            endSeconds: mazSec(clip.end, 0),
            startTicks: mazTicksOf(clip.start),
            endTicks: mazTicksOf(clip.end),
            inPointSeconds: mazSec(clip.inPoint, 0),
            outPointSeconds: mazSec(clip.outPoint, 0),
            linkedVideoTracks: vLinked.video.slice(0),
            linkedAudioTracks: vLinked.audio.slice(0),
            linkMethod: vLinked.method || "none"
          });
        }
      } catch (e) {
        videoTracks.push({ index: ti, name: "V" + (ti + 1), clipCount: 0, isMuted: false, isLocked: false, isTargeted: false, syncLock: true });
      }
    }
    for (ti = 0; ti < aCount; ti++) {
      try {
        tr = seq.audioTracks[ti];
        var aDom = mazDom(seq, "audio", ti), aQe = mazQe(qeSeq, "audio", ti);
        var aSync = mazReadSyncExplicit(aQe, aDom);
        audioTracks.push({
          index: ti,
          name: (tr && tr.name) ? String(tr.name) : ("A" + (ti + 1)),
          clipCount: tr && tr.clips ? tr.clips.numItems : 0,
          isMuted: mazReadMuted(aDom),
          isLocked: mazReadLocked(aDom),
          isTargeted: mazReadTargeted(aDom),
          syncLock: aSync === null ? true : !!aSync
        });
        if (!tr || !tr.clips) continue;
        for (ci = 0; ci < tr.clips.numItems; ci++) {
          clip = tr.clips[ci]; if (!clip) continue;
          var linked = mazFindLinked(seq, clip);
          var aSeen = {}, vSeen = {}, gi;
          for (gi = 0; gi < linked.audio.length; gi++) aSeen[linked.audio[gi]] = true;
          for (gi = 0; gi < linked.video.length; gi++) vSeen[linked.video[gi]] = true;
          aSeen[ti] = true;
          if (mazKeys(vSeen).length === 0) {
            var mediaV = mazFindTracksByExactMediaBounds(seq, clip, "video", null);
            for (gi = 0; gi < mediaV.length; gi++) vSeen[mediaV[gi]] = true;
          }
          var mediaA = mazFindTracksByExactMediaBounds(seq, clip, "audio", ti);
          for (gi = 0; gi < mediaA.length; gi++) aSeen[mediaA[gi]] = true;
          var probedStream = -1;
          try { probedStream = mazProbeClipAudioStreamIndex(clip); } catch (probeErr) { probedStream = -1; }
          audioClips.push({
            trackKind: "audio",
            trackIndex: ti,
            trackName: "A" + (ti + 1),
            clipIndex: ci,
            name: clip.name ? String(clip.name) : "",
            mediaPath: mazPath(clip),
            nodeId: mazTrackItemNodeId(clip) || mazProjectItemNodeId(clip),
            projectItemNodeId: mazProjectItemNodeId(clip),
            startSeconds: mazSec(clip.start, 0),
            endSeconds: mazSec(clip.end, 0),
            startTicks: mazTicksOf(clip.start),
            endTicks: mazTicksOf(clip.end),
            inPointSeconds: mazSec(clip.inPoint, 0),
            outPointSeconds: mazSec(clip.outPoint, 0),
            linkedVideoTracks: mazKeys(vSeen),
            linkedAudioTracks: mazKeys(aSeen),
            linkMethod: linked.method || "none",
            probedStreamIndex: probedStream,
            sourceAudioStreamIndex: probedStream >= 0 ? probedStream : 0
          });
        }
      } catch (e) {
        audioTracks.push({ index: ti, name: "A" + (ti + 1), clipCount: 0, isMuted: false, isLocked: false, isTargeted: false, syncLock: true });
      }
    }
    mazAssignStreams(audioClips);
    for (ti = 0; ti < aCount; ti++) {
      try {
        var grp = mazCharGroup(seq, ti);
        characterGroups.push({
          trackIndex: ti,
          trackName: "A" + (ti + 1),
          audio: grp.audio.slice(0),
          video: grp.video.slice(0),
          method: grp.method || "none"
        });
      } catch (cgErr) {
        characterGroups.push({ trackIndex: ti, trackName: "A" + (ti + 1), audio: [ti], video: [], method: "none" });
      }
    }
    var inSec = 0, outSec = 0;
    try { inSec = mazSec(seq.getInPoint ? seq.getInPoint() : seq.inPoint, 0); outSec = mazSec(seq.getOutPoint ? seq.getOutPoint() : seq.outPoint, 0); } catch (e) {}
    return mazJson(true, "sequence inspected", {
      sequenceName: String(seq.name || ""),
      sequenceID: String(seq.sequenceID || ""),
      fps: mazFps(seq),
      durationSeconds: mazSeqDur(seq),
      inPointSeconds: inSec,
      outPointSeconds: outSec,
      videoTracks: videoTracks,
      audioTracks: audioTracks,
      videoClips: videoClips,
      audioClips: audioClips,
      characterGroups: characterGroups,
      inventoryVersion: 2
    });
  } catch (e) { return mazJson(false, "getSequenceInfo failed: " + String(e)); }
}
/** Snapshot mute/lock/sync for all tracks; mute every audio track except selected. */
function mazPrepareTrackForRender(paramsJson) {
  var snap = null, seq = null, qeSeq = null;
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    seq = app.project.activeSequence;
    var params = {}, selected = -1;
    try {
      if (typeof paramsJson === "number") selected = paramsJson;
      else if (typeof paramsJson === "string" && String(paramsJson).charAt(0) !== "{") selected = Number(paramsJson);
      else {
        params = mazParse(paramsJson);
        selected = Number(params.trackIndex !== undefined ? params.trackIndex : params.selectedTrackIndex);
      }
    } catch (pErr) {
      selected = Number(paramsJson);
    }
    if (isNaN(selected) || selected < 0) return mazJson(false, "selectedTrackIndex required.");
    var aCount = mazNumTracks(seq, "audio");
    if (selected >= aCount) return mazJson(false, "Track A" + (selected + 1) + " out of range.");
    try { qeSeq = mazEnableQE(); } catch (qeErr) { qeSeq = null; }
    snap = { audio: [], video: [], selectedTrackIndex: selected, linkedSelection: mazSnapLinked() };
    var i, dom, qe, syncRead, soloRead;
    for (i = 0; i < aCount; i++) {
      dom = mazDom(seq, "audio", i);
      qe = mazQe(qeSeq, "audio", i);
      syncRead = mazReadSyncExplicit(qe, dom);
      soloRead = mazReadSolo(qe);
      snap.audio.push({
        index: i,
        muted: mazReadMuted(dom),
        locked: mazReadLocked(dom),
        solo: soloRead,
        targeted: mazReadTargeted(dom),
        syncLock: syncRead === null ? true : !!syncRead
      });
    }
    var vCount = mazNumTracks(seq, "video");
    for (i = 0; i < vCount; i++) {
      dom = mazDom(seq, "video", i);
      qe = mazQe(qeSeq, "video", i);
      syncRead = mazReadSyncExplicit(qe, dom);
      soloRead = mazReadSolo(qe);
      snap.video.push({
        index: i,
        muted: mazReadMuted(dom),
        locked: mazReadLocked(dom),
        solo: soloRead,
        targeted: mazReadTargeted(dom),
        syncLock: syncRead === null ? true : !!syncRead
      });
    }
    for (i = 0; i < aCount; i++) {
      dom = mazDom(seq, "audio", i);
      if (i === selected) mazSetMuted(dom, false);
      else mazSetMuted(dom, true);
    }
    mazEmitProgress(20, "Muting tracks...");
    return mazJson(true, "Track isolated for render.", {
      selectedTrackIndex: selected,
      selectedTrackName: "A" + (selected + 1),
      snapshot: snap,
      audioTrackCount: aCount
    });
  } catch (e) {
    try { if (snap) mazRestoreTrackMuteStates(HostJSON.stringify({ snapshot: snap })); } catch (rErr) {}
    return mazJson(false, "mazPrepareTrackForRender failed: " + String(e));
  }
}
function mazFindWavExportPreset() {
  var cands = [
    "C:/Program Files/Adobe/Adobe Premiere Pro 2026/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr",
    "C:/Program Files/Adobe/Adobe Premiere Pro 2025/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr",
    "C:/Program Files/Adobe/Adobe Premiere Pro 2024/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr",
    "C:/Program Files/Adobe/Adobe Premiere Pro 2023/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr",
    "C:/Program Files/Adobe/Adobe Premiere Pro 2022/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr",
    "C:/Program Files/Adobe/Adobe Premiere Pro 2021/MediaIO/systempresets/3F3F3F3F_57415645/Waveform Audio 48kHz 16-bit.epr"
  ];
  var i, f;
  for (i = 0; i < cands.length; i++) {
    try {
      f = new File(cands[i]);
      if (f && f.exists) return String(f.fsName || cands[i]);
    } catch (e) {}
  }
  return "";
}
/** Export active sequence mix (after mute isolation) to WAV via exportAsMediaDirect. */
function mazExportTrackAudioWav(paramsJson) {
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    var seq = app.project.activeSequence;
    var params = mazParse(paramsJson);
    var outPath = params.outputPath ? String(params.outputPath) : (params.path ? String(params.path) : "");
    if (!outPath) return mazJson(false, "outputPath required.");
    var preset = params.presetPath ? String(params.presetPath) : mazFindWavExportPreset();
    if (!preset) return mazJson(false, "Waveform Audio 48kHz 16-bit.epr preset not found.");
    var workAreaType = 0;
    if (params.workAreaType !== undefined && params.workAreaType !== null) {
      workAreaType = Number(params.workAreaType);
      if (isNaN(workAreaType)) workAreaType = 0;
    }
    mazEmitProgress(35, "Rendering audio in Premiere Pro...");
    var ok = false, errMsg = "";
    try {
      if (typeof seq.exportAsMediaDirect !== "function") {
        return mazJson(false, "sequence.exportAsMediaDirect unavailable.");
      }
      ok = !!seq.exportAsMediaDirect(outPath, preset, workAreaType);
    } catch (ex) {
      errMsg = String(ex);
      ok = false;
    }
    var exists = false, size = 0;
    try {
      var f = new File(outPath);
      exists = !!(f && f.exists);
      if (exists && f.length !== undefined) size = Number(f.length) || 0;
    } catch (fe) { exists = false; }
    if (!exists) {
      return mazJson(false, errMsg ? ("Export failed: " + errMsg) : ("Export produced no file at " + outPath), {
        outputPath: outPath, presetPath: preset, workAreaType: workAreaType, ok: false
      });
    }
    mazEmitProgress(50, "Transcoding render to mono...");
    return mazJson(true, "Track audio exported.", {
      outputPath: outPath,
      presetPath: preset,
      workAreaType: workAreaType,
      bytes: size,
      exportOk: ok,
      sequenceName: String(seq.name || ""),
      sequenceID: String(seq.sequenceID || ""),
      durationSeconds: mazSeqDur(seq)
    });
  } catch (e) {
    return mazJson(false, "mazExportTrackAudioWav failed: " + String(e));
  }
}
/**
 * Capture clean pre-analysis timeline state: mute/solo/lock/sync/target,
 * linkedSelection, and per-track clip-link maps. Call BEFORE Validate mute isolation.
 */
function mazCaptureTimelineState() {
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    var seq = app.project.activeSequence;
    var qeSeq = null;
    try { qeSeq = mazEnableQE(); } catch (qeErr) { qeSeq = null; }
    var snapshot = mazSnapHeaders(seq, qeSeq);
    var clipLinkMaps = [], ti, aCount = mazNumTracks(seq, "audio");
    for (ti = 0; ti < aCount; ti++) {
      try {
        var group = mazCharGroup(seq, ti, { firstClipOnly: true });
        var map = mazCaptureClipLinkMap(seq, group.audio, group.video);
        map.seedTrack = ti;
        clipLinkMaps.push(map);
      } catch (mapErr) {}
    }
    return mazJson(true, "Pre-analysis timeline state captured.", {
      snapshot: snapshot,
      clipLinkMaps: clipLinkMaps,
      audioTrackCount: aCount,
      sequenceName: String(seq.name || ""),
      sequenceID: String(seq.sequenceID || "")
    });
  } catch (e) {
    return mazJson(false, "mazCaptureTimelineState failed: " + String(e));
  }
}
/**
 * Restore full timeline state from mazCaptureTimelineState.
 * Intended immediately after Validate/analysis completes — before Stage 4 cut points.
 */
function mazRestoreTimelineState(paramsJson) {
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    var seq = app.project.activeSequence;
    var params = mazParse(paramsJson);
    var snap = params.snapshot || null;
    if (!snap || (!snap.audio && !snap.video)) return mazJson(false, "snapshot required.");
    var qeSeq = null;
    try { qeSeq = mazEnableQE(); } catch (qeErr) { qeSeq = null; }
    var restoreMeta = {
      locks: false, syncLocks: false, mute: false, solo: false,
      linkedSelection: false, relinkedSegments: 0, selectionCleared: false
    };
    mazRestoreHeaders(seq, qeSeq, snap);
    restoreMeta.locks = true;
    restoreMeta.syncLocks = true;
    restoreMeta.mute = true;
    restoreMeta.solo = true;
    if (snap.linkedSelection && snap.linkedSelection.known) restoreMeta.linkedSelection = true;
    // Fast safety clip-link pass only (early-outs when already linked).
    var maps = params.clipLinkMaps || [];
    if (maps && maps.length) {
      try { restoreMeta.relinkedSegments = mazRestoreClipLinks(seq, maps); } catch (rlErr) {
        restoreMeta.relinkedSegments = 0;
      }
    }
    try { mazClearAllClipSelection(seq); restoreMeta.selectionCleared = true; } catch (cErr) {}
    mazEmitProgress(100, "Timeline state restored");
    return mazJson(true, "Full timeline state restored (before cut points).", {
      postRestore: restoreMeta
    });
  } catch (e) {
    return mazJson(false, "mazRestoreTimelineState failed: " + String(e));
  }
}
/** Restore mute/lock/target/sync from mazPrepareTrackForRender snapshot. */
function mazRestoreTrackMuteStates(paramsJson) {
  try {
    if (!app || !app.project || !app.project.activeSequence) return mazJson(false, "No active sequence.");
    var seq = app.project.activeSequence;
    var params = mazParse(paramsJson);
    var snap = params.snapshot || params;
    if (!snap || (!snap.audio && !snap.video)) return mazJson(false, "snapshot required.");
    var qeSeq = null;
    try { qeSeq = mazEnableQE(); } catch (qeErr) { qeSeq = null; }
    var restoredMute = 0, i, e, dom, qe;
    if (snap.audio) {
      for (i = 0; i < snap.audio.length; i++) {
        e = snap.audio[i]; if (!e) continue;
        dom = mazDom(seq, "audio", e.index);
        qe = mazQe(qeSeq, "audio", e.index);
        if (e.muted !== undefined && e.muted !== null) {
          mazSetMuted(dom, !!e.muted);
          restoredMute++;
        }
        if (e.locked !== undefined && e.locked !== null) mazSetLocked(dom, qe, !!e.locked);
        if (e.solo !== undefined && e.solo !== null) mazSetSolo(qe, !!e.solo);
        if (e.targeted !== undefined && e.targeted !== null) mazSetTargeted(dom, !!e.targeted);
        if (e.syncLock !== undefined && e.syncLock !== null) {
          mazSetSync(qe, !!e.syncLock);
          mazSetSyncDom(dom, !!e.syncLock);
        }
      }
    }
    if (snap.video) {
      for (i = 0; i < snap.video.length; i++) {
        e = snap.video[i]; if (!e) continue;
        dom = mazDom(seq, "video", e.index);
        qe = mazQe(qeSeq, "video", e.index);
        if (e.muted !== undefined && e.muted !== null) mazSetMuted(dom, !!e.muted);
        if (e.locked !== undefined && e.locked !== null) mazSetLocked(dom, qe, !!e.locked);
        if (e.solo !== undefined && e.solo !== null) mazSetSolo(qe, !!e.solo);
        if (e.targeted !== undefined && e.targeted !== null) mazSetTargeted(dom, !!e.targeted);
        if (e.syncLock !== undefined && e.syncLock !== null) {
          mazSetSync(qe, !!e.syncLock);
          mazSetSyncDom(dom, !!e.syncLock);
        }
      }
    }
    try {
      if (snap.linkedSelection && snap.linkedSelection.known) mazSetLinkedSel(!!snap.linkedSelection.enabled);
    } catch (lsErr) {}
    mazEmitProgress(55, "Unmuting tracks...");
    return mazJson(true, "Track mute states restored.", { restoredMute: restoredMute });
  } catch (e) {
    return mazJson(false, "mazRestoreTrackMuteStates failed: " + String(e));
  }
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
    return mazJson(true,
      "Revert snapshot created. Working sequence stays \"" + originalName +
      "\"; backup \"" + backupName + "\" stored in " + MAZ_BIN + ".",
      {
      ok: true,
      backupId: backupId,
      originalSequenceId: originalId,
      originalName: originalName,
      workingSequenceName: originalName,
      backupSequenceId: backupId,
      backupNodeId: backupNodeId,
      backupName: backupName,
      backupBin: MAZ_BIN,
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
/**
 * Collect unique ascending cut times (speech/silence boundaries) from ranges.
 * Dedupes within tolSec (default 1 ms) so razor is not applied twice at the same edge.
 */
function mazCollectBoundaryTimes(ranges, tolSec) {
  var raw = [], out = [], i, t;
  if (!tolSec || isNaN(Number(tolSec))) tolSec = 0.001;
  if (!ranges || !ranges.length) return out;
  for (i = 0; i < ranges.length; i++) {
    if (!ranges[i]) continue;
    t = Number(ranges[i].start);
    if (!isNaN(t)) raw.push(t);
    t = Number(ranges[i].end);
    if (!isNaN(t)) raw.push(t);
  }
  raw.sort(function (a, b) { return a - b; });
  for (i = 0; i < raw.length; i++) {
    if (!out.length || Math.abs(raw[i] - out[out.length - 1]) > tolSec) out.push(raw[i]);
  }
  return out;
}
/**
 * Stage 4 — Non-destructive razor-only pass.
 * Razors at every silence/speech boundary across mazCharGroup audio+video.
 * Does NOT call mazLiftWindow / delete. Snapshot backup is created by the client
 * via createRevertSnapshot() immediately before this call.
 */
function runAutoRazor(paramsJson) {
  var snap = null, seq = null, qeSeq = null;
  var outOk = false, outMsg = "", outData = null;
  var restoreMeta = { locks: false, syncLocks: false, mute: false, solo: false, linkedSelection: false, relinkedSegments: 0 };
  var linkMaps = [];
  var deferClipRelink = false;
  var anyPreserve = false;
  try {
    if (!app || !app.project || !app.project.activeSequence) {
      return mazJson(false, "No active sequence.");
    }
    seq = app.project.activeSequence;
    var params = mazParse(paramsJson), perTrack = params.perTrackRanges || {}, enabled = params.enabledTracks || [];
    var frozenGroups = params.frozenGroups || params.characterGroupsByTrack || null;
    // Legacy flag: ignored for full post-section loops (safety pass is always cheap now).
    // Kept so older clients still parse; Stage 4 always does a fast safety relink.
    deferClipRelink = !!params.deferClipRelink;
    var minSilenceSec = Number(params.minSilenceSec); if (isNaN(minSilenceSec)) minSilenceSec = 0.35;
    var marginRes4 = mazResolveCutMargins(params);
    var marginBeforeSec = marginRes4.marginBeforeSec;
    var marginAfterSec = marginRes4.marginAfterSec;
    var rangesFromValidate = marginRes4.rangesFromValidate;
    var et = [], ei;
    for (ei = 0; ei < enabled.length; ei++) {
      var en = Number(enabled[ei]);
      if (!isNaN(en) && en >= 0) et.push(en);
    }
    enabled = et;
    qeSeq = mazEnableQE();
    snap = mazSnapHeaders(seq, qeSeq);
    mazSetLinkedSel(false);
    var fps = mazFps(seq), seqDur = mazSeqDur(seq);
    var frameDur = (fps > 0) ? (1 / fps) : 0.04;
    var keys = mazResolveCutTrackKeys(perTrack, enabled), summaries = [], errors = [], tk, bi;
    var frozenOut = {};
    var totalBoundaries = 0, cutIndex = 0, lastEmitCut = -999;
    var prepared = [];
    var preparedRangeCount = 0;
    var samplePrepared = "";
    var sampleDiag4 = "";
    for (tk = 0; tk < keys.length; tk++) {
      var preIdx = keys[tk];
      var preRaw = perTrack[String(preIdx)] || [];
      var preWork = mazPrepareRanges(preRaw, marginBeforeSec, marginAfterSec, seqDur, minSilenceSec, fps);
      // mazPrepareRanges returns descending; rebuild ascending for boundary collect
      preWork.sort(function (a, b) { return a.start - b.start; });
      var bounds = mazCollectBoundaryTimes(preWork, 0.001);
      totalBoundaries += bounds.length;
      preparedRangeCount += preWork.length;
      if (!samplePrepared && preWork.length) {
        samplePrepared = "[" + Number(preWork[0].start).toFixed(3) + "," + Number(preWork[0].end).toFixed(3) + "]";
        if (preWork.length > 1) {
          samplePrepared += ",[" + Number(preWork[1].start).toFixed(3) + "," + Number(preWork[1].end).toFixed(3) + "]";
        }
        if (preRaw.length) {
          var raw0 = preRaw[0], baked0 = preWork[0];
          var keepBsec = Number(raw0.end) - Number(baked0.end);
          var keepAsec = Number(baked0.start) - Number(raw0.start);
          sampleDiag4 = "raw[" + Number(raw0.start).toFixed(4) + "," + Number(raw0.end).toFixed(4) +
            "]→cut[" + Number(baked0.start).toFixed(4) + "," + Number(baked0.end).toFixed(4) +
            "] keepBefore=" + keepBsec.toFixed(4) + "s(" + (frameDur > 0 ? (keepBsec / frameDur).toFixed(2) : "?") +
            "fr) keepAfter=" + keepAsec.toFixed(4) + "s(" + (frameDur > 0 ? (keepAsec / frameDur).toFixed(2) : "?") +
            "fr) fps=" + Number(fps).toFixed(3) + " mode=" + marginRes4.mode;
        }
      }
      prepared.push({ trackIdx: preIdx, work: preWork, boundaries: bounds });
    }
    var marginInfo4 = {
      rangesFromValidate: rangesFromValidate,
      requestedBeforeSec: marginRes4.requestedBeforeSec,
      requestedAfterSec: marginRes4.requestedAfterSec,
      liveBeforeSec: marginRes4.liveBeforeSec,
      liveAfterSec: marginRes4.liveAfterSec,
      effectiveBeforeSec: marginBeforeSec,
      effectiveAfterSec: marginAfterSec,
      marginMode: marginRes4.mode,
      minSilenceSec: minSilenceSec,
      preparedRangeCount: preparedRangeCount,
      samplePrepared: samplePrepared || "(none)",
      sampleDiag: sampleDiag4 || "(none)",
      fps: fps,
      frameDurSec: frameDur
    };
    if (totalBoundaries < 1) totalBoundaries = 1;
    // ── Phase A: resolve groups + capture link maps (NO razor yet) ──
    var razorJobs = [];
    anyPreserve = false;
    for (tk = 0; tk < prepared.length; tk++) {
      var trackIdx = prepared[tk].trackIdx, trackName = "A" + (trackIdx + 1);
      var work = prepared[tk].work;
      var boundaries = prepared[tk].boundaries;
      var group = mazPickCharGroup(seq, trackIdx, enabled, frozenGroups);
      frozenOut[String(trackIdx)] = { audio: group.audio.slice(0), video: group.video.slice(0), method: group.method || "none" };
      var linkMap = mazCaptureClipLinkMap(seq, group.audio, group.video);
      var preserveLinks = mazShouldPreserveLinks(linkMap, group);
      if (preserveLinks) { linkMap.wasLinked = true; anyPreserve = true; }
      linkMaps.push(linkMap);
      var groupName = trackName;
      try {
        var atr = seq.audioTracks[trackIdx];
        if (atr && atr.name) groupName = String(atr.name);
      } catch (gn) {}
      var summary = {
        trackName: trackName,
        trackIndex: trackIdx,
        trackLabel: trackName,
        isolatedVideoTracks: group.video.slice(0),
        isolatedAudioTracks: group.audio.slice(0),
        rangesProcessed: work.length,
        boundariesTotal: boundaries.length,
        razorsApplied: 0,
        clipsLifted: 0,
        regionsCut: 0,
        regionsTotal: work.length,
        isolatedGroup: { audio: group.audio, video: group.video },
        linkMethod: group.method || "none",
        wasLinked: !!linkMap.wasLinked,
        prelinked: 0,
        safetyRelinked: 0,
        linkEntryCount: linkMap.entryCount || 0,
        linkedLabels: [],
        cutMode: "razorOnly",
        errors: []
      };
      var li, labels = [];
      for (li = 0; li < group.video.length; li++) labels.push("V" + (group.video[li] + 1));
      for (li = 0; li < group.audio.length; li++) labels.push("A" + (group.audio[li] + 1));
      summary.linkedLabels = labels;
      razorJobs.push({
        trackIdx: trackIdx,
        trackName: trackName,
        groupName: groupName,
        group: group,
        linkMap: linkMap,
        preserveLinks: preserveLinks,
        boundaries: boundaries,
        summary: summary
      });
      summaries.push(summary);
    }
    // ── Phase B: link ONLY groups that still have unlinked pairs (no one-by-one when already linked) ──
    mazEmitProgress(10, "Linking clips before razor...");
    for (tk = 0; tk < razorJobs.length; tk++) {
      var job = razorJobs[tk];
      if (!job.preserveLinks) continue;
      try {
        // Captured real A/V links before razor → already linked; skip selection thrash.
        if (job.linkMap && job.linkMap.wasLinked && job.linkMap.entryCount > 0) {
          job.summary.prelinked = 0;
          job.linkMap.skippedPrelinkAlreadyLinked = true;
          job.linkMap.skipSafetyRelink = true;
          continue;
        }
        mazIsolate(seq, qeSeq, job.group.audio, job.group.video);
        job.summary.prelinked = mazEnsureGroupPrelinked(seq, job.linkMap, job.group);
        // After batch prelink, linkedSelection will keep razor children linked.
        if (job.linkMap) job.linkMap.skipSafetyRelink = true;
      } catch (preErr) {
        job.summary.errors.push("prelink: " + String(preErr));
        errors.push({ trackIndex: job.trackIdx, trackName: job.trackName, error: "prelink: " + String(preErr) });
      }
    }
    if (anyPreserve) {
      try { mazSetLinkedSel(true); } catch (lsOnAll) {}
    }
    // ── Phase C: razor only (clips already linked; linkedSelection ON for wasLinked groups) ──
    mazEmitProgress(15, "Setting up cut points...");
    for (tk = 0; tk < razorJobs.length; tk++) {
      job = razorJobs[tk];
      try {
        mazIsolate(seq, qeSeq, job.group.audio, job.group.video);
        if (job.preserveLinks) {
          try { mazSetLinkedSel(true); } catch (lsOn) {}
          if (job.linkMap) {
            job.linkMap.linkedSelectionDuringRazor = true;
            job.linkMap.skipSafetyRelink = true;
          }
        }
        for (bi = 0; bi < job.boundaries.length; bi++) {
          cutIndex++;
          if (cutIndex === 1 || cutIndex === totalBoundaries || (cutIndex - lastEmitCut) >= 25) {
            lastEmitCut = cutIndex;
            var pctCut = 15 + Math.floor((cutIndex / totalBoundaries) * 75);
            if (pctCut > 90) pctCut = 90;
            mazEmitProgress(pctCut, "Setting up cut points " + job.groupName + " (" + cutIndex + "/" + totalBoundaries + ")...");
          }
          try {
            var rz = mazRazorTracks(qeSeq, job.boundaries[bi], fps, job.group.audio, job.group.video);
            job.summary.razorsApplied += (rz.razored || 0);
          } catch (boundErr) {
            var em = String(boundErr);
            job.summary.errors.push(em);
            errors.push({
              trackIndex: job.trackIdx,
              trackName: job.trackName,
              time: job.boundaries[bi],
              error: em
            });
          }
        }
      } catch (trackErr) {
        job.summary.error = String(trackErr);
        job.summary.errors.push(String(trackErr));
        errors.push({ trackIndex: job.trackIdx, trackName: job.trackName, error: String(trackErr) });
      }
    }
    try { mazSetLinkedSel(false); } catch (lsOffAll) {}
    // No mid-loop / post-razor one-by-one relink when wasLinked + linkedSelection.
    // Finally restores mute/solo/lock only; safetyRelinked stays 0 for those groups.
    var totalRazors = 0, boundCount = 0;
    for (tk = 0; tk < summaries.length; tk++) {
      totalRazors += (summaries[tk].razorsApplied || 0);
      boundCount += (summaries[tk].boundariesTotal || 0);
    }
    outOk = totalRazors > 0;
    if (!keys.length) {
      outOk = false;
      outMsg = "No tracks to razor.";
    } else if (totalRazors > 0) {
      outMsg = "Razor-only complete. Applied " + totalRazors + " razor(s) across " + summaries.length + " track group(s).";
    } else {
      outMsg = boundCount ? "No razors applied (QE razor failed)." : "No cut boundaries to razor.";
      outOk = false;
    }
    outData = {
      cutMode: "razorOnly",
      razorsApplied: totalRazors,
      boundariesTotal: boundCount,
      deletedCount: 0,
      deletedSeconds: 0,
      clipsLifted: 0,
      rangesFromValidate: rangesFromValidate,
      marginInfo: marginInfo4,
      trackSummaries: summaries,
      frozenGroups: frozenOut,
      clipLinkMaps: linkMaps,
      errors: errors,
      fps: fps,
      seqDur: seqDur
    };
  } catch (e) {
    outOk = false;
    outMsg = "runAutoRazor failed: " + String(e);
    outData = { cutMode: "razorOnly", errors: [{ error: String(e) }], clipLinkMaps: linkMaps };
  } finally {
    try { mazEmitProgress(95, "Restoring timeline state..."); } catch (pe1) {}
    // wasLinked + linkedSelection during razor → skip per-segment safety relink
    // so safetyRelinked stays 0 (no speech/partner one-by-one selection).
    // Maps without skipSafetyRelink still get a fast batch pass if needed.
    try {
      var skipStage4Safety = !!anyPreserve;
      mazPostEditRestoreState(seq, qeSeq, snap, linkMaps, restoreMeta, skipStage4Safety);
      restoreMeta.prelinkMode = true;
      restoreMeta.linkedSelectionPreserved = skipStage4Safety;
    } catch (restoreErr) {}
    try {
      if (!outData) outData = { cutMode: "razorOnly" };
      if (!outData.clipLinkMaps) outData.clipLinkMaps = linkMaps;
      // Mirror per-summary safety count (0 when skipped).
      var s4i;
      for (s4i = 0; s4i < (outData.trackSummaries || []).length; s4i++) {
        if (outData.trackSummaries[s4i]) {
          outData.trackSummaries[s4i].safetyRelinked = restoreMeta.relinkedSegments || 0;
        }
      }
      outData.postCutRestore = restoreMeta;
      outData.postCutRestoreMessage =
        "Post-razor state restored: locks/mute/solo/targets/sync/linkedSelection=" +
        (restoreMeta.locks ? "restored" : "skipped") +
        ", safetyRelinked=" + (restoreMeta.relinkedSegments || 0) +
        (restoreMeta.safetyRelinkSkipped ? " (skipped: linkedSelection)" : "");
      if (outMsg) outMsg = outMsg + " " + outData.postCutRestoreMessage;
    } catch (metaErr) {}
    try {
      if (outOk) mazEmitProgress(100, "Cut points set (razor only)");
    } catch (pe2) {}
  }
  return mazJson(outOk, outMsg, outData);
}
/**
 * True when section midpoint falls inside a silence interval (±tolSec).
 * Used to classify Section[0] as silence vs speech.
 */
function mazSectionIsSilence(secStart, secEnd, silences, tolSec) {
  var tol = (tolSec === undefined || tolSec === null || isNaN(Number(tolSec))) ? 0.02 : Number(tolSec);
  var mid = (Number(secStart) + Number(secEnd)) * 0.5, i, s, e;
  if (isNaN(mid)) return false;
  if (!silences || !silences.length) return false;
  for (i = 0; i < silences.length; i++) {
    if (!silences[i]) continue;
    s = Number(silences[i].start);
    e = Number(silences[i].end);
    if (isNaN(s) || isNaN(e)) continue;
    if (mid >= (s - tol) && mid <= (e + tol)) return true;
    // overlap fallback
    if (e > (secStart - tol) && s < (secEnd + tol) && (Math.min(e, secEnd) - Math.max(s, secStart)) > tol) {
      return true;
    }
  }
  return false;
}
/**
 * Partition [0, seqDur] at silence/speech boundaries and assign alternating
 * Delete/Keep from first-section classification (silence→Delete first, speech→Keep first).
 */
function mazBuildAlternatingSectionPlan(silenceRanges, seqDur, tolSec) {
  var tol = (tolSec === undefined || tolSec === null || isNaN(Number(tolSec))) ? 0.02 : Number(tolSec);
  var bounds = mazCollectBoundaryTimes(silenceRanges, 0.001);
  var points = [], i, t, sections = [], firstKind = "speech";
  var dur = Number(seqDur);
  if (isNaN(dur) || dur < 0) dur = 0;
  points.push(0);
  for (i = 0; i < bounds.length; i++) {
    t = Number(bounds[i]);
    if (isNaN(t)) continue;
    if (t <= tol) continue;
    if (dur > 0 && t >= (dur - tol)) continue;
    if (!points.length || Math.abs(t - points[points.length - 1]) > 0.001) points.push(t);
  }
  if (dur > 0) {
    if (Math.abs(points[points.length - 1] - dur) > 0.001) points.push(dur);
    else points[points.length - 1] = dur;
  }
  if (points.length < 2) {
    sections.push({
      index: 0,
      start: 0,
      end: dur > 0 ? dur : 0,
      kind: mazSectionIsSilence(0, dur > 0 ? dur : 0.001, silenceRanges, tol) ? "silence" : "speech",
      action: "Keep"
    });
    firstKind = sections[0].kind;
    if (firstKind === "silence") sections[0].action = "Delete";
    return { firstKind: firstKind, sections: sections, boundaryCount: bounds.length };
  }
  for (i = 0; i < points.length - 1; i++) {
    var a = points[i], b = points[i + 1];
    if (!(b > a)) continue;
    var kind = mazSectionIsSilence(a, b, silenceRanges, tol) ? "silence" : "speech";
    sections.push({ index: sections.length, start: a, end: b, kind: kind, action: "Keep" });
  }
  if (!sections.length) {
    return { firstKind: "speech", sections: [], boundaryCount: bounds.length };
  }
  firstKind = sections[0].kind;
  for (i = 0; i < sections.length; i++) {
    if (firstKind === "silence") {
      sections[i].action = (i % 2 === 0) ? "Delete" : "Keep";
    } else {
      sections[i].action = (i % 2 === 0) ? "Keep" : "Delete";
    }
  }
  return { firstKind: firstKind, sections: sections, boundaryCount: bounds.length };
}
/**
 * Stage 5 — Alternating Delete/Keep from first-section classifier.
 * Deletes only sections marked Delete via mazLiftWindow (reverse chronological).
 * Expects Stage 4 razors already applied. Does not create backups (Stage 3 client).
 */
function executeAlternatingSectionPlan(paramsJson) {
  var snap = null, seq = null, qeSeq = null;
  var outOk = false, outMsg = "", outData = null;
  var restoreMeta = { locks: false, syncLocks: false, mute: false, solo: false, linkedSelection: false, relinkedSegments: 0 };
  var linkMaps = [];
  try {
    if (!app || !app.project || !app.project.activeSequence) {
      return mazJson(false, "No active sequence.");
    }
    seq = app.project.activeSequence;
    var params = mazParse(paramsJson), perTrack = params.perTrackRanges || {}, enabled = params.enabledTracks || [];
    var frozenGroups = params.frozenGroups || params.characterGroupsByTrack || null;
    // Prefer Stage-4 pre-razor link maps (links are already broken after razor).
    if (params.clipLinkMaps && params.clipLinkMaps.length) {
      linkMaps = params.clipLinkMaps;
    }
    var minSilenceSec = Number(params.minSilenceSec); if (isNaN(minSilenceSec)) minSilenceSec = 0.35;
    var minDeleteSec = Number(params.minDeleteSec);
    if (isNaN(minDeleteSec) || minDeleteSec < 0) minDeleteSec = 0.02;
    var marginRes5 = mazResolveCutMargins(params);
    var marginBeforeSec = marginRes5.marginBeforeSec;
    var marginAfterSec = marginRes5.marginAfterSec;
    var rangesFromValidate = marginRes5.rangesFromValidate;
    var et = [], ei;
    for (ei = 0; ei < enabled.length; ei++) {
      var en = Number(enabled[ei]);
      if (!isNaN(en) && en >= 0) et.push(en);
    }
    enabled = et;
    qeSeq = mazEnableQE();
    snap = mazSnapHeaders(seq, qeSeq);
    mazSetLinkedSel(false);
    var fps = mazFps(seq), seqDur = mazSeqDur(seq);
    var frameDur5 = (fps > 0) ? (1 / fps) : 0.04;
    var keys = mazResolveCutTrackKeys(perTrack, enabled), summaries = [], errors = [], tk, si;
    var deletedCount = 0, deletedSeconds = 0, totalDeletes = 0, delIndex = 0, lastEmit = -999;
    var prepared = [];
    var preparedRangeCount5 = 0;
    var samplePrepared5 = "";
    var sampleDiag5 = "";
    for (tk = 0; tk < keys.length; tk++) {
      var preIdx = keys[tk];
      var preRaw = perTrack[String(preIdx)] || [];
      var preWork = mazPrepareRanges(preRaw, marginBeforeSec, marginAfterSec, seqDur, minSilenceSec, fps);
      preWork.sort(function (a, b) { return a.start - b.start; });
      preparedRangeCount5 += preWork.length;
      if (!samplePrepared5 && preWork.length) {
        samplePrepared5 = "[" + Number(preWork[0].start).toFixed(3) + "," + Number(preWork[0].end).toFixed(3) + "]";
        if (preWork.length > 1) {
          samplePrepared5 += ",[" + Number(preWork[1].start).toFixed(3) + "," + Number(preWork[1].end).toFixed(3) + "]";
        }
        if (preRaw.length) {
          var raw5 = preRaw[0], baked5 = preWork[0];
          var keepB5 = Number(raw5.end) - Number(baked5.end);
          var keepA5 = Number(baked5.start) - Number(raw5.start);
          sampleDiag5 = "raw[" + Number(raw5.start).toFixed(4) + "," + Number(raw5.end).toFixed(4) +
            "]→cut[" + Number(baked5.start).toFixed(4) + "," + Number(baked5.end).toFixed(4) +
            "] keepBefore=" + keepB5.toFixed(4) + "s(" + (frameDur5 > 0 ? (keepB5 / frameDur5).toFixed(2) : "?") +
            "fr) keepAfter=" + keepA5.toFixed(4) + "s(" + (frameDur5 > 0 ? (keepA5 / frameDur5).toFixed(2) : "?") +
            "fr) fps=" + Number(fps).toFixed(3) + " mode=" + marginRes5.mode;
        }
      }
      var plan = mazBuildAlternatingSectionPlan(preWork, seqDur, 0.02);
      var deleteList = [], di;
      for (di = 0; di < plan.sections.length; di++) {
        if (plan.sections[di].action === "Delete") {
          if ((plan.sections[di].end - plan.sections[di].start) >= minDeleteSec) {
            deleteList.push(plan.sections[di]);
          }
        }
      }
      // Reverse chronological so earlier indices stay stable during lift
      deleteList.sort(function (a, b) { return b.start - a.start; });
      totalDeletes += deleteList.length;
      prepared.push({
        trackIdx: preIdx,
        work: preWork,
        plan: plan,
        deleteList: deleteList
      });
    }
    var marginInfo5 = {
      rangesFromValidate: rangesFromValidate,
      requestedBeforeSec: marginRes5.requestedBeforeSec,
      requestedAfterSec: marginRes5.requestedAfterSec,
      liveBeforeSec: marginRes5.liveBeforeSec,
      liveAfterSec: marginRes5.liveAfterSec,
      effectiveBeforeSec: marginBeforeSec,
      effectiveAfterSec: marginAfterSec,
      marginMode: marginRes5.mode,
      minSilenceSec: minSilenceSec,
      preparedRangeCount: preparedRangeCount5,
      samplePrepared: samplePrepared5 || "(none)",
      sampleDiag: sampleDiag5 || "(none)",
      fps: fps,
      frameDurSec: frameDur5
    };
    if (totalDeletes < 1) totalDeletes = 1;
    // ── Phase A: resolve groups + link maps (NO delete yet) ──
    var delJobs = [], anyPreserve5 = false;
    for (tk = 0; tk < prepared.length; tk++) {
      var trackIdx = prepared[tk].trackIdx, trackName = "A" + (trackIdx + 1);
      var work = prepared[tk].work;
      var plan = prepared[tk].plan;
      var deleteList = prepared[tk].deleteList;
      var group = mazPickCharGroup(seq, trackIdx, enabled, frozenGroups);
      var linkMap = null, lmi;
      for (lmi = 0; lmi < linkMaps.length; lmi++) {
        if (linkMaps[lmi] && mazInList(linkMaps[lmi].audioTracks, trackIdx)) {
          linkMap = linkMaps[lmi];
          break;
        }
      }
      if (!linkMap) {
        linkMap = mazCaptureClipLinkMap(seq, group.audio, group.video);
        linkMaps.push(linkMap);
      }
      var preserveLinks = mazShouldPreserveLinks(linkMap, group);
      if (preserveLinks) {
        linkMap.wasLinked = true;
        linkMap.audioTracks = group.audio.slice(0);
        linkMap.videoTracks = group.video.slice(0);
        anyPreserve5 = true;
      }
      var groupName = trackName;
      try {
        var atr = seq.audioTracks[trackIdx];
        if (atr && atr.name) groupName = String(atr.name);
      } catch (gn) {}
      var summary = {
        trackName: trackName,
        trackIndex: trackIdx,
        trackLabel: trackName,
        isolatedVideoTracks: group.video.slice(0),
        isolatedAudioTracks: group.audio.slice(0),
        rangesProcessed: work.length,
        sectionsTotal: plan.sections.length,
        firstKind: plan.firstKind,
        deletePlanned: deleteList.length,
        razorsApplied: 0,
        clipsLifted: 0,
        regionsCut: 0,
        regionsTotal: deleteList.length,
        isolatedGroup: { audio: group.audio, video: group.video },
        linkMethod: group.method || "none",
        wasLinked: !!linkMap.wasLinked,
        prelinked: 0,
        safetyRelinked: 0,
        linkEntryCount: linkMap.entryCount || 0,
        linkedLabels: [],
        cutMode: "alternatingDelete",
        errors: []
      };
      var li, labels = [];
      for (li = 0; li < group.video.length; li++) labels.push("V" + (group.video[li] + 1));
      for (li = 0; li < group.audio.length; li++) labels.push("A" + (group.audio[li] + 1));
      summary.linkedLabels = labels;
      delJobs.push({
        trackIdx: trackIdx,
        trackName: trackName,
        groupName: groupName,
        group: group,
        linkMap: linkMap,
        preserveLinks: preserveLinks,
        deleteList: deleteList,
        labels: labels,
        summary: summary
      });
      summaries.push(summary);
    }
    // ── Phase B: link ALL target groups BEFORE any alternating delete ──
    mazEmitProgress(10, "Linking clips before delete...");
    for (tk = 0; tk < delJobs.length; tk++) {
      var djob = delJobs[tk];
      if (!djob.preserveLinks) continue;
      try {
        mazIsolate(seq, qeSeq, djob.group.audio, djob.group.video);
        djob.summary.prelinked = mazEnsureGroupPrelinked(seq, djob.linkMap, djob.group);
      } catch (preErr5) {
        djob.summary.errors.push("prelink: " + String(preErr5));
        errors.push({ trackIndex: djob.trackIdx, trackName: djob.trackName, error: "prelink: " + String(preErr5) });
      }
    }
    if (anyPreserve5) {
      try { mazSetLinkedSel(true); } catch (lsOnAll5) {}
    }
    // ── Phase C: alternating delete only ──
    // Linked Selection OFF during lift: programmatic remove targets each TrackItem;
    // LS-on can leave QE item lists/time reads inconsistent after mass razor.
    mazEmitProgress(15, "Performing cuts...");
    try { mazSetLinkedSel(false); } catch (lsOffLift) {}
    for (tk = 0; tk < delJobs.length; tk++) {
      djob = delJobs[tk];
      try {
        mazIsolate(seq, qeSeq, djob.group.audio, djob.group.video);
        try { mazSetLinkedSel(false); } catch (lsOffJob) {}
        var liftIndex = mazBuildLiftClipIndex(qeSeq, djob.group.audio, djob.group.video, seq);
        djob.summary.liftIndexClips = liftIndex.clipCount || 0;
        djob.summary.liftIndexQe = liftIndex.qeCount || 0;
        djob.summary.liftIndexDom = liftIndex.domCount || 0;
        // Under-indexed after Stage 4 (classic: idx=2/qe2/dom0 on V+A despite hundreds of razors)
        // → per-section ensure-razor + containment lift. Do not trust the stale 2-clip index.
        var expectPieces = Math.max(4, (djob.deleteList.length || 0) * 2);
        var useEnsureRazor = (liftIndex.clipCount || 0) < expectPieces;
        djob.summary.liftMode = useEnsureRazor ? "ensureRazor" : "index";
        if ((liftIndex.clipCount || 0) <= 0 || useEnsureRazor) {
          try { qeSeq = mazEnableQE(); } catch (qeR) {}
          if (!useEnsureRazor) {
            liftIndex = mazBuildLiftClipIndex(qeSeq, djob.group.audio, djob.group.video, seq);
            djob.summary.liftIndexClips = liftIndex.clipCount || 0;
            djob.summary.liftIndexQe = liftIndex.qeCount || 0;
            djob.summary.liftIndexDom = liftIndex.domCount || 0;
            useEnsureRazor = (liftIndex.clipCount || 0) < expectPieces;
            djob.summary.liftMode = useEnsureRazor ? "ensureRazor" : "index";
          }
        }
        var missStreak = 0;
        for (si = 0; si < djob.deleteList.length; si++) {
          delIndex++;
          if (delIndex === 1 || delIndex === totalDeletes || (delIndex - lastEmit) >= 25) {
            lastEmit = delIndex;
            var pctCut = 15 + Math.floor((delIndex / totalDeletes) * 75);
            if (pctCut > 90) pctCut = 90;
            mazEmitProgress(pctCut, "Performing cuts " + djob.groupName + " (" + delIndex + "/" + totalDeletes + ")...");
          }
          try {
            var sec = djob.deleteList[si];
            var lifted = 0;
            if (!useEnsureRazor) {
              lifted = mazLiftWindowFromIndex(liftIndex, sec.start, sec.end, djob.group.audio, djob.group.video, fps);
            }
            if (lifted <= 0) {
              // Always ensure edge razors then lift contained pieces (QE then DOM).
              lifted = mazEnsureRazorAndLift(qeSeq, seq, sec.start, sec.end, djob.group.audio, djob.group.video, fps);
              if (lifted > 0) {
                if (!useEnsureRazor) {
                  liftIndex = mazBuildLiftClipIndex(qeSeq, djob.group.audio, djob.group.video, seq);
                }
                missStreak = 0;
              } else {
                missStreak++;
              }
            } else {
              missStreak = 0;
            }
            djob.summary.clipsLifted += lifted;
            if (lifted <= 0) {
              var miss = "No clips lifted on " + djob.trackName + " [" + sec.start.toFixed(3) + "," + sec.end.toFixed(3) + "] kind=" + sec.kind + " group=" + djob.labels.join("+") +
                " idxClips=" + (liftIndex.clipCount || 0) + " qe=" + (liftIndex.qeCount || 0) + " dom=" + (liftIndex.domCount || 0) +
                " mode=" + (djob.summary.liftMode || "?");
              djob.summary.errors.push(miss);
              errors.push({ trackIndex: djob.trackIdx, trackName: djob.trackName, start: sec.start, end: sec.end, kind: sec.kind, error: miss });
              if (missStreak >= 3) {
                try { qeSeq = mazEnableQE(); } catch (qeR2) {}
                useEnsureRazor = true;
                djob.summary.liftMode = "ensureRazor";
                missStreak = 0;
              }
            } else {
              deletedCount++;
              deletedSeconds += (sec.end - sec.start);
              djob.summary.regionsCut++;
              if (!useEnsureRazor && (djob.summary.regionsCut % 20) === 0) {
                liftIndex = mazBuildLiftClipIndex(qeSeq, djob.group.audio, djob.group.video, seq);
              }
            }
          } catch (secErr) {
            var em = String(secErr);
            djob.summary.errors.push(em);
            errors.push({ trackIndex: djob.trackIdx, trackName: djob.trackName, error: em });
          }
        }
      } catch (trackErr) {
        djob.summary.error = String(trackErr);
        djob.summary.errors.push(String(trackErr));
        errors.push({ trackIndex: djob.trackIdx, trackName: djob.trackName, error: String(trackErr) });
      }
    }
    try { mazSetLinkedSel(false); } catch (lsOffAll5) {}
    // No mid-loop per-section relink — finally does one fast safety pass only.
    outOk = deletedCount > 0;
    if (!keys.length) {
      outOk = false;
      outMsg = "No tracks for alternating delete.";
    } else if (deletedCount > 0) {
      outMsg = "Alternating delete complete. Lifted " + deletedCount + " section(s), ~" + deletedSeconds.toFixed(2) + "s.";
    } else {
      outMsg = "No sections deleted.";
      outOk = false;
    }
    outData = {
      cutMode: "alternatingDelete",
      deletedCount: deletedCount,
      deletedSeconds: deletedSeconds,
      clipsLifted: deletedCount,
      rangesFromValidate: rangesFromValidate,
      marginInfo: marginInfo5,
      trackSummaries: summaries,
      clipLinkMaps: linkMaps,
      errors: errors,
      fps: fps,
      seqDur: seqDur
    };
  } catch (e) {
    outOk = false;
    outMsg = "executeAlternatingSectionPlan failed: " + String(e);
    outData = { cutMode: "alternatingDelete", errors: [{ error: String(e) }], clipLinkMaps: linkMaps };
  } finally {
    try { mazEmitProgress(95, "Restoring clip links & timeline state..."); } catch (pe1) {}
    try {
      // Fast safety relink only (skips already-linked Keep segments).
      mazPostEditRestoreState(seq, qeSeq, snap, linkMaps, restoreMeta, false);
      restoreMeta.prelinkMode = true;
    } catch (restoreErr) {}
    try {
      if (!outData) outData = { cutMode: "alternatingDelete" };
      if (!outData.clipLinkMaps) outData.clipLinkMaps = linkMaps;
      outData.postCutRestore = restoreMeta;
      outData.postCutRestoreMessage =
        "Post-delete state restored: locks/mute/solo/targets/sync/linkedSelection=" +
        (restoreMeta.locks ? "restored" : "skipped") +
        ", safetyRelinked=" + (restoreMeta.relinkedSegments || 0);
      if (outMsg) outMsg = outMsg + " " + outData.postCutRestoreMessage;
    } catch (metaErr) {}
    try {
      if (outOk) mazEmitProgress(100, "Auto-Cut complete");
    } catch (pe2) {}
  }
  return mazJson(outOk, outMsg, outData);
}
function runAutoCut(paramsJson) {
  var snap = null, seq = null, qeSeq = null, linkGroups = [];
  var outOk = false, outMsg = "", outData = null;
  var restoreMeta = { locks: false, syncLocks: false, mute: false, solo: false, linkedSelection: false, relinkedSegments: 0 };
  var linkMaps = [];
  try {
    if (!app || !app.project || !app.project.activeSequence) {
      return mazJson(false, "No active sequence.");
    }
    seq = app.project.activeSequence;
    mazEmitProgress(5, "Creating revert snapshot...");
    var params = mazParse(paramsJson), perTrack = params.perTrackRanges || {}, enabled = params.enabledTracks || [];
    var marginResCut = mazResolveCutMargins(params);
    var marginBeforeSec = marginResCut.marginBeforeSec;
    var marginAfterSec = marginResCut.marginAfterSec;
    var minSilenceSec = Number(params.minSilenceSec); if (isNaN(minSilenceSec)) minSilenceSec = 0.35;
    var perTrackIndependent = !!params.perTrackIndependent, silenceMode = params.silenceMode ? String(params.silenceMode) : "keepSpaces";
    var et = [], ei; for (ei = 0; ei < enabled.length; ei++) { var en = Number(enabled[ei]); if (!isNaN(en) && en >= 0) et.push(en); } enabled = et;
    if ((perTrackIndependent || enabled.length > 1) && silenceMode !== "keepSpaces") silenceMode = "keepSpaces";
    // Pre-cut capture: locks, mute, solo, sync locks, targets, linked-selection + per-group wasLinked
    qeSeq = mazEnableQE();
    snap = mazSnapHeaders(seq, qeSeq);
    mazSetLinkedSel(false);
    var fps = mazFps(seq), seqDur = mazSeqDur(seq);
    var keys = mazResolveCutTrackKeys(perTrack, enabled), deletedCount = 0, deletedSeconds = 0, summaries = [], errors = [], tk, r;
    var totalCuts = 0, cutIndex = 0, lastEmitCut = -999;
    var prepared = [];
    for (tk = 0; tk < keys.length; tk++) {
      var preIdx = keys[tk];
      var preRaw = perTrack[String(preIdx)] || [];
      var preWork = mazPrepareRanges(preRaw, marginBeforeSec, marginAfterSec, seqDur, minSilenceSec, fps);
      totalCuts += preWork.length;
      prepared.push({ trackIdx: preIdx, work: preWork });
    }
    if (totalCuts < 1) totalCuts = 1;
    // Phase A: capture groups/maps. Phase B: prelink ALL. Phase C: cut.
    var cutJobs = [], anyPreserveCut = false;
    for (tk = 0; tk < prepared.length; tk++) {
      var trackIdx = prepared[tk].trackIdx, trackName = "A" + (trackIdx + 1);
      var work = prepared[tk].work;
      var group = mazPickCharGroup(seq, trackIdx, enabled, null);
      var linkMap = mazCaptureClipLinkMap(seq, group.audio, group.video);
      var preserveLinks = mazShouldPreserveLinks(linkMap, group);
      if (preserveLinks) { linkMap.wasLinked = true; anyPreserveCut = true; }
      linkMaps.push(linkMap);
      linkGroups.push({
        audio: group.audio.slice(0),
        video: group.video.slice(0),
        wasLinked: !!linkMap.wasLinked,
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
        wasLinked: !!linkMap.wasLinked,
        prelinked: 0,
        safetyRelinked: 0,
        linkEntryCount: linkMap.entryCount || 0,
        linkedLabels: [], errors: []
      };
      var li, labels = []; for (li = 0; li < group.video.length; li++) labels.push("V" + (group.video[li] + 1));
      for (li = 0; li < group.audio.length; li++) labels.push("A" + (group.audio[li] + 1));
      summary.linkedLabels = labels;
      cutJobs.push({
        trackIdx: trackIdx, trackName: trackName, groupName: groupName,
        group: group, linkMap: linkMap, preserveLinks: preserveLinks,
        work: work, labels: labels, summary: summary
      });
      summaries.push(summary);
    }
    mazEmitProgress(10, "Linking clips before cut...");
    for (tk = 0; tk < cutJobs.length; tk++) {
      var cjob = cutJobs[tk];
      if (!cjob.preserveLinks) continue;
      try {
        mazIsolate(seq, qeSeq, cjob.group.audio, cjob.group.video);
        cjob.summary.prelinked = mazEnsureGroupPrelinked(seq, cjob.linkMap, cjob.group);
      } catch (preCutErr) {
        cjob.summary.errors.push("prelink: " + String(preCutErr));
      }
    }
    if (anyPreserveCut) {
      try { mazSetLinkedSel(true); } catch (lsOnCutAll) {}
    }
    mazEmitProgress(15, "Cutting timeline...");
    for (tk = 0; tk < cutJobs.length; tk++) {
      cjob = cutJobs[tk];
      try {
        mazIsolate(seq, qeSeq, cjob.group.audio, cjob.group.video);
        if (cjob.preserveLinks) {
          try { mazSetLinkedSel(true); } catch (lsOnCut) {}
        }
        for (r = 0; r < cjob.work.length; r++) {
          cutIndex++;
          if (cutIndex === 1 || cutIndex === totalCuts || (cutIndex - lastEmitCut) >= 10) {
            lastEmitCut = cutIndex;
            var pctCut = 15 + Math.floor((cutIndex / totalCuts) * 75);
            if (pctCut > 90) pctCut = 90;
            mazEmitProgress(pctCut, "Cutting " + cjob.groupName + " (" + cutIndex + "/" + totalCuts + ")...");
          }
          try {
            var rz1 = mazRazorTracks(qeSeq, cjob.work[r].start, fps, cjob.group.audio, cjob.group.video);
            var rz2 = mazRazorTracks(qeSeq, cjob.work[r].end, fps, cjob.group.audio, cjob.group.video);
            cjob.summary.razorsApplied += (rz1.razored || 0) + (rz2.razored || 0);
            var lifted = mazLiftWindow(qeSeq, cjob.work[r].start, cjob.work[r].end, cjob.group.audio, cjob.group.video, fps, seq);
            cjob.summary.clipsLifted += lifted;
            if (lifted <= 0) {
              var miss = "No clips lifted on " + cjob.trackName + " [" + cjob.work[r].start.toFixed(3) + "," + cjob.work[r].end.toFixed(3) + "] group=" + cjob.labels.join("+");
              cjob.summary.errors.push(miss);
              errors.push({ trackIndex: cjob.trackIdx, trackName: cjob.trackName, start: cjob.work[r].start, end: cjob.work[r].end, error: miss });
            } else {
              deletedCount++; deletedSeconds += (cjob.work[r].end - cjob.work[r].start); cjob.summary.regionsCut++;
            }
          } catch (rangeErr) {
            var em = String(rangeErr); cjob.summary.errors.push(em);
            errors.push({ trackIndex: cjob.trackIdx, trackName: cjob.trackName, start: cjob.work[r].start, end: cjob.work[r].end, error: em });
          }
        }
      } catch (trackErr) {
        cjob.summary.error = String(trackErr); cjob.summary.errors.push(String(trackErr));
        errors.push({ trackIndex: cjob.trackIdx, trackName: cjob.trackName, error: String(trackErr) });
      }
    }
    try { mazSetLinkedSel(false); } catch (lsOffCutAll) {}
    // Finally: fast safety + header restore only (no mid-loop section relink).
    outOk = deletedCount > 0;
    outMsg = deletedCount > 0
      ? ("Auto-cut complete. Lifted " + deletedCount + " region(s), ~" + deletedSeconds.toFixed(2) + "s.")
      : "No regions cut.";
    outData = {
      deletedCount: deletedCount,
      deletedSeconds: deletedSeconds,
      silenceMode: silenceMode,
      forcedKeepSpaces: (perTrackIndependent || enabled.length > 1),
      trackSummaries: summaries,
      clipLinkMaps: linkMaps,
      errors: errors,
      fps: fps
    };
  } catch (e) {
    outOk = false;
    outMsg = "runAutoCut failed: " + String(e);
    outData = { errors: [{ error: String(e) }], clipLinkMaps: linkMaps };
  } finally {
    // Fast safety relink only, then restore mute/solo/lock/sync/target/linkedSelection.
    try { mazEmitProgress(95, "Restoring clip links & timeline state..."); } catch (pe1) {}
    try {
      mazPostEditRestoreState(seq, qeSeq, snap, linkMaps, restoreMeta, false);
      restoreMeta.prelinkMode = true;
    } catch (restoreErr) {}
    try {
      if (!outData) outData = {};
      if (!outData.clipLinkMaps) outData.clipLinkMaps = linkMaps;
      outData.postCutRestore = restoreMeta;
      outData.postCutRestoreMessage =
        "Post-cut state restored: locks/mute/solo/targets/sync/linkedSelection=" +
        (restoreMeta.locks ? "restored" : "skipped") +
        ", safetyRelinked=" + (restoreMeta.relinkedSegments || 0);
      if (outMsg) outMsg = outMsg + " " + outData.postCutRestoreMessage;
    } catch (metaErr) {}
    try {
      if (outOk) mazEmitProgress(100, "Auto-Cut complete");
    } catch (pe2) {}
  }
  return mazJson(outOk, outMsg, outData);
}
