/**
 * HostJSON — ES3 JSON polyfill for Premiere Pro ExtendScript.
 * Prefer this over native JSON (can be unreliable / crashy in some builds).
 */
var HostJSON = (function () {
  "use strict";

  function escapeString(value) {
    var s = String(value);
    var out = "";
    var i;
    for (i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      var code = s.charCodeAt(i);
      if (ch === "\\") {
        out += "\\\\";
      } else if (ch === '"') {
        out += '\\"';
      } else if (ch === "\r") {
        out += "\\r";
      } else if (ch === "\n") {
        out += "\\n";
      } else if (ch === "\t") {
        out += "\\t";
      } else if (code < 32) {
        out += "\\u" + ("0000" + code.toString(16)).slice(-4);
      } else {
        out += ch;
      }
    }
    return out;
  }

  function stringify(value) {
    if (value === null || value === undefined) {
      return "null";
    }

    var t = typeof value;
    if (t === "number") {
      return isFinite(value) ? String(value) : "null";
    }
    if (t === "boolean") {
      return value ? "true" : "false";
    }
    if (t === "string") {
      return '"' + escapeString(value) + '"';
    }

    if (value instanceof Array) {
      var parts = [];
      var i;
      for (i = 0; i < value.length; i++) {
        parts.push(stringify(value[i]));
      }
      return "[" + parts.join(",") + "]";
    }

    if (t === "object") {
      var keys = [];
      var k;
      for (k in value) {
        if (value.hasOwnProperty(k) && typeof value[k] !== "function") {
          keys.push('"' + escapeString(k) + '":' + stringify(value[k]));
        }
      }
      return "{" + keys.join(",") + "}";
    }

    return '"' + escapeString(String(value)) + '"';
  }

  function parse(text) {
    if (text === undefined || text === null || text === "") {
      return null;
    }
    // ExtendScript-safe eval of a JSON literal (skeleton only).
    return eval("(" + String(text) + ")");
  }

  return {
    stringify: stringify,
    parse: parse
  };
})();
