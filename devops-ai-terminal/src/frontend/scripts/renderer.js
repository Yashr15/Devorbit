(() => {
  'use strict';

  if (!window.devopsBridge) {
    console.error(
      'DevOrbit IPC bridge unavailable.'
    );

    return;
  }

  window.DevOrbitChat.init();

  window.DevOrbitAISettings.init();

  console.info(
    'DevOrbit renderer initialized.'
  );
})();