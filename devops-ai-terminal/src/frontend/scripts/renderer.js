
(() => {
    'use strict';

    function initializeController(
        name,
        controller,
        dependencies = []
    ) {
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
            console.error(
                `[DevOrbit] ${name} controller unavailable.`
            );

            return;
        }

        try {
            const result = controller.init();

            if (result?.catch) {
                result.catch(error => {
                    console.error(
                        `[DevOrbit] ${name} initialization failed.`,
                        error
                    );
                });
            }

        } catch (error) {
            console.error(
                `[DevOrbit] ${name} initialization failed.`,
                error
            );
        }
    }

    // Initialize application navigation.

    initializeController(
        'View manager',
        window.DevOrbitViewManager,
        [
            [
                'Terminal controller',
                window.DevOrbitTerminal
            ],
            [
                'Workspace layout',
                window.DevOrbitWorkspaceLayout
            ]
        ]
    );

    // Initialize the AI assistant.

    initializeController(
        'Chat',
        window.DevOrbitChat,
        [
            [
                'Assistant bridge',
                window.devorbitAssistant
            ],
            [
                'Formatting utilities',
                window.DevOrbitUI
            ]
        ]
    );

    // Initialize provider configuration.

    initializeController(
        'AI settings',
        window.DevOrbitAISettings,
        [
            [
                'AI configuration bridge',
                window.devorbitAI
            ]
        ]
    );

})();
