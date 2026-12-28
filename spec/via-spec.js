$serial = require('../serial.js');
$qmk = require('../qmk.js');
$via = require('../via.js');
require('../extensions.js');

describe('VIA definitions', function() {
  // A real board with five layout options; the function row alternate has a decal as a spacer
  var rows = require('./via-layout.json');
  var ids = { name:'Board', vendorId:'1234', productId:'0xabcd' };
  var keys;
  beforeEach(function() { keys = $serial.deserialize(rows).keys; });

  function positions(chosen, wanted) {
    var result = {};
    $via.simulate(keys, chosen).forEach(function(k) {
      var pos = $qmk.matrix(k.key).join();
      if(wanted.indexOf(pos) >= 0) { result[pos] = [k.x, k.y, k.key.width]; }
    });
    return result;
  }

  it('should show the default choices', function() {
    expect($via.simulate(keys, {}).length).toBe(87);
    expect(positions({}, ['0,0','0,1','1,13','4,13','2,13'])).toEqual({
      '0,0':[0,0,1], '0,1':[1.25,0,1], '1,13':[13,1.25,2], '2,13':[13.5,2.25,1.5]
    });
  });

  it('should move the alternates into place, and hide decals', function() {
    expect(positions({0:1}, ['0,0','0,1','0,2','0,13'])).toEqual({'0,0':[0,0,1], '0,2':[2,0,1], '0,13':[14,0,1]});
    expect(positions({1:1}, ['1,13','4,13'])).toEqual({'1,13':[13,1.25,1], '4,13':[14,1.25,1]});
    // ISO enter: lined up by its wider, upper part
    expect(positions({2:1}, ['2,13','4,12'])).toEqual({'2,13':[13.75,2.25,1.25], '4,12':[12.75,3.25,1]});
    expect(positions({3:1}, ['5,0','5,1'])).toEqual({'5,0':[0,4.25,1.25], '5,1':[1.25,4.25,1]});
    expect(positions({4:1}, ['5,12','5,13'])).toEqual({'5,12':[12.25,4.25,1.75], '5,13':[14,4.25,1]});
  });

  it('should give QMK the chosen layout, and tell which switches it lacks', function() {
    function qmk(chosen) {
      var shown = $via.simulate(keys, chosen).map(function(k) { return Object.assign({}, k.key, {x:k.x, y:k.y}); });
      var entries = $qmk.layout(shown);
      expect($qmk.duplicates(entries)).toEqual([]);
      return { data: entries.map(function(e) { return e.data; }), missing: $qmk.missing(keys, entries, 'nolayout') };
    }
    expect(qmk({}).missing).toEqual(['4,13','5,1','5,13']);
    var split = qmk({1:1, 2:1, 3:1, 4:1});
    expect(split.missing).toEqual([]);
    expect(split.data.length).toBe(90);
    expect(split.data).toContain({matrix:[4,13], x:14, y:1.25});
    expect(split.data).toContain({matrix:[2,13], x:13.75, y:2.25, w:1.25, h:2});
    expect(split.data).toContain({matrix:[4,12], x:12.75, y:3.25});
  });

  it('should generate a definition', function() {
    var settings = Object.assign({ labels:{1:'Split Backspace', 2:'Enter'}, choices:{2:'ANSI, ISO'}, lighting:'qmk_rgb_matrix' }, ids);
    var result = $via.generate(keys, settings);
    expect(result.problems).toEqual([]);
    var def = JSON.parse($via.toJson(result.definition));
    expect(def.vendorId).toBe('0x1234');
    expect(def.productId).toBe('0xABCD');
    expect(def.matrix).toEqual({rows:7, cols:17});
    expect(def.menus).toEqual(['qmk_rgb_matrix']);
    expect(def.layouts.labels).toEqual(['Layout option 0', 'Split Backspace', ['Enter','ANSI','ISO'], 'Layout option 3', 'Layout option 4']);
    // Nothing is lost from the keymap
    var again = $serial.deserialize(def.layouts.keymap).keys;
    expect(again.length).toBe(keys.length);
    expect($via.simulate(again, {0:1,2:1}).map(function(k) { return [k.x,k.y]; }))
      .toEqual($via.simulate(keys, {0:1,2:1}).map(function(k) { return [k.x,k.y]; }));
  });

  it('should use the matrix property, and drop legends, ghosts & decoration', function() {
    keys = $serial.deserialize([[{matrix:[2,3]},"Q\n\n\n0,0",{g:true},"x",{g:false,d:true},"Title","0,1\n\n\n0,1"]]).keys;
    expect($via.generate(keys, ids).definition.layouts.keymap).toEqual([["2,3\n\n\n0,0",{x:2},"0,1\n\n\n0,1"]]);
  });

  it('should support encoders, with or without a switch', function() {
    keys = $serial.deserialize([["0,0\n\n\n\n\n\n\n\n\ne0","\n\n\n\n\n\n\n\n\ne1"]]).keys;
    var result = $via.generate(keys, ids);
    expect(result.problems).toEqual([]);
    expect($serial.deserialize(result.definition.layouts.keymap).keys.map(function(k) { return k.labels[4]; })).toEqual(['e0','e1']);
  });

  it('should report problems', function() {
    function problems(rows, settings) {
      return $via.generate($serial.deserialize(rows).keys, Object.assign({}, ids, settings)).problems.join('\n');
    }
    expect(problems([["0,0"]], {vendorId:'0xFEED'})).toContain('0xFEED');
    expect(problems([["0,0"]], {vendorId:'xyz'})).toContain('vendor');
    expect(problems([["Q"]])).toContain('no matrix position');
    expect(problems([["0,0","0,0"]])).toContain('shown together: 0,0');
    expect(problems([["0,0\n\n\n0,0","0,0\n\n\n1,0"]])).toContain('shown together');
    expect(problems([["0,0\n\n\n0,0","0,0\n\n\n0,1"]])).toBe('');
    expect(problems([["0,0\n\n\n0,1"]])).toContain('no keys for its first choice');
    expect(problems([["0,0\n\n\n1,0"]])).toContain('without gaps');
    expect(problems([["0,0","3,4"]], {rows:3})).toContain('4 rows and 5 columns');
    expect(problems([["0,0",{c:'#111111'},"0,1",{c:'#222222'},"0,2",{c:'#333333'},"0,3"]])).toContain('3 key colors');
  });

  it('should save the settings with the layout', function() {
    var meta = $serial.defaultMetaData();
    meta.via = { name:'Board', labels:{1:'Enter'}, rows:7 };
    var saved = JSON.parse(JSON.stringify($serial.serialize({meta:meta, keys:keys})));
    expect($serial.deserialize(saved).meta.via).toEqual(meta.via);
  });
});

describe('VIA layout tools', function() {
  var ids = { name:'Board', vendorId:'0x1234', productId:'0x0001' };
  var keys;
  // Ordinary legends, except for the layout options
  beforeEach(function() {
    keys = $serial.deserialize(require('./via-layout.json')).keys;
    keys.forEach(function(key) { key.labels[0] = 'x'; });
  });

  it('should number the default layout, and match up the alternates', function() {
    $via.assignMatrix(keys);
    var result = $via.generate(keys, ids);
    expect(result.problems).toEqual([]);
    expect(result.definition.matrix).toEqual({rows:6, cols:17}); // extra switches fit in it
    function at(group) {
      return $via.simulate(keys, {0:1,1:1,2:1,3:1,4:1}).filter(function(k) { return ($via.option(k.key)||[])[0] === group; })
        .map(function(k) { return $qmk.matrix(k.key).join(); });
    }
    expect(at(0)).toEqual(['0,0','0,2','0,3','0,4','0,5','0,6','0,7','0,8','0,9','0,10','0,11','0,12','0,13']);
    expect(at(1)).toEqual(['1,13','3,13']);
    expect(at(2)).toEqual(['2,13','3,12']);
  });

  it('should reuse the extra switches of an option for its other choices', function() {
    keys = $serial.deserialize([
      ["a",{w:7},"\n\n\n0,0","b"],
      [{y:1,x:1,w:3},"\n\n\n0,1","\n\n\n0,1",{w:3},"\n\n\n0,1"],
      [{y:1,x:1,w:2.25},"\n\n\n0,2",{w:1.25},"\n\n\n0,2",{w:3.5},"\n\n\n0,2"]
    ]).keys;
    $via.assignMatrix(keys);
    function at(choice) {
      return keys.filter(function(k) { return ($via.option(k)||[])[1] === choice; }).map(function(k) { return k.matrix.join(); }).sort();
    }
    expect(at(1).length).toBe(3);
    expect(at(1)).toEqual(at(2));
    expect($via.generate(keys, ids).problems).toEqual([]);
  });

  it('should set options', function() {
    keys = $serial.deserialize([["a","b","c"]]).keys;
    expect($via.nextGroup(keys)).toBe(0);
    $via.setOption([keys[0]], 0, 0);
    expect([$via.nextGroup(keys), $via.nextChoice(keys, 0)]).toEqual([1,1]);
    $via.setOption([keys[1]], 0, 1);
    expect($via.nextChoice(keys, 0)).toBe(2);
    $via.setOption(keys, null);
    expect(keys.some($via.option)).toBe(false);
  });

  it('should remove options but not their keys, and close the gap', function() {
    var count = keys.length;
    $via.removeGroup(keys, 1);
    expect($via.compact(keys)).toEqual({0:0, 2:1, 3:2, 4:3});
    expect($via.groups(keys).map(function(g) { return g.index; })).toEqual([0,1,2,3]);
    [3,2,1,0].forEach(function(g) { $via.removeGroup(keys, g); });
    expect(keys.length).toBe(count);
    expect(keys.some($via.option)).toBe(false);
  });

  it('should tell which keys need their matrix position shown', function() {
    keys = $serial.deserialize([["0,0","Q",{matrix:[0,2]},"W",{matrix:[4,3]},"0,3",{matrix:[0,4]},"0,4",{d:true},"x","\n\n\n\n\n\n\n\n\ne0"]]).keys;
    expect($via.unlabeled(keys).map(function(e) { return e.matrix; })).toEqual([null,[0,2],[4,3]]);
  });

  it('should replace the legends', function() {
    $via.assignMatrix(keys);
    var before = $via.generate(keys, ids).definition;
    $via.replaceLegends(keys);
    var saved = $serial.deserialize(JSON.parse(JSON.stringify($serial.serialize({meta:{}, keys:keys})))).keys;
    expect(saved[0].labels[0]).toBe('0,0');
    expect(saved.some(function(k) { return k.matrix; })).toBe(false);
    expect($via.generate(saved, ids).definition).toEqual(before);
  });
});
