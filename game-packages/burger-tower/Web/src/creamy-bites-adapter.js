/*
 * Creamy Bites integration for Burger Tower (protocol v1).
 * - Reports each finished run to Creamy Bites with its level (easy / medium / hard), so every
 *   level has its own leaderboard.
 * - Follows the platform's pause / resume / restart requests.
 * Works unchanged when the game is opened on its own (CreamyBites.isEmbedded === false).
 */
(function () {
  if (!window.CreamyBites || !window.BurgerTower) return;
  var CB = window.CreamyBites;
  var BT = window.BurgerTower;
  var pausedByPlatform = false;

  CB.onPause(function () {
    if (BT.state === 'playing') {
      BT.pause();
      pausedByPlatform = true;
    }
  });
  CB.onResume(function () {
    // Only resume what the platform paused; a player-opened pause menu stays open.
    if (pausedByPlatform && BT.state === 'paused') BT.resume();
    pausedByPlatform = false;
  });
  CB.onRestart(function () {
    pausedByPlatform = false;
    BT.restart();
  });

  window.addEventListener('burgertower:finish', function (e) {
    var d = e.detail || {};
    if (typeof d.score !== 'number') return;
    CB.submitScore(d.score, { variant: d.level });
    CB.complete(d.score);
  });
})();
