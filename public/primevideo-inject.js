(function () {
  // Prevent double injection
  if (window.__liftedSyncPrimeVideoInjected) return;
  window.__liftedSyncPrimeVideoInjected = true;

  function getStartFiber() {
    var root = document.querySelector('#dv-web-player');
    if (root) {
      if (
        root._reactRootContainer &&
        root._reactRootContainer._internalRoot &&
        root._reactRootContainer._internalRoot.current
      ) {
        return root._reactRootContainer._internalRoot.current;
      }
      var containerKey = Object.keys(root).find(function (k) {
        return k.startsWith('__reactContainer');
      });
      if (containerKey && root[containerKey]) {
        return root[containerKey];
      }
    }

    var playerEl = document.querySelector('.atvwebplayersdk-player-container, #dv-web-player *');
    if (playerEl) {
      var fiberKey = Object.keys(playerEl).find(function (k) {
        return k.startsWith('__reactInternalInstance') || k.startsWith('__reactFiber');
      });
      if (fiberKey && playerEl[fiberKey]) {
        var f = playerEl[fiberKey];
        while (f.return) f = f.return;
        return f;
      }
    }

    return null;
  }

  function getPrimeWebPlayer() {
    try {
      var start = getStartFiber();
      if (!start) return null;

      var stack = [start];
      for (var i = 0; stack.length > 0 && i < 60; i++) {
        var cur = stack.pop();
        var ctx = cur.memoizedProps && cur.memoizedProps.context;
        var wp = ctx && ctx.config && ctx.config.webPlayer;
        if (
          wp &&
          !wp.isPlayerDestroyed &&
          typeof wp.play === 'function' &&
          typeof wp.pause === 'function' &&
          typeof wp.seek === 'function'
        ) {
          return wp;
        }
        if (cur.sibling) stack.push(cur.sibling);
        if (cur.child) stack.push(cur.child);
      }
      return null;
    } catch (e) {
      console.error('[LiftedSync] Failed to get Prime Video webPlayer:', e);
      return null;
    }
  }

  // Create play control
  var playElem = document.createElement('div');
  playElem.id = 'liftedSync-pv-play';
  playElem.style.display = 'none';
  playElem.addEventListener('click', function () {
    try {
      var wp = getPrimeWebPlayer();
      if (wp) {
        Promise.resolve(wp.play()).catch(function (e) {
          if (e && e.name === 'NotAllowedError') {
            window.dispatchEvent(new CustomEvent('liftedSync-pv-autoplay-blocked'));
          }
          console.warn('[LiftedSync] Prime Video play rejected:', e);
        });
        console.log('[LiftedSync] Prime Video play command executed');
      } else {
        console.warn('[LiftedSync] Prime Video play failed: no webPlayer found');
      }
    } catch (e) {
      console.error('[LiftedSync] Prime Video play failed:', e);
    }
  });

  // Create pause control
  var pauseElem = document.createElement('div');
  pauseElem.id = 'liftedSync-pv-pause';
  pauseElem.style.display = 'none';
  pauseElem.addEventListener('click', function () {
    try {
      var wp = getPrimeWebPlayer();
      if (wp) {
        wp.pause();
        console.log('[LiftedSync] Prime Video pause command executed');
      } else {
        console.warn('[LiftedSync] Prime Video pause failed: no webPlayer found');
      }
    } catch (e) {
      console.error('[LiftedSync] Prime Video pause failed:', e);
    }
  });

  // Create seek control (Prime Video webPlayer.seek takes milliseconds)
  var seekElem = document.createElement('div');
  seekElem.id = 'liftedSync-pv-seek';
  seekElem.style.display = 'none';
  seekElem.addEventListener('click', function () {
    try {
      var timeMs = Number(seekElem.getAttribute('data-time'));
      var wp = getPrimeWebPlayer();
      if (wp && !isNaN(timeMs)) {
        wp.seek(timeMs);
        console.log('[LiftedSync] Prime Video seek command executed to:', timeMs, 'ms');
      } else {
        console.warn('[LiftedSync] Prime Video seek failed: no webPlayer or invalid time');
      }
    } catch (e) {
      console.error('[LiftedSync] Prime Video seek failed:', e);
    }
  });

  document.body.appendChild(playElem);
  document.body.appendChild(pauseElem);
  document.body.appendChild(seekElem);

  console.log('[LiftedSync] Prime Video control elements injected successfully');
})();
