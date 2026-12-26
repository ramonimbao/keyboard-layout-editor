$serial = require('../serial.js');
$led = require('../led.js');
require('../extensions.js');

describe('RGB matrix generation', function() {
  // 3x2 grid, labelled with matrix positions
  var grid = [["0,0","0,1","0,2"],["1,0","1,1","1,2"]];
  var keys;
  beforeEach(function() { keys = $serial.deserialize(grid).keys; });
  function order(options) {
    return $led.generate(keys, options).map(function(e) { return e.matrix.join(); }).join(' ');
  }

  it('should put pinned keys first, in the order they were pinned', function() {
    $led.pin(keys, [keys[5], keys[1]]);
    expect(order()).toBe('1,2 0,1 0,0 0,2 1,0 1,1');
    $led.pin(keys, [keys[3], keys[5]]); // appends; already-pinned keys don't move
    expect(order()).toBe('1,2 0,1 1,0 0,0 0,2 1,1');
    $led.unpin(keys);
    expect(order()).toBe('0,0 0,1 0,2 1,0 1,1 1,2');
  });

  it('should support start corners and snaking', function() {
    expect(order({snake:true})).toBe('0,0 0,1 0,2 1,2 1,1 1,0');
    expect(order({start:'BR'})).toBe('1,2 1,1 1,0 0,2 0,1 0,0');
    expect(order({start:'BL', snake:true})).toBe('1,0 1,1 1,2 0,2 0,1 0,0');
  });

  it('should scale key centers to the coordinate space', function() {
    var pts = $led.generate(keys).map(function(e) { return [e.x,e.y]; });
    expect(pts).toEqual([[0,0],[112,0],[224,0],[0,64],[112,64],[224,64]]);
    var single = $led.generate([keys[0]])[0];
    expect([single.x, single.y]).toEqual([112,32]);
  });

  it('should account for rotation', function() {
    var key = $serial.deserialize([[{r:90,rx:2,ry:1},"0,0"]]).keys[0];
    var c = $led.center(key);
    expect(c.x).toBeCloseTo(1.5);
    expect(c.y).toBeCloseTo(1.5);
  });

  it('should skip decals and ghosts, and ignore the VIA option legend', function() {
    var kbd = $serial.deserialize([["0,0",{d:true},"x",{g:true},"y",{g:false},"0,1\n\n\n0,1","\n\n\n0,1"]]);
    expect($led.generate(kbd.keys).map(function(e) { return e.matrix; })).toEqual([[0,0],[0,1],null]);
  });

  it('should report duplicate matrix positions', function() {
    keys[1].labels[0] = '0,0';
    expect($led.duplicates($led.generate(keys))).toEqual(['0,0']);
  });

  it('should output valid QMK JSON', function() {
    keys[1].labels = ['Q'];
    var layout = JSON.parse($led.toQmkJson($led.generate(keys))).rgb_matrix.layout;
    expect(layout.length).toBe(6);
    expect(layout[0]).toEqual({matrix:[0,0], x:0, y:0, flags:4});
    expect(layout[1]).toEqual({x:112, y:0, flags:4});
  });

  it('should save the pinned order with the layout', function() {
    $led.pin(keys, [keys[5], keys[1]]);
    var rows = $serial.serialize({meta:{}, keys:keys});
    expect(rows).toEqual([["0,0",{led:1},"0,1","0,2"],["1,0","1,1",{led:0},"1,2"]]);
    keys = $serial.deserialize(rows).keys;
    expect(order()).toBe('1,2 0,1 0,0 0,2 1,0 1,1');
  });
});
