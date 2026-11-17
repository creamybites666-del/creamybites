/*!
 * Creamy Bites Game SDK — protocol v1
 * Drop this file into your game package and load it with a script tag (src="creamy-bites-sdk.js")
 * before your game code. It contains no closing script tag, so it can also be inlined.
 *
 * The SDK talks to the Creamy Bites player (the parent page) with window.postMessage.
 * It validates the parent origin, echoes the session nonce on every message and never
 * touches cookies or storage. It works standalone too (CreamyBites.isEmbedded === false).
 *
 * API
 *   CreamyBites.onInit(fn)       fn({ player, scoreMode, orientation, controls }) once connected
 *   CreamyBites.onPause(fn)      parent asks the game to pause (tab hidden, menu opened…)
 *   CreamyBites.onResume(fn)
 *   CreamyBites.onRestart(fn)    parent asks the game to restart from the beginning
 *   CreamyBites.onInput(fn)      fn({ key: 'up'|'down'|'left'|'right'|'a'|'b', pressed: boolean })
 *   CreamyBites.onScoreAck(fn)   fn({ accepted, personalBest, isNewBest, message })
 *   CreamyBites.submitScore(n, { variant })  report a score (whole number; time games: ms).
 *                                variant = leaderboard id such as a difficulty level ('easy')
 *   CreamyBites.complete(n?)     the run/level is finished
 *   CreamyBites.error(message)   the game hit an unrecoverable error
 */
(function (global) {
  'use strict';
  var VERSION = 1;
  var parentOrigin = null;
  var nonce = null;
  var sessionId = null;
  var ready = false;
  var handlers = { init: [], pause: [], resume: [], restart: [], input: [], scoreAck: [] };
  var isEmbedded = global.parent && global.parent !== global;

  function emit(name, payload) {
    var list = handlers[name] || [];
    for (var i = 0; i < list.length; i++) {
      try {
        list[i](payload);
      } catch (e) {
        if (global.console) console.error('[CreamyBites] handler error', e);
      }
    }
  }

  function post(type, payload) {
    if (!isEmbedded || !parentOrigin || !nonce) return false;
    global.parent.postMessage({ cb: VERSION, type: type, sessionId: sessionId, nonce: nonce, payload: payload || {} }, parentOrigin);
    return true;
  }

  global.addEventListener('message', function (event) {
    if (event.source !== global.parent) return;
    var msg = event.data;
    if (!msg || typeof msg !== 'object' || msg.cb !== VERSION || typeof msg.type !== 'string') return;

    if (msg.type === 'CB_INIT') {
      var p = msg.payload || {};
      // The first CB_INIT pins the parent origin; later ones must come from the same origin.
      if (parentOrigin && event.origin !== parentOrigin) return;
      if (typeof msg.nonce !== 'string' || msg.nonce.length < 16) return;
      var first = !ready || nonce !== msg.nonce;
      parentOrigin = event.origin;
      nonce = msg.nonce;
      sessionId = typeof msg.sessionId === 'string' ? msg.sessionId : null;
      ready = true;
      post('CB_READY', { sdk: 'creamy-bites-sdk', version: VERSION });
      if (first) emit('init', { player: p.player || null, scoreMode: p.scoreMode, orientation: p.orientation, controls: p.controls || [] });
      return;
    }
    if (!ready || event.origin !== parentOrigin || msg.nonce !== nonce) return;
    if (msg.type === 'CB_PAUSE') emit('pause', {});
    else if (msg.type === 'CB_RESUME') emit('resume', {});
    else if (msg.type === 'CB_RESTART') emit('restart', {});
    else if (msg.type === 'CB_INPUT') emit('input', msg.payload || {});
    else if (msg.type === 'CB_SCORE_ACK') emit('scoreAck', msg.payload || {});
  });

  function on(name) {
    return function (fn) {
      if (typeof fn === 'function') handlers[name].push(fn);
    };
  }

  global.CreamyBites = {
    version: VERSION,
    isEmbedded: !!isEmbedded,
    isReady: function () {
      return ready;
    },
    onInit: on('init'),
    onPause: on('pause'),
    onResume: on('resume'),
    onRestart: on('restart'),
    onInput: on('input'),
    onScoreAck: on('scoreAck'),
    submitScore: function (score, options) {
      if (typeof score !== 'number' || !isFinite(score)) return false;
      var payload = { score: Math.round(score) };
      if (options && typeof options.variant === 'string') payload.variant = options.variant.slice(0, 40);
      return post('CB_SCORE_SUBMIT', payload);
    },
    complete: function (score) {
      return post('CB_GAME_COMPLETE', typeof score === 'number' && isFinite(score) ? { score: Math.round(score) } : {});
    },
    error: function (message) {
      return post('CB_GAME_ERROR', { message: String(message || 'Unknown error').slice(0, 300) });
    },
  };
})(window);
