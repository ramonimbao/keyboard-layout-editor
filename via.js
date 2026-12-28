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

	// The key's bounding box, taking rotation into account
	function bounds(key) {
		var x1 = Math.min(key.x, key.x+key.x2), x2 = Math.max(key.x+key.width, key.x+key.x2+key.width2);
		var y1 = Math.min(key.y, key.y+key.y2), y2 = Math.max(key.y+key.height, key.y+key.y2+key.height2);
		var angle = key.rotation_angle * Math.PI / 180, cos = Math.cos(angle), sin = Math.sin(angle);
		var corners = [[x1,y1],[x1,y2],[x2,y1],[x2,y2]].map(function(p) {
			var x = p[0] - key.rotation_x, y = p[1] - key.rotation_y;
			return [key.rotation_x + x*cos - y*sin, key.rotation_y + x*sin + y*cos];
		});
		return {
			x: Math.min.apply(null, corners.map(function(p) { return p[0]; })),
			y: Math.min.apply(null, corners.map(function(p) { return p[1]; })),
			x2: Math.max.apply(null, corners.map(function(p) { return p[0]; })),
			y2: Math.max.apply(null, corners.map(function(p) { return p[1]; }))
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
			if(!option || option[1] === 0) { defaults.push(bounds(key)); }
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
				return bounds(moved(k))[axis];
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

	//
	// Tools to set up the layout options
	//

	function near(a, b) { return Math.abs(a - b) < 0.01; }

	// Mark the keys as belonging to a choice; or to no layout option, if group is null
	$via.setOption = function(keys, group, choice) {
		keys.forEach(function(key) { key.labels[8] = group === null ? '' : group + ',' + choice; });
	};

	function count(obj) { return Math.max.apply(null, [-1].concat(Object.keys(obj).map(Number))) + 1; }

	// The first unused group, and the first unused choice of a group
	$via.nextGroup = function(keys) {
		return $via.groups(keys).reduce(function(next, group) { return Math.max(next, group.index+1); }, 0);
	};
	$via.nextChoice = function(keys, index) {
		var group = $via.groups(keys).filter(function(g) { return g.index === index; })[0];
		return group ? count(group.keys) : 0;
	};

	// VIA can't have gaps in the group numbers; close them, and return { old index:new index }
	$via.compact = function(keys) {
		var map = {};
		$via.groups(keys).forEach(function(group, i) { map[group.index] = i; });
		keys.forEach(function(key) {
			var option = $via.option(key);
			if(option && map[option[0]] !== undefined) { $via.setOption([key], map[option[0]], option[1]); }
		});
		return map;
	};

	// Delete a layout option: its alternate keys go, and those of choice 0 are always shown
	$via.removeGroup = function(keys, index) {
		for(var i = keys.length-1; i >= 0; --i) {
			var option = $via.option(keys[i]);
			if(option && option[0] === index) {
				if(option[1] === 0) { $via.setOption([keys[i]], null); } else { keys.splice(i, 1); }
			}
		}
	};

	// A new key that looks like another; it doesn't have its matrix position or LED
	function clone(key, props) {
		var result = $serial.defaultKeyProps();
		['x','y','x2','y2','width','height','width2','height2','rotation_angle','rotation_x','rotation_y',
			'color','profile','nub','ghost','stepped','decal','sm','sb','st'].forEach(function(prop) { result[prop] = key[prop]; });
		['labels','textColor','textSize'].forEach(function(prop) { result[prop] = (key[prop] || []).slice(); });
		result.default = { textColor:key.default.textColor, textSize:key.default.textSize };
		for(var prop in props) { result[prop] = props[prop]; }
		return result;
	}
	function resized(key, x, y, width) {
		return clone(key, { x:x, y:y, width:width, width2:width, height:key.height, height2:key.height, x2:0, y2:0, stepped:false });
	}

	// Replacements for a key: a row of narrower ones.  By default, 1u is split off on the right.
	$via.split = function(key, widths) {
		widths = widths && widths.length ? widths : [key.width-1, 1];
		if(widths.some(function(w) { return !(w >= 0.5); })) { throw 'That key is too narrow to split; enter the widths you want.'; }
		var x = key.x;
		return widths.map(function(width, i) {
			var piece = resized(key, Math.round10(x, -4), key.y, width);
			if(i > 0) { piece.labels = []; }
			x += width;
			return piece;
		});
	};

	// Exact copies of the keys, to be rearranged by hand
	$via.duplicate = function(keys) { return keys.map(function(key) { return clone(key); }); };

	// For a 2.25u Enter & the 1.5u key above it
	function isoEnter(upper, enter) {
		return [
			clone(enter, { x:enter.x+1, y:upper.y, width:1.25, height:2, width2:1.5, height2:1, x2:-0.25, y2:0 }),
			resized(upper, enter.x, enter.y, 1)
		];
	}

	// For a function row with F13: 1 + 4 + 4 + 4 keys, without F13
	var FUNCTION_ROW = [0, 2,3,4,5, 6.5,7.5,8.5,9.5, 11,12,13,14];
	function functionRow(row) {
		return FUNCTION_ROW.map(function(x, i) { return clone(row[i], { x:row[0].x+x }); });
	}

	// Common alternates that would fit this board.  They're found by the shape of an ANSI main
	// block, so it doesn't matter what the legends are.
	// Returns { name, choices, base:[key], create:function() } for each.
	$via.suggest = function(keys) {
		var result = [];
		keys = keys.filter(function(key) {
			return !key.ghost && !key.decal && !key.rotation_angle && !$via.option(key) && near(key.height, 1) && near(key.width2, key.width);
		});
		function find(width, y, prop, x) {
			return keys.filter(function(key) {
				return near(key.width, width) && near(key.y, y) && near(prop === 'right' ? key.x+key.width : key.x, x);
			})[0];
		}
		// The keys of a choice might already be in use, so find the block from any that aren't
		var blocks = [];
		keys.forEach(function(key) {
			var right = key.x + key.width;
			var top = near(key.width, 2.25) ? (find(1.5, key.y-1, 'right', right) ? key.y-2 : null) :
				near(key.width, 2) ? key.y : near(key.width, 2.75) ? key.y-3 : null;
			if(top === null || right < 14.99) { return; }
			if(!blocks.some(function(b) { return near(b.right, right) && near(b.top, top); })) { blocks.push({ right:right, top:top }); }
		});
		// A lone 2u or 2.75u key isn't enough to go by; there has to be a row of 1u keys next to it
		blocks = blocks.filter(function(b) {
			return [0,1,2,3,4].every(function(i) {
				return keys.some(function(key) { return near(key.width, 1) && near(key.y, b.top) && near(key.x, b.right-15+i); });
			});
		});
		blocks.forEach(function(b) {
			function add(name, choices, base, create) {
				if(base.every(function(key) { return key; })) { result.push({ name:name, choices:choices, base:base, create:create }); }
			}
			var left = b.right - 15;
			var row = keys.filter(function(key) {
				return near(key.width, 1) && key.y < b.top-0.9 && key.y > b.top-2.1 && key.x > left-0.01 && key.x+1 < b.right+0.01;
			}).sort(function(x,y) { return x.x - y.x; });
			if(row.length === 14 && near(row[0].x, left) && near(row[13].x+1, b.right) && row.every(function(key) { return near(key.y, row[0].y); })) {
				add('Standard Function Row', '', row, function() { return functionRow(row); });
			}
			var backspace = find(2, b.top, 'right', b.right);
			add('Split Backspace', '', [backspace], function() { return $via.split(backspace); });
			var upper = find(1.5, b.top+1, 'right', b.right), enter = find(2.25, b.top+2, 'right', b.right);
			add('Enter', 'ANSI, ISO', [upper, enter], function() { return isoEnter(upper, enter); });
			var lshift = find(2.25, b.top+3, 'left', left), rshift = find(2.75, b.top+3, 'right', b.right);
			add('Split Left Shift', '', [lshift], function() { return $via.split(lshift); });
			add('Split Right Shift', '', [rshift], function() { return $via.split(rshift); });
		});
		return result;
	};

	function overlap(a, b) {
		return Math.max(0, Math.min(a.x2,b.x2) - Math.max(a.x,b.x)) * Math.max(0, Math.min(a.y2,b.y2) - Math.max(a.y,b.y));
	}

	// Add new keys as another choice for the 'base' keys, which become choice 0 of a new layout
	// option if they aren't in one yet.  The new keys are put in free space below the board.
	// Returns the new [group,choice].
	$via.addAlternate = function(keys, base, added) {
		var option = $via.option(base[0]);
		if(base.some(function(key) { return String($via.option(key)) !== String(option); })) {
			throw 'The selected keys belong to different layout options.';
		}
		var group = option ? option[0] : $via.nextGroup(keys);
		if(option) {
			// The rest of the choice has to be there as well
			added = added.concat($via.duplicate(keys.filter(function(key) {
				return base.indexOf(key) < 0 && String($via.option(key)) === String(option);
			})));
		} else {
			$via.setOption(base, group, 0);
		}
		var choice = $via.nextChoice(keys, group);
		$via.setOption(added, group, choice);

		var boxes = keys.map(bounds), boxesAdded = added.map(bounds);
		var bottom = Math.max.apply(null, keys.filter(function(key) {
			var o = $via.option(key);
			return !o || o[1] === 0;
		}).map(function(key) { return bounds(key).y2; }));
		var dy = bottom + 0.25 - Math.min.apply(null, boxesAdded.map(function(b) { return b.y; }));
		function blocked() {
			return boxesAdded.some(function(a) {
				var box = { x:a.x, x2:a.x2, y:a.y+dy, y2:a.y2+dy };
				return boxes.some(function(b) { return overlap(box, b) > 0.0001; });
			});
		}
		while(blocked()) { dy += 0.25; }
		added.forEach(function(key) {
			key.y = Math.round10(key.y + dy, -4);
			keys.push(key);
		});
		assignAlternates(keys, group, choice);
		return [group, choice];
	};

	// Find an unused matrix position for an extra switch, without making the matrix any larger
	// if possible: in the same row, or else in the same column.
	function freePosition(used, from) {
		var rows = 0, cols = 0;
		Object.keys(used).forEach(function(pos) {
			var p = pos.split(',');
			rows = Math.max(rows, +p[0]+1);
			cols = Math.max(cols, +p[1]+1);
		});
		for(var col = 0; col < cols; ++col) {
			if(!used[[from[0],col]]) { return [from[0],col]; }
		}
		for(var i = 1; i < rows; ++i) {
			if(from[0]+i < rows && !used[[from[0]+i,from[1]]]) { return [from[0]+i,from[1]]; }
			if(from[0]-i >= 0 && !used[[from[0]-i,from[1]]]) { return [from[0]-i,from[1]]; }
		}
		return [from[0],cols];
	}

	// Give alternate keys the matrix position of the switch they'd be on: that of the default key
	// they overlap the most, or a new one if there's none left.  Does all the alternates, or
	// just those of the given group & choice.
	function assignAlternates(keys, onlyGroup, onlyChoice) {
		function included(option) {
			return option && option[1] !== 0 && (onlyGroup === undefined || (option[0] === onlyGroup && option[1] === onlyChoice));
		}
		var used = {};
		keys.forEach(function(key) {
			if(!key.decal && !included($via.option(key)) && $qmk.matrix(key)) { used[$qmk.matrix(key)] = true; }
		});
		$via.groups(keys).forEach(function(group) {
			if(!group.keys[0]) { return; }
			var to = pivot(group.keys[0]), switches = [];
			Object.keys(group.keys).map(Number).sort(function(a,b) { return a - b; }).forEach(function(choice) {
				var from = pivot(group.keys[choice]), claimed = [];
				group.keys[choice].filter(function(key) { return !key.decal && !encoder(key); }).sort(function(a,b) {
					return (a.y - b.y) || (a.x - b.x);
				}).forEach(function(key) {
					var box = bounds(key), dx = from.x-to.x, dy = from.y-to.y;
					box = { x:box.x-dx, x2:box.x2-dx, y:box.y-dy, y2:box.y2-dy };
					if(!included([group.index, choice])) {
						var matrix = $qmk.matrix(key);
						if(choice === 0 || (matrix && !switches.some(function(s) { return String(s.matrix) === String(matrix); }))) {
							switches.push({ box:box, matrix:matrix });
						}
						return;
					}
					function best(list) {
						return list.reduce(function(found, s) {
							return overlap(s.box, box) > (found ? overlap(found.box, box) + 0.0001 : 0.0001) ? s : found;
						}, null);
					}
					var found = best(switches.filter(function(s) { return claimed.indexOf(s) < 0; }));
					if(!found) {
						var origin = best(switches) || switches[0];
						found = { box:box, matrix: origin && origin.matrix ? freePosition(used, origin.matrix) : null };
						if(found.matrix) { used[found.matrix] = true; }
						switches.push(found);
					}
					claimed.push(found);
					if(found.matrix) { key.matrix = found.matrix.slice(); } else { delete key.matrix; }
				});
			});
		});
	}

	// Number all the keys: the default layout by its physical rows, and then the alternates
	$via.assignMatrix = function(keys) {
		var shown = $via.simulate(keys, {}).map(function(k) {
			var key = moved(k);
			key.source = k.key;
			key.labels = [];
			return key;
		}).filter(function(key) { return !encoder(key.source) || $qmk.matrix(key.source); });
		$qmk.assignAll(shown);
		shown.forEach(function(key) { key.source.matrix = key.matrix; });
		assignAlternates(keys);
	};

	// The matrix positions that can't be read from the keys themselves, because the top-left legend
	// isn't the "row,col" that VIA uses.  Returns { center, matrix } for each of those keys.
	$via.unlabeled = function(keys) {
		return keys.filter(function(key) {
			var matrix = $qmk.matrix(key);
			if(key.decal || key.ghost || (!matrix && encoder(key))) { return false; }
			return !matrix || (key.labels[0] || '').replace(/\s/g, '') !== matrix.join(',');
		}).map(function(key) { return { center:$qmk.center(key), matrix:$qmk.matrix(key) }; });
	};

	// Replace the legends with those that VIA uses
	$via.replaceLegends = function(keys) {
		keys.filter(function(key) { return isExported(key) && !key.decal; }).forEach(function(key) {
			var matrix = $qmk.matrix(key), option = $via.option(key), labels = [];
			if(!matrix && !encoder(key)) { return; }
			labels[0] = matrix ? matrix.join(',') : '';
			labels[4] = encoder(key);
			labels[6] = led(key);
			labels[8] = option ? option.join(',') : '';
			key.labels = labels;
			key.textColor = [];
			key.textSize = [];
			delete key.matrix; // it's in the legend now
		});
	};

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
