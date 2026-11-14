"use strict";
const fs = require("fs");
const path = require("path");
const hostPath = process.argv[2] || path.join(
  "C:", "Users", "yasmz", "OneDrive", "Desktop", "مزاري اوتوكات", "host", "index.jsx"
);
const t = fs.readFileSync(hostPath, "utf8");
const bad = [];
if (/\bconst\b/.test(t)) bad.push("const");
if (/\blet\b/.test(t)) bad.push("let");
if (/=>/.test(t)) bad.push("arrow");
if (/`/.test(t)) bad.push("template");
// forEach/map on arrays are not ES3 — flag if used as method calls commonly
if (/\.forEach\s*\(/.test(t)) bad.push("forEach");
if (/\.map\s*\(/.test(t)) bad.push("map");
if (/\.filter\s*\(/.test(t)) bad.push("filter");
if (bad.length) {
  console.log("ES3_BAD " + bad.join(","));
  process.exit(1);
}
console.log("ES3_OK " + hostPath);
