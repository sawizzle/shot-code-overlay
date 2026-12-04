// Lets the tests run under macOS's built-in `jsc` when Node is not installed.
var console = { log: print };
var module = { exports: {} };
var __fail = function (m) { throw new Error("ASSERT FAILED: " + m); };
var assert = function (v, m) { if (!v) __fail(m); };
assert.ok = assert;
assert.strictEqual = function (a, b, m) { if (a !== b) __fail((m || "") + " got " + JSON.stringify(a) + " want " + JSON.stringify(b)); };
assert.deepStrictEqual = function (a, b, m) { if (JSON.stringify(a) !== JSON.stringify(b)) __fail((m || "") + " got " + JSON.stringify(a) + " want " + JSON.stringify(b)); };
