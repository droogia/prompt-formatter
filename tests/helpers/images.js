// Builds tiny PNG and JPEG files in memory, with generation parameters stored
// the way Forge / A1111 store them. Returns ArrayBuffers (what the app reads).
'use strict';

const zlib = require('node:zlib');

const toArrayBuffer = buf => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

// ---------------------------------------------------------------- PNG
function pngChunk(type, data) {
  const t = Buffer.from(type, 'latin1');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(Buffer.concat([t, data])) >>> 0);
  return Buffer.concat([len, t, data, crc]);
}

function textChunk(keyword, text, encoding = 'utf8') {
  return pngChunk('tEXt', Buffer.concat([Buffer.from(keyword, 'latin1'), Buffer.from([0]), Buffer.from(text, encoding)]));
}

function ztxtChunk(keyword, text) {
  return pngChunk('zTXt', Buffer.concat([
    Buffer.from(keyword, 'latin1'), Buffer.from([0, 0]), zlib.deflateSync(Buffer.from(text, 'utf8')),
  ]));
}

function itxtChunk(keyword, text, compressed = false) {
  const body = compressed ? zlib.deflateSync(Buffer.from(text, 'utf8')) : Buffer.from(text, 'utf8');
  return pngChunk('iTXt', Buffer.concat([
    Buffer.from(keyword, 'latin1'), Buffer.from([0, compressed ? 1 : 0, 0, 0, 0]), body,
  ]));
}

// `before` chunks go between IHDR and IDAT, `after` chunks between IDAT and IEND.
function makePng({ before = [], after = [] } = {}) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return toArrayBuffer(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    ...before,
    pngChunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 0, 0]))),
    ...after,
    pngChunk('IEND', Buffer.alloc(0)),
  ]));
}

// ---------------------------------------------------------------- JPEG
function utf16(text, bigEndian) {
  const le = Buffer.from(text, 'utf16le');
  return bigEndian ? Buffer.from(le).swap16() : le;
}

// Exif UserComment layout as written by Forge: TIFF header, IFD0 holding a pointer
// to the Exif IFD, which holds the UserComment tag (0x9286), then the value itself.
function makeJpeg(text, {
  order = 'MM',            // TIFF byte order of the Exif block
  code = 'UNICODE',        // 8-byte character code prefix of the UserComment
  textBigEndian = order === 'MM',
  asciiBytes = false,      // store the text as UTF-8 (for ASCII-coded comments)
  before = [],             // extra segments (JFIF, XMP...) ahead of the Exif segment
  exif = true,
} = {}) {
  const big = order === 'MM';
  const u16 = n => { const b = Buffer.alloc(2); big ? b.writeUInt16BE(n) : b.writeUInt16LE(n); return b; };
  const u32 = n => { const b = Buffer.alloc(4); big ? b.writeUInt32BE(n) : b.writeUInt32LE(n); return b; };
  const entry = (tag, type, count, value) => Buffer.concat([u16(tag), u16(type), u32(count), u32(value)]);

  const body = Buffer.concat([
    Buffer.from(code.padEnd(8, '\0'), 'latin1'),
    asciiBytes ? Buffer.from(text, 'utf8') : utf16(text, textBigEndian),
  ]);
  const tiff = Buffer.concat([
    Buffer.from(order, 'latin1'), u16(42), u32(8),
    u16(1), entry(0x8769, 4, 1, 26), u32(0),              // IFD0 -> Exif IFD at offset 26
    u16(1), entry(0x9286, 7, body.length, 40),            // Exif IFD: UserComment at offset 40
    body,
  ]);
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const segment = (marker, payload) => {
    const length = Buffer.alloc(2);
    length.writeUInt16BE(payload.length + 2);
    return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
  };
  return toArrayBuffer(Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    ...before,
    exif ? segment(0xe1, app1) : Buffer.alloc(0),
    segment(0xdb, Buffer.concat([Buffer.from([0]), Buffer.alloc(64)])),   // quantization table
    Buffer.from([0xff, 0xda, 0x00, 0x02, 0xff, 0xd9]),                    // start of scan, end of image
  ]));
}

const jfifSegment = Buffer.from('ffe000104a46494600010100000100010000', 'hex');
const xmpSegment = (() => {
  const payload = Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta/>', 'latin1');
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2);
  return Buffer.concat([Buffer.from([0xff, 0xe1]), length, payload]);
})();

module.exports = { makePng, textChunk, ztxtChunk, itxtChunk, makeJpeg, jfifSegment, xmpSegment, toArrayBuffer };
