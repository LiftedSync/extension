(function () {
  // Prevent double injection
  if (window.__liftedSyncCrunchyrollInjected) return;
  window.__liftedSyncCrunchyrollInjected = true;

  function getBitmovinPlayer() {
    try {
      var container = document.querySelector('.bitmovinplayer-container');
      var player = container && container.player;
      if (
        player &&
        typeof player.play === 'function' &&
        typeof player.pause === 'function' &&
        typeof player.seek === 'function'
      ) {
        return player;
      }
      return null;
    } catch (e) {
      console.error('[LiftedSync] Failed to get Bitmovin player:', e);
      return null;
    }
  }

  // Create play control
  var playElem = document.createElement('div');
  playElem.id = 'liftedSync-cr-play';
  playElem.style.display = 'none';
  playElem.addEventListener('click', function () {
    try {
      var player = getBitmovinPlayer();
      if (player) {
        Promise.resolve(player.play()).catch(function (e) {
          if (e && e.name === 'NotAllowedError') {
            window.dispatchEvent(new CustomEvent('liftedSync-cr-autoplay-blocked'));
          }
          console.warn('[LiftedSync] Bitmovin play rejected:', e);
        });
        console.log('[LiftedSync] Bitmovin play command executed');
      } else {
        console.warn('[LiftedSync] Bitmovin play failed: no player found');
      }
    } catch (e) {
      console.error('[LiftedSync] Bitmovin play failed:', e);
    }
  });

  // Create pause control
  var pauseElem = document.createElement('div');
  pauseElem.id = 'liftedSync-cr-pause';
  pauseElem.style.display = 'none';
  pauseElem.addEventListener('click', function () {
    try {
      var player = getBitmovinPlayer();
      if (player) {
        player.pause();
        console.log('[LiftedSync] Bitmovin pause command executed');
      } else {
        console.warn('[LiftedSync] Bitmovin pause failed: no player found');
      }
    } catch (e) {
      console.error('[LiftedSync] Bitmovin pause failed:', e);
    }
  });

  // Create seek control (Bitmovin seek takes seconds)
  var seekElem = document.createElement('div');
  seekElem.id = 'liftedSync-cr-seek';
  seekElem.style.display = 'none';
  seekElem.addEventListener('click', function () {
    try {
      var timeSeconds = Number(seekElem.getAttribute('data-time'));
      var player = getBitmovinPlayer();
      if (player && !isNaN(timeSeconds)) {
        player.seek(timeSeconds);
        console.log('[LiftedSync] Bitmovin seek command executed to:', timeSeconds, 's');
      } else {
        console.warn('[LiftedSync] Bitmovin seek failed: no player or invalid time');
      }
    } catch (e) {
      console.error('[LiftedSync] Bitmovin seek failed:', e);
    }
  });

  document.body.appendChild(playElem);
  document.body.appendChild(pauseElem);
  document.body.appendChild(seekElem);

  console.log('[LiftedSync] Crunchyroll control elements injected successfully');
})();
