var $qmk = (typeof(exports) !== 'undefined') ? exports : {};
(function () {
	"use strict";

	// Converts between our keyboard layout & QMK's keyboard.json.
	//
	// Each key can have a 'matrix' property, [row,col], for its position in the switch
	// matrix; otherwise, that's read from a "row,col" legend.
	//
	// In QMK's 'rgb_matrix.layout', the position of an entry is its LED index, i.e. its place in the
	// physical LED chain.  Keys with a 'led' property have that index; all the other keys
	// are numbered around them.  This lets boards that only have a few real LEDs still map
	// every key, which QMK's reactive effects require.
	//
	// The 'nolayout' & 'noled' properties exclude a key from the layout & the RGB matrix.

	var LED_FLAG_KEYLIGHT = 4;

	function isPinned(key) { return typeof(key.led) === 'number'; }

	// Decals & ghosts aren't physical keys
	function isPhysical(key) { return !key.decal && !key.ghost; }

	function inLayout(key) { return isPhysical(key) && !key.nolayout; }
	function hasLed(key) { return isPhysical(key) && !key.noled; }

	// Center of the key in key-units, taking rotation into account
	$qmk.center = function(key) {
		var x = key.x + key.width/2 - key.rotation_x, y = key.y + key.height/2 - key.rotation_y;
		var angle = key.rotation_angle * Math.PI / 180;
		return {
			x: key.rotation_x + x*Math.cos(angle) - y*Math.sin(angle),
			y: key.rotation_y + x*Math.sin(angle) + y*Math.cos(angle)
		};
	};

	// The key's [row,col] matrix position, or null.  Falls back to the "row,col" legend
	// (as used by VIA) if the key doesn't have the 'matrix' property.  The bottom-right legend
	// is ignored, since VIA uses that for layout options.
	$qmk.matrix = function(key) {
		if(key.matrix instanceof Array) { return key.matrix; }
		for(var i = 0; i < key.labels.length; ++i) {
			var match = i !== 8 && /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(key.labels[i] || '');
			if(match) {
				return [parseInt(match[1],10), parseInt(match[2],10)];
			}
		}
		return null;
	};

	// Give the keys consecutive columns in a single matrix row, from left to right.  If
	// row or col is null, the keys keep their current one; keys without one are skipped.
	// Includes excluded keys, since VIA still needs to know their position.
	$qmk.assignRow = function(keys, row, col) {
		keys.filter(isPhysical).sort(function(a,b) {
			return $qmk.center(a).x - $qmk.center(b).x;
		}).forEach(function(key,i) {
			var current = $qmk.matrix(key);
			if(current || (row != null && col != null)) {
				key.matrix = [row != null ? row : current[0], col != null ? col+i : current[1]];
			}
		});
	};

	// Number every key by its physical row & its order within that row
	$qmk.assignAll = function(keys) {
		var entries = keys.filter(inLayout).map(function(key) { return { key:key, center:$qmk.center(key) }; });
		groupRows(entries, 1).forEach(function(row,r) {
			$qmk.assignRow(row.map(function(e) { return e.key; }), r, 0);
		});
	};

	// Give the keys consecutive LED indexes, in the order given; null removes them instead
	$qmk.assignLeds = function(keys, first) {
		keys.filter(isPhysical).forEach(function(key,i) {
			if(first === null) { delete key.led; } else { key.led = first + i; }
		});
	};

	// Group entries into physical rows, top to bottom (or the reverse, if ydir is -1)
	function groupRows(entries, ydir) {
		var rows = [];
		entries.sort(function(a,b) { return ydir*(a.center.y - b.center.y); });
		entries.forEach(function(entry) {
			var row = rows[rows.length-1];
			if(!row || Math.abs(entry.center.y - row[0].center.y) > 0.5) {
				rows.push(row = []);
			}
			row.push(entry);
		});
		return rows;
	}

	// Sort entries into rows, beginning from the given corner ('TL', 'TR', 'BL', 'BR')
	function sortEntries(entries, start, snake) {
		var ydir = start.charAt(0) === 'B' ? -1 : 1, xdir = start.charAt(1) === 'R' ? -1 : 1;
		return groupRows(entries, ydir).reduce(function(result, row, i) {
			var dir = (snake && i % 2) ? -xdir : xdir;
			return result.concat(row.sort(function(a,b) { return dir*(a.center.x - b.center.x); }));
		}, []);
	}

	// Returns one entry per LED, in chain order: { center, led, matrix, x, y }.  An entry's 'led'
	// can differ from its place, if that index was already taken or is past the end.
	// options: { start:'TL'|'TR'|'BL'|'BR', snake:bool, maxX:number, maxY:number }
	$qmk.generate = function(keys, options) {
		options = options || {};
		var maxX = options.maxX || 224, maxY = options.maxY || 64;
		function entry(key) {
			return { center: $qmk.center(key), led: isPinned(key) ? key.led : null, matrix: $qmk.matrix(key) };
		}
		keys = keys.filter(hasLed);
		var pinned = keys.filter(isPinned).sort(function(a,b) { return a.led - b.led; }).map(entry);
		var rest = keys.filter(function(key) { return !isPinned(key); }).map(entry);
		rest = sortEntries(rest, options.start || 'TL', options.snake);
		var entries = [];
		while(pinned.length || rest.length) {
			var usePinned = pinned.length && (pinned[0].led <= entries.length || !rest.length);
			entries.push((usePinned ? pinned : rest).shift());
		}

		// Scale the positions to fill the whole coordinate space
		function scale(axis, max) {
			var values = entries.map(function(e) { return e.center[axis]; });
			var lo = Math.min.apply(null, values), range = Math.max.apply(null, values) - lo;
			entries.forEach(function(e) {
				e[axis] = Math.round(range > 0.0001 ? (e.center[axis] - lo) / range * max : max / 2);
			});
		}
		scale('x', maxX);
		scale('y', maxY);
		return entries;
	};

	// Returns the entries for a QMK 'layouts' macro, in KLE order, plus each key's center
	$qmk.layout = function(keys) {
		keys = keys.filter(inLayout);
		$serial.sortKeys(keys);
		// Move the layout to the origin; QMK doesn't allow any negative coordinates
		var minx = Infinity, miny = Infinity;
		keys.forEach(function(key) {
			minx = Math.min(minx, key.x, key.rotation_angle ? key.rotation_x : key.x);
			miny = Math.min(miny, key.y, key.rotation_angle ? key.rotation_y : key.y);
		});
		return keys.map(function(key) {
			var data = {}, matrix = $qmk.matrix(key);
			if(matrix) { data.matrix = matrix; }
			data.x = Math.round10(key.x - minx, -4);
			data.y = Math.round10(key.y - miny, -4);
			if(key.width !== 1) { data.w = key.width; }
			if(key.height !== 1) { data.h = key.height; }
			if(key.rotation_angle) {
				data.r = key.rotation_angle;
				data.rx = Math.round10(key.rotation_x - minx, -4);
				data.ry = Math.round10(key.rotation_y - miny, -4);
			}
			return { center: $qmk.center(key), matrix: matrix, data: data };
		});
	};

	// Matrix positions, as "row,col" strings, that some of the keys have but none of the entries
	// do.  Those of keys excluded on purpose, with the given property, don't count.
	$qmk.missing = function(keys, entries, excluded) {
		var seen = {}, result = [];
		entries.forEach(function(e) { if(e.matrix) { seen[e.matrix] = true; } });
		keys.forEach(function(key) { if(key[excluded] && $qmk.matrix(key)) { seen[$qmk.matrix(key)] = true; } });
		keys.forEach(function(key) {
			var matrix = isPhysical(key) && $qmk.matrix(key);
			if(matrix && !seen[matrix]) { seen[matrix] = true; result.push(matrix.join()); }
		});
		return result;
	};

	$qmk.layoutJson = function(entries, name) {
		var text = '';
		entries.forEach(function(e,i) {
			if(i > 0) { text += e.data.y !== entries[i-1].data.y ? ',\n\n' : ',\n'; }
			text += '                {' + Object.keys(e.data).map(function(prop) {
				var value = e.data[prop];
				return '"' + prop + '": ' + (value instanceof Array ? '[' + value.join(', ') + ']' : value);
			}).join(', ') + '}';
		});
		return '{\n    "layouts": {\n        ' + JSON.stringify(name || 'LAYOUT') + ': {\n            "layout": [\n' +
			text + '\n            ]\n        }\n    }\n}\n';
	};

	// Find the first layout in a keyboard.json; it doesn't have to be a complete file, so
	// that just the "layouts" section can be pasted in.
	function findLayout(text) {
		var section = Math.max(0, text.search(/"layouts"\s*:/));
		var match = /"layout"\s*:\s*\[/.exec(text.substring(section));
		if(!match) { throw 'Error: no "layout" array found'; }
		var start = section + match.index + match[0].length - 1;
		var depth = 0, tokens = /"(?:[^"\\]|\\.)*"|[\[\]]/g, token;
		tokens.lastIndex = start;
		while((token = tokens.exec(text))) {
			if(token[0] === '[') { ++depth; }
			if(token[0] === ']' && --depth === 0) {
				return JSON.parse(text.substring(start, tokens.lastIndex));
			}
		}
		throw 'Error: the "layout" array is incomplete';
	}

	// Create keys from the text of a keyboard.json; throws if it can't be read
	$qmk.importKeys = function(text) {
		return findLayout(text).map(function(data) {
			if(typeof(data.x) !== 'number' || typeof(data.y) !== 'number') {
				throw 'Error: key without a position: ' + JSON.stringify(data);
			}
			var key = $serial.defaultKeyProps();
			key.x = data.x;
			key.y = data.y;
			key.width = key.width2 = data.w || 1;
			key.height = key.height2 = data.h || 1;
			key.rotation_angle = data.r || 0;
			key.rotation_x = data.r && data.rx || 0;
			key.rotation_y = data.r && data.ry || 0;
			if(data.label) { key.labels[0] = data.label; }
			if(data.matrix) { key.matrix = [data.matrix[0], data.matrix[1]]; }
			return key;
		});
	};

	// Format the LED entries for pasting into a QMK keyboard.json
	$qmk.rgbJson = function(entries) {
		var lines = entries.map(function(e) {
			return '            {' + (e.matrix ? '"matrix": [' + e.matrix.join(', ') + '], ' : '') +
				'"x": ' + e.x + ', "y": ' + e.y + ', "flags": ' + LED_FLAG_KEYLIGHT + '}';
		});
		return '{\n    "rgb_matrix": {\n        "layout": [\n' + lines.join(',\n') + '\n        ]\n    }\n}\n';
	};

	// Matrix positions used by more than one key, as "row,col" strings
	$qmk.duplicates = function(entries) {
		var seen = {};
		entries.forEach(function(e) { if(e.matrix) { seen[e.matrix] = (seen[e.matrix] || 0) + 1; } });
		return Object.keys(seen).filter(function(pos) { return seen[pos] > 1; });
	};
}());
