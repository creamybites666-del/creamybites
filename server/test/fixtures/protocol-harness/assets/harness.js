(function () {
  var points = 0;
  var $ = function (id) {
    return document.getElementById(id);
  };
  var render = function () {
    $('points').textContent = String(points);
  };
  CreamyBites.onInit(function (info) {
    $('status').textContent = 'Connected as ' + (info.player ? info.player.nickname : 'guest') + ' (' + info.scoreMode + ')';
  });
  CreamyBites.onPause(function () {
    $('last').textContent = 'Paused';
  });
  CreamyBites.onResume(function () {
    $('last').textContent = 'Resumed';
  });
  CreamyBites.onRestart(function () {
    points = 0;
    render();
    $('last').textContent = 'Restarted';
  });
  CreamyBites.onInput(function (e) {
    $('last').textContent = 'Input ' + e.key + ' ' + (e.pressed ? 'down' : 'up');
  });
  CreamyBites.onScoreAck(function (ack) {
    $('last').textContent = ack.accepted ? 'Score saved' + (ack.isNewBest ? ' (new best!)' : '') : 'Score not saved: ' + ack.message;
  });
  $('add').addEventListener('click', function () {
    points += 10;
    render();
  });
  $('submit').addEventListener('click', function () {
    CreamyBites.submitScore(points);
  });
  $('complete').addEventListener('click', function () {
    CreamyBites.complete(points);
  });
})();
