var $via = (typeof(exports) !== 'undefined') ? exports : {};
(function () {
	"use strict";

	// Generates VIA (v3) keyboard definitions, and simulates VIA's layout options.
	//
	// As in VIA, a bottom-right legend of "group,choice" marks a key as belonging to a layout
	// option.  VIA shows the keys of one choice per group, and moves them so that their
	// top-left key lines up with that of choice 0; the alternates can be drawn anywhere.
	// The placement here has to match kleLayoutToVIALayout() in VIA's own parser:
	// https://github.com/the-via/reader/blob/master/src/kle-parser.ts

	var MAX_COLORS = 3; // VIA rejects a keymap with any more

	// The key's [group,choice], or null if it's always shown
	$via.option = function(key) {
		var match = /^\s*(\d+)\s*[,\uff0c]\s*(\d+)\s*$/.exec(key.labels[8] || '');
		return match ? [parseInt(match[1],10), parseInt(match[2],10)] : null;
	};

	// Ghosts aren't physical keys, and VIA doesn't show decals.  A decal in a layout option
	// can still affect how the other keys line up, though, so those have to be kept.
	function isExported(key) { return !key.ghost && (!key.decal || !!$via.option(key)); }

	function encoder(key) { return /^\s*e\d+\s*$/i.test(key.labels[4] || '') ? key.labels[4].trim() : ''; }
	function led(key) { return /^\s*l\d+\s*$/i.test(key.labels[6] || '') ? key.labels[6].trim() : ''; }

	function splitNames(text) {
		return (text || '').split(',').map(function(s) { return s.trim(); }).filter(function(s) { return s; });
	}

	// The layout options, in order: { index, name, toggle, choices:[name], keys:{choice:[key]} }
	// settings: { labels:{group:name}, choices:{group:"name, name"} }
	$via.groups = function(keys, settings) {
		var labels = settings && settings.labels || {}, choices = settings && settings.choices || {};
		var groups = [];
		keys.filter(isExported).forEach(function(key) {
			var option = $via.option(key);
			if(option) {
				var group = groups[option[0]] = groups[option[0]] || { keys:{} };
				(group.keys[option[1]] = group.keys[option[1]] || []).push(key);
			}
		});
		var result = [];
		groups.forEach(function(group, index) { // skips any gaps
			var names = splitNames(choices[index]);
			var count = Math.max.apply(null, [2, names.length].concat(Object.keys(group.keys).map(function(c) { return +c+1; })));
			group.index = index;
			group.name = (labels[index] || '').trim() || 'Layout option ' + index;
			group.toggle = count === 2 && names.length === 0;
			group.choices = [];
			for(var i = 0; i < count; ++i) { group.choices.push(names[i] || 'Option ' + (i+1)); }
			result.push(group);
		});
		return result;
	};

	// The point VIA uses to line up a set of keys: the corner of the top-left key
	function pivot(keys) {
		var key = keys.slice().sort(function(a,b) { return (a.y - b.y) || (a.x - b.x); })[0];
		var second = key.y2 ? key.y2 < 0 : key.x2 < 0;
		return second ? { x: key.x + key.x2, y: key.y + key.y2 } : { x: key.x, y: key.y };
	}

	// Top-left of the key's bounding box, taking rotation into account
	function topLeft(key) {
		var x1 = Math.min(key.x, key.x+key.x2), x2 = Math.max(key.x+key.width, key.x+key.x2+key.width2);
		var y1 = Math.min(key.y, key.y+key.y2), y2 = Math.max(key.y+key.height, key.y+key.y2+key.height2);
		var angle = key.rotation_angle * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
		var corners = [[x1,y1],[x1,y2],[x2,y1],[x2,y2]].map(function(p) {
			var x = p[0] - key.rotation_x, y = p[1] - key.rotation_y;
			return [key.rotation_x + x*cos - y*sin, key.rotation_y + x*sin + y*cos];
		});
		return {
			x: Math.min.apply(null, corners.map(function(p) { return p[0]; })),
			y: Math.min.apply(null, corners.map(function(p) { return p[1]; }))
		};
	}

	// The keys VIA would show for the given choices, { group:choice }; those not given are 0.
	// Returns { key, x, y, rotation_x, rotation_y } for each, with the new position.
	$via.simulate = function(keys, chosen) {
		var result = [], defaults = [];
		function add(key, delta) {
			result.push({ key:key, x:key.x-delta.x, y:key.y-delta.y, rotation_x:key.rotation_x, rotation_y:key.rotation_y });
		}
		keys.filter(isExported).forEach(function(key) {
			var option = $via.option(key);
			if(!option) { add(key, {x:0, y:0}); }
			if(!option || option[1] === 0) { defaults.push(topLeft(key)); }
		});
		$via.groups(keys).forEach(function(group) {
			var selected = group.keys[chosen && chosen[group.index] || 0];
			if(!selected) { return; }
			var from = pivot(selected), to = group.keys[0] ? pivot(group.keys[0]) : from;
			selected.forEach(function(key) { add(key, {x:from.x-to.x, y:from.y-to.y}); });
		});
		result = result.filter(function(k) { return !k.key.decal; });

		// Like VIA, put the origin at the corner of the default layout, but don't let anything
		// that sticks out from it end up at a negative position
		function origin(axis) {
			var all = defaults.map(function(p) { return p[axis]; }).concat(result.map(function(k) {
				return topLeft(moved(k))[axis];
			}));
			return all.length ? Math.min.apply(null, all) : 0;
		}
		var ox = origin('x'), oy = origin('y');
		result.forEach(function(k) {
			k.x = Math.round10(k.x-ox, -4);
			k.y = Math.round10(k.y-oy, -4);
			k.rotation_x = Math.round10(k.rotation_x-ox, -4);
			k.rotation_y = Math.round10(k.rotation_y-oy, -4);
		});
		return result;
	};

	function moved(k) {
		return { x:k.x, y:k.y, rotation_x:k.rotation_x, rotation_y:k.rotation_y, rotation_angle:k.key.rotation_angle,
			width:k.key.width, height:k.key.height, x2:k.key.x2, y2:k.key.y2, width2:k.key.width2, height2:k.key.height2 };
	}

	// Copies of the keys with just what VIA reads: the shape, the color & its special legends
	function cleanKeys(keys) {
		var counts = {};
		keys.forEach(function(key) { if(!key.decal) { counts[key.color] = (counts[key.color] || 0) + 1; } });
		var colors = Object.keys(counts).sort(function(a,b) { return counts[b] - counts[a]; });
		var allowed = colors.slice(0, MAX_COLORS);
		var cleaned = keys.map(function(key) {
			var clean = $serial.defaultKeyProps(), matrix = !key.decal && $qmk.matrix(key), option = $via.option(key);
			['x','y','x2','y2','width','height','width2','height2','rotation_angle','rotation_x','rotation_y','stepped','decal'].forEach(function(prop) {
				clean[prop] = key[prop];
			});
			clean.color = allowed.indexOf(key.color) >= 0 ? key.color : allowed[0] || clean.color;
			clean.labels[0] = matrix ? matrix.join(',') : '';
			clean.labels[4] = encoder(key);
			clean.labels[6] = led(key);
			clean.labels[8] = option ? option.join(',') : '';
			return clean;
		});
		return { keys:cleaned, colors:colors.length };
	}

	// Normalizes a USB ID, or returns null if it's not valid
	function usbId(text) {
		var match = /^\s*(?:0x)?([0-9a-f]{1,4})\s*$/i.exec(text || '');
		return match ? '0x' + ('000' + match[1].toUpperCase()).slice(-4) : null;
	}

	// Can both keys be on the board at the same time?
	function canCoexist(a, b) {
		return !a || !b || a[0] !== b[0] || a[1] === b[1];
	}

	// Returns { definition, problems }; VIA would refuse to load it, or misbehave, if there
	// are any problems.
	// settings: { name, vendorId, productId, rows, cols, lighting, labels, choices }
	$via.generate = function(keys, settings) {
		settings = settings || {};
		keys = keys.filter(isExported);
		var problems = [], groups = $via.groups(keys, settings), cleaned = cleanKeys(keys);
		var vendorId = usbId(settings.vendorId), productId = usbId(settings.productId);
		if(!(settings.name || '').trim()) { problems.push('Enter a name for the keyboard.'); }
		if(!vendorId || !productId) { problems.push('Enter the vendor & product ID from your firmware, as hex numbers like 0x1234.'); }
		if(vendorId === '0xFEED') { problems.push('VIA does not accept 0xFEED as a vendor ID.'); }

		// Matrix
		var rows = 0, cols = 0, unmapped = 0, seen = {}, duplicates = [];
		keys.forEach(function(key) {
			if(key.decal) { return; }
			var matrix = $qmk.matrix(key), option = $via.option(key);
			if(!matrix) {
				if(!encoder(key)) { ++unmapped; }
				return;
			}
			rows = Math.max(rows, matrix[0]+1);
			cols = Math.max(cols, matrix[1]+1);
			var others = seen[matrix] = seen[matrix] || [];
			if(duplicates.indexOf(matrix.join()) < 0 && others.some(function(other) { return canCoexist(option, other); })) {
				duplicates.push(matrix.join());
			}
			others.push(option);
		});
		if(unmapped) { problems.push(unmapped + ' key(s) have no matrix position. Set them on the QMK Layout tab, or with "row,col" legends.'); }
		if(duplicates.length) { problems.push('Matrix positions used by keys that can be shown together: ' + duplicates.join(' / ') + '.'); }
		if((settings.rows && settings.rows < rows) || (settings.cols && settings.cols < cols)) {
			problems.push('The keys need a matrix of at least ' + rows + ' rows and ' + cols + ' columns.');
		}

		// Layout options
		groups.forEach(function(group, i) {
			if(!group.keys[0]) { problems.push('Layout option ' + group.index + ' has no keys for its first choice, "' + group.index + ',0".'); }
			if(group.index !== i && (i === 0 || groups[i-1].index === i-1)) {
				problems.push('Layout options must be numbered from 0 without gaps; there are no keys for option ' + i + '.');
			}
		});
		if(cleaned.colors > MAX_COLORS) {
			problems.push('VIA allows ' + MAX_COLORS + ' key colors, but there are ' + cleaned.colors + '; the least used have been replaced.');
		}

		var definition = {
			name: (settings.name || '').trim(),
			vendorId: vendorId || '0x0000',
			productId: productId || '0x0000',
			matrix: { rows: settings.rows || rows, cols: settings.cols || cols }
		};
		if(settings.lighting) {
			definition.keycodes = ['qmk_lighting'];
			definition.menus = [settings.lighting];
		}
		definition.layouts = {};
		if(groups.length) {
			definition.layouts.labels = groups.map(function(group) {
				return group.toggle ? group.name : [group.name].concat(group.choices);
			});
		}
		definition.layouts.keymap = $serial.serialize({ meta:{}, keys:cleaned.keys });
		return { definition:definition, problems:problems };
	};

	// Format a definition, with a line for each row of keys
	$via.toJson = function(definition) {
		var layouts = definition.layouts, keymap = layouts.keymap;
		var text = JSON.stringify(definition, function(name, value) { return value === keymap ? [] : value; }, 2);
		var lines = keymap.map(function(row) { return '      ' + JSON.stringify(row); });
		// The keymap is always last, so labels can't be mistaken for it
		var at = text.lastIndexOf('[]');
		return text.substring(0, at) + '[\n' + lines.join(',\n') + '\n    ]' + text.substring(at+2) + '\n';
	};
}());
