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
