#!/bin/zsh
# Runs the unit tests with Node if present, else with macOS's built-in jsc.
cd "$(dirname "$0")/.."
if command -v node >/dev/null; then node test/core.test.js && node test/actions.test.js && node test/png.test.js && node test/fuzz.test.js; exit $?; fi
JSC=/System/Library/Frameworks/JavaScriptCore.framework/Versions/A/Helpers/jsc
T=$(mktemp -d)
sed -e 's/^const assert = require("assert");//' -e 's/^const C = require("..\/core.js");/var C = module.exports;/' test/core.test.js > $T/t.js
$JSC test/jsc_shim.js core.js $T/t.js || exit 1
# actions.js reads ShotCore from the global object when there is no require()
print 'var ShotCore = module.exports; module = { exports: {} };' > $T/swap.js
sed -e 's/^const assert = require("assert");//' -e 's/^const A = require("..\/actions.js");/var A = module.exports;/' test/actions.test.js > $T/a.js
$JSC test/jsc_shim.js core.js $T/swap.js actions.js $T/a.js || exit 1
# the PNG renderer
$JSC test/jsc_shim.js font_russo.js png.js test/png.test.js || exit 1
# random stress on the numbering and the timecode maths
sed -e 's/^const assert = require("assert");//' -e 's/^const C = require("..\/core.js");/var C = module.exports;/' test/fuzz.test.js > $T/f.js
$JSC test/jsc_shim.js core.js $T/f.js
