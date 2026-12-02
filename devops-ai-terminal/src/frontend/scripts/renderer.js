
(() => {
    'use strict';

    function initializeController(name, controller, dependencies) {
        const missing = dependencies
            .filter(([, value]) => !value)
            .map(([label]) => label);

        if (missing.length) {
            console.error(
                `[DevOrbit] ${name} unavailable: ${missing.join(', ')}`
            );
            return;
        }

        if (typeof controller?.init !== 'function') {
            console.error(`[DevOrbit] ${name} controller unavailable.`);
            return;
        }

        try {
            controller.init();
        } catch (error) {
            console.error(
                `[DevOrbit] ${name} initialization failed.`,
                error
            );
        }
    }

    initializeController('Chat', window.DevOrbitChat, [
        ['Assistant bridge', window.devorbitAssistant],
        ['Formatting utilities', window.DevOrbitUI]
    ]);

    initializeController('AI settings', window.DevOrbitAISettings, [
        ['AI configuration bridge', window.devorbitAI]
    ]);
})();
