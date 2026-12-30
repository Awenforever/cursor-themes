#!/usr/bin/env node
// Local release-candidate packer: deterministic zip of {companion.json, fairy.js, preview.png}.
// Does NOT upload or modify the store index. Usage: node tools/pack.js [--out <file>]
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'companion.json'), 'utf8'));
const files = ['companion.json', 'fairy.js', 'preview.png'];
const argv = process.argv.slice(2), oi = argv.indexOf('--out');
const out = oi >= 0 ? path.resolve(argv[oi + 1]) : path.join(root, 'dist', 'little-fairy-companion-v' + manifest.version + '.zip');
fs.mkdirSync(path.dirname(out), { recursive: true });

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1); t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function zipBuild(entries) {
  const chunks = [], central = [];
  let offset = 0;
  const dosTime = 0x0000, dosDate = 0x2821; // fixed 2000-01-01 00:00:00 for determinism
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = e.data;
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = comp.length < data.length;
    const body = useDeflate ? comp : data;
    const crc = crc32(data);
    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0); lfh.writeUInt16LE(20, 4); lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(useDeflate ? 8 : 0, 8); lfh.writeUInt16LE(dosTime, 10); lfh.writeUInt16LE(dosDate, 12);
    lfh.writeUInt32LE(crc, 14); lfh.writeUInt32LE(body.length, 18); lfh.writeUInt32LE(data.length, 22);
    lfh.writeUInt16LE(name.length, 26); lfh.writeUInt16LE(0, 28);
    chunks.push(lfh, name, body);
    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0); cdh.writeUInt16LE(0x031e, 4); cdh.writeUInt16LE(20, 6); cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(useDeflate ? 8 : 0, 10); cdh.writeUInt16LE(dosTime, 12); cdh.writeUInt16LE(dosDate, 14);
    cdh.writeUInt32LE(crc, 16); cdh.writeUInt32LE(body.length, 20); cdh.writeUInt32LE(data.length, 24);
    cdh.writeUInt16LE(name.length, 28); cdh.writeUInt16LE(0, 30); cdh.writeUInt16LE(0, 32); cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36); cdh.writeUInt32LE((0o100644 << 16) >>> 0, 38); cdh.writeUInt32LE(offset, 42);
    central.push(cdh, name);
    offset += lfh.length + name.length + body.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(0, 4); eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8); eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12); eocd.writeUInt32LE(offset, 16); eocd.writeUInt16LE(0, 20);
  return Buffer.concat([...chunks, cdBuf, eocd]);
}

const entries = files.map(f => ({ name: f, data: fs.readFileSync(path.join(root, f)) }));
const zip = zipBuild(entries);
fs.writeFileSync(out, zip);
const sha = crypto.createHash('sha256').update(zip).digest('hex');
const url = 'https://github.com/Awenforever/cursor-themes/releases/download/library/little-fairy-companion-v' + manifest.version + '.zip';
const entry = { version: manifest.version, summary: manifest.summary, size: zip.length, sha256: sha, zip: url, engine: manifest.engine, hint: manifest.hint };
fs.writeFileSync(path.join(path.dirname(out), 'little-fairy-index-entry.json'), JSON.stringify(entry, null, 2) + '\n');
console.log('built ' + out);
console.log('size ' + zip.length + ' sha256 ' + sha);
console.log(JSON.stringify(entry, null, 2));
console.log('\nRelease gate: upload this zip to the GitHub `library` release, update companions.json + README, sync NAS mirror, only after explicit approval.');
