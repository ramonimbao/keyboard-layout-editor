$serial = require('../serial.js');
$qmk = require('../qmk.js');
require('../extensions.js');

describe('RGB matrix generation', function() {
  // 3x2 grid, labelled with matrix positions
  var grid = [["0,0","0,1","0,2"],["1,0","1,1","1,2"]];
  var keys;
  beforeEach(function() { keys = $serial.deserialize(grid).keys; });
  function order(options) {
    return $qmk.generate(keys, options).map(function(e) { return e.matrix.join(); }).join(' ');
  }

  it('should put keys at their LED index, and number the rest around them', function() {
    $qmk.assignLeds([keys[5], keys[1]], 0);
    expect(order()).toBe('1,2 0,1 0,0 0,2 1,0 1,1');
    $qmk.assignLeds([keys[1]], 3);
    expect(order()).toBe('1,2 0,0 0,2 0,1 1,0 1,1');
    $qmk.assignLeds(keys, null);
    expect(order()).toBe('0,0 0,1 0,2 1,0 1,1 1,2');
  });

  it('should still include every key if an LED index is taken or too high', function() {
    keys[4].led = keys[2].led = 1;
    keys[0].led = 50;
    var entries = $qmk.generate(keys);
    expect(order()).toBe('0,1 0,2 1,1 1,0 1,2 0,0');
    expect(entries.map(function(e) { return e.led; })).toEqual([null,1,1,null,null,50]);
  });

  it('should support start corners and snaking', function() {
    expect(order({snake:true})).toBe('0,0 0,1 0,2 1,2 1,1 1,0');
    expect(order({start:'BR'})).toBe('1,2 1,1 1,0 0,2 0,1 0,0');
    expect(order({start:'BL', snake:true})).toBe('1,0 1,1 1,2 0,2 0,1 0,0');
  });

  it('should scale key centers to the coordinate space', function() {
    var pts = $qmk.generate(keys).map(function(e) { return [e.x,e.y]; });
    expect(pts).toEqual([[0,0],[112,0],[224,0],[0,64],[112,64],[224,64]]);
    var single = $qmk.generate([keys[0]])[0];
    expect([single.x, single.y]).toEqual([112,32]);
  });

  it('should account for rotation', function() {
    var key = $serial.deserialize([[{r:90,rx:2,ry:1},"0,0"]]).keys[0];
    var c = $qmk.center(key);
    expect(c.x).toBeCloseTo(1.5);
    expect(c.y).toBeCloseTo(1.5);
  });

  it('should skip decals and ghosts, and ignore the VIA option legend', function() {
    var kbd = $serial.deserialize([["0,0",{d:true},"x",{g:true},"y",{g:false},"0,1\n\n\n0,1","\n\n\n0,1"]]);
    expect($qmk.generate(kbd.keys).map(function(e) { return e.matrix; })).toEqual([[0,0],[0,1],null]);
  });

  it('should report duplicate matrix positions', function() {
    keys[1].labels[0] = '0,0';
    expect($qmk.duplicates($qmk.generate(keys))).toEqual(['0,0']);
  });

  it('should output valid QMK JSON', function() {
    keys[1].labels = ['Q'];
    var layout = JSON.parse($qmk.rgbJson($qmk.generate(keys))).rgb_matrix.layout;
    expect(layout.length).toBe(6);
    expect(layout[0]).toEqual({matrix:[0,0], x:0, y:0, flags:4});
    expect(layout[1]).toEqual({x:112, y:0, flags:4});
  });

  it('should save the LED indexes with the layout', function() {
    $qmk.assignLeds([keys[5], keys[1]], 0);
    var rows = $serial.serialize({meta:{}, keys:keys});
    expect(rows).toEqual([["0,0",{led:1},"0,1","0,2"],["1,0","1,1",{led:0},"1,2"]]);
    keys = $serial.deserialize(rows).keys;
    expect(order()).toBe('1,2 0,1 0,0 0,2 1,0 1,1');
  });
});

describe('QMK layouts', function() {
  // A real board: one physical row spans matrix rows 2 & 3, and the right half of the
  // split backspace is wired to 4,13.  Each row is [y, [[row, col, x, w], ...]].
  function run(row, col, xs) { return xs.map(function(x,i) { return [row, col+i, x]; }); }
  function range(from, count) { var r = []; for(var i = 0; i < count; ++i) { r.push(from+i); } return r; }
  var nav = [15.25,16.25,17.25];
  var board = [
    [0, run(0,0,[0,1.25,2.25,3.25,4.25,5.5,6.5,7.5,8.5,9.75,10.75,11.75,12.75,14].concat(nav))],
    [1.25, run(1,0,range(0,14)).concat([[4,13,14]], run(1,14,nav))],
    [2.25, [[2,0,0,1.5]].concat(run(2,1,range(1.5,12)), [[2,13,13.5,1.5]], run(3,14,nav))],
    [3.25, [[4,0,0,1.75]].concat(run(4,1,range(1.75,11)), [[4,12,12.75,2.25]])],
    [4.25, [[5,0,0,1.25]].concat(run(5,1,range(1.25,11)), [[5,12,12.25,1.75],[5,13,14],[5,15,16.25]])],
    [5.25, [[6,0,0,1.5],[6,1,1.5],[6,2,2.5,1.5],[6,6,4,7],[6,11,11,1.5],[6,12,12.5],[6,13,13.5,1.5]].concat(run(6,14,nav))]
  ];
  var layout = [];
  board.forEach(function(row) {
    row[1].forEach(function(k) {
      var key = {matrix:[k[0],k[1]], x:k[2], y:row[0]};
      if(k[3]) { key.w = k[3]; }
      layout.push(key);
    });
  });

  function roundTrip(keys) {
    var rows = JSON.parse(JSON.stringify($serial.serialize({meta:{}, keys:keys})));
    return $serial.deserialize(rows).keys;
  }
  function exported(keys) {
    return JSON.parse($qmk.layoutJson($qmk.layout(keys), 'LAYOUT')).layouts.LAYOUT.layout;
  }

  it('should import, save & export without changes', function() {
    var keys = $qmk.importKeys(JSON.stringify({layouts:{LAYOUT:{layout:layout}}}));
    expect(keys.length).toBe(90);
    expect(exported(roundTrip(keys))).toEqual(layout);
  });

  it('should import an incomplete fragment', function() {
    var text = '"layouts": {\n "LAYOUT": {\n "layout": [\n {"matrix": [0,10], "x":10.75, "y": 0, "label":"]"}\n ]\n }\n';
    var key = $qmk.importKeys(text)[0];
    expect([key.x, key.matrix, key.labels[0]]).toEqual([10.75, [0,10], ']']);
    expect(function() { $qmk.importKeys('{}'); }).toThrow();
    expect(function() { $qmk.importKeys('"layout": [{"x":0'); }).toThrow();
  });

  it('should skip an earlier rgb_matrix layout when importing', function() {
    var text = JSON.stringify({rgb_matrix:{layout:[{x:9,y:9}]}, layouts:{LAYOUT:{layout:[{matrix:[0,0],x:0,y:0}]}}});
    expect($qmk.importKeys(text)[0].x).toBe(0);
  });

  it('should be able to recreate the irregular matrix by assigning rows', function() {
    var keys = $qmk.importKeys(JSON.stringify({layout:layout}));
    keys.forEach(function(key) { delete key.matrix; });
    function select(y, x1, x2) {
      return keys.filter(function(k) { return k.y === y && k.x >= x1 && k.x <= x2; }).reverse();
    }
    $qmk.assignAll(keys);
    $qmk.assignRow(select(1.25,14,14), 4, 13);
    $qmk.assignRow(select(1.25,15,18), 1, 14);
    $qmk.assignRow(select(2.25,15,18), 3, 14);
    $qmk.assignRow(select(3.25,0,18), 4, 0);
    $qmk.assignRow(select(4.25,0,15), 5, 0);
    $qmk.assignRow(select(4.25,16,18), 5, 15);
    $qmk.assignRow(select(5.25,0,3), 6, 0);
    $qmk.assignRow(select(5.25,4,4), 6, 6);
    $qmk.assignRow(select(5.25,11,18), 6, 11);
    expect(exported(keys)).toEqual(layout);
  });

  it('should keep the current row or column when only the other is given', function() {
    var keys = $serial.deserialize([[{matrix:[3,2]},"",{matrix:[3,5]},"","0,7","Q"]]).keys;
    $qmk.assignRow(keys, 4, null);
    expect(keys.map($qmk.matrix)).toEqual([[4,2],[4,5],[4,7],null]);
    $qmk.assignRow(keys.slice(0,2), null, 0);
    expect(keys.map($qmk.matrix)).toEqual([[4,0],[4,1],[4,7],null]);
  });

  it('should exclude keys from the layout & the RGB matrix separately', function() {
    var keys = $serial.deserialize([["0,0",{nolayout:true},"0,1",{noled:true},"0,2"]]).keys;
    keys = roundTrip(keys);
    expect(exported(keys).map(function(k) { return k.matrix; })).toEqual([[0,0],[0,2]]);
    expect($qmk.generate(keys).map(function(e) { return e.matrix; })).toEqual([[0,0],[0,1]]);
    $qmk.assignAll(keys);
    expect(keys.map($qmk.matrix)).toEqual([[0,0],[0,1],[0,1]]); // the excluded one isn't counted
    $qmk.assignRow([keys[1]], 5, 6); // but it can still be wired, for VIA
    expect(keys[1].matrix).toEqual([5,6]);
  });

  it('should prefer the matrix property over legends', function() {
    var keys = $serial.deserialize([[{matrix:[4,13]},"0,1","0,2"]]).keys;
    expect(keys.map($qmk.matrix)).toEqual([[4,13],[0,2]]);
  });

  it('should move to the origin, and export sizes & rotation', function() {
    var keys = $serial.deserialize([[{x:1,y:1,h:2},"0,0"],[{r:15,rx:3,ry:2,w:1.5},"0,1"]]).keys;
    expect(exported(keys)).toEqual([
      {matrix:[0,0], x:0, y:0, h:2},
      {matrix:[0,1], x:2, y:1, w:1.5, r:15, rx:2, ry:1}
    ]);
  });
});
