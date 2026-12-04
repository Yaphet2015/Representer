/**
 * APIs used by the modern pdfjs-dist 6.5 build that Chrome 119 (the extension
 * minimum) does not provide. The pdf.js legacy bundle is not used, because
 * Chrome Web Store rejected it (Red Titanium, v0.1.24 and v0.1.25).
 */
function define(target, name, value) {
  if (target && typeof target[name] !== 'function') Object.defineProperty(target, name, { value, configurable: true, writable: true });
}

define(URL, 'parse', function parse(url, base) {
  try { return base === undefined ? new URL(url) : new URL(url, base); } catch { return null; }
});

define(Promise, 'try', function tryImpl(fn, ...args) {
  try { return Promise.resolve(fn(...args)); } catch (error) { return Promise.reject(error); }
});

define(Math, 'sumPrecise', function sumPrecise(values) {
  let sum = 0;
  let rest = 0;
  for (const value of values) {
    const y = Number(value) - rest;
    const total = sum + y;
    rest = total - sum - y;
    sum = total;
  }
  return sum;
});

function getOrInsert(key, value) {
  if (!this.has(key)) this.set(key, value);
  return this.get(key);
}
function getOrInsertComputed(key, callback) {
  if (!this.has(key)) this.set(key, callback(key));
  return this.get(key);
}
define(Map.prototype, 'getOrInsert', getOrInsert);
define(Map.prototype, 'getOrInsertComputed', getOrInsertComputed);
define(WeakMap.prototype, 'getOrInsert', getOrInsert);
define(WeakMap.prototype, 'getOrInsertComputed', getOrInsertComputed);

define(Set.prototype, 'intersection', function intersection(other) {
  const result = new Set();
  for (const item of this) if (other.has(item)) result.add(item);
  return result;
});

const hex = (byte) => byte.toString(16).padStart(2, '0');
define(Uint8Array.prototype, 'toHex', function toHex() {
  let out = '';
  for (let i = 0; i < this.length; i++) out += hex(this[i]);
  return out;
});

const toBase64 = (bytes) => {
  if (typeof Buffer === 'function') return Buffer.from(bytes).toString('base64');
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
};
const fromBase64 = (value) => {
  if (typeof Buffer === 'function') return new Uint8Array(Buffer.from(value, 'base64'));
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
};
define(Uint8Array.prototype, 'toBase64', function toBase64Method() { return toBase64(this); });
define(Uint8Array, 'fromBase64', fromBase64);

if (typeof Response !== 'undefined') {
  define(Response.prototype, 'bytes', async function bytes() { return new Uint8Array(await this.arrayBuffer()); });
}
