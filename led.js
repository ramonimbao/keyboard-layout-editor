var $led = (typeof(exports) !== 'undefined') ? exports : {};
(function () {
	"use strict";

	// Generates a QMK 'rgb_matrix.layout' from the keyboard layout.
	//
	// The position of an entry in that layout is its LED index, i.e. its place in the
	// physical LED chain.  Keys with a 'led' property are pinned to the start of the
	// chain, in ascending order; all the other keys are numbered after them.  This lets
	// boards that only have a few real LEDs still map every key, which QMK's reactive
	// effects require.

	var LED_FLAG_KEYLIGHT = 4;

	function isPinned(key) { return typeof(key.led) === 'number'; }

	// Decals & ghosts aren't physical keys
	function isMappable(key) { return !key.decal && !key.ghost; }

	// Center of the key in key-units, taking rotation into account
	$led.center = function(key) {
		var x = key.x + key.width/2 - key.rotation_x, y = key.y + key.height/2 - key.rotation_y;
		var angle = key.rotation_angle * Math.PI / 180;
		return {
			x: key.rotation_x + x*Math.cos(angle) - y*Math.sin(angle),
			y: key.rotation_y + x*Math.sin(angle) + y*Math.cos(angle)
		};
	};

	// Reads the "row,col" legend (as used by VIA); returns null if there isn't one.
	// The bottom-right legend is ignored, since VIA uses that for layout options.
	$led.matrix = function(key) {
		for(var i = 0; i < key.labels.length; ++i) {
			var match = i !== 8 && /^\s*(\d+)\s*,\s*(\d+)\s*$/.exec(key.labels[i] || '');
			if(match) {
				return [parseInt(match[1],10), parseInt(match[2],10)];
			}
		}
		return null;
	};

	// The pinned keys, in chain order
	$led.pinned = function(keys) {
		return keys.filter(function(key) { return isPinned(key) && isMappable(key); })
			.sort(function(a,b) { return a.led - b.led; });
	};

	// Append keys to the end of the pinned chain, in the order given
	$led.pin = function(keys, toPin) {
		var chain = $led.pinned(keys);
		toPin.forEach(function(key) {
			if(isMappable(key) && chain.indexOf(key) < 0) { chain.push(key); }
		});
		$led.unpin(keys);
		chain.forEach(function(key,i) { key.led = i; });
	};

	$led.unpin = function(keys) {
		keys.forEach(function(key) { delete key.led; });
	};

	// Sort entries into rows, beginning from the given corner ('TL', 'TR', 'BL', 'BR')
	function sortEntries(entries, start, snake) {
		var ydir = start.charAt(0) === 'B' ? -1 : 1, xdir = start.charAt(1) === 'R' ? -1 : 1;
		var rows = [];
		entries.sort(function(a,b) { return ydir*(a.center.y - b.center.y); });
		entries.forEach(function(entry) {
			var row = rows[rows.length-1];
			if(!row || Math.abs(entry.center.y - row[0].center.y) > 0.5) {
				rows.push(row = []);
			}
			row.push(entry);
		});
		return rows.reduce(function(result, row, i) {
			var dir = (snake && i % 2) ? -xdir : xdir;
			return result.concat(row.sort(function(a,b) { return dir*(a.center.x - b.center.x); }));
		}, []);
	}

	// Returns one entry per LED, in chain order: { center, pinned, matrix, x, y }
	// options: { start:'TL'|'TR'|'BL'|'BR', snake:bool, maxX:number, maxY:number }
	$led.generate = function(keys, options) {
		options = options || {};
		var maxX = options.maxX || 224, maxY = options.maxY || 64;
		function entry(key) {
			return { center: $led.center(key), pinned: isPinned(key), matrix: $led.matrix(key) };
		}
		var pinned = $led.pinned(keys).map(entry);
		var rest = keys.filter(function(key) { return isMappable(key) && !isPinned(key); }).map(entry);
		var entries = pinned.concat(sortEntries(rest, options.start || 'TL', options.snake));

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

	// Format the entries for pasting into a QMK keyboard.json
	$led.toQmkJson = function(entries) {
		var lines = entries.map(function(e) {
			return '            {' + (e.matrix ? '"matrix": [' + e.matrix.join(', ') + '], ' : '') +
				'"x": ' + e.x + ', "y": ' + e.y + ', "flags": ' + LED_FLAG_KEYLIGHT + '}';
		});
		return '{\n    "rgb_matrix": {\n        "layout": [\n' + lines.join(',\n') + '\n        ]\n    }\n}\n';
	};

	// Matrix positions used by more than one key, as "row,col" strings
	$led.duplicates = function(entries) {
		var seen = {};
		entries.forEach(function(e) { if(e.matrix) { seen[e.matrix] = (seen[e.matrix] || 0) + 1; } });
		return Object.keys(seen).filter(function(pos) { return seen[pos] > 1; });
	};
}());
