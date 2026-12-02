
(() => {
    'use strict';

    const $ = id => document.getElementById(id);

    const catalog = [
        {
            type: 'gemini',
            name: 'Google Gemini',
            description: 'Google cloud AI',
            group: 'cloud',
            symbol: '✦'
        },
        {
            type: 'openai',
            name: 'OpenAI',
            description: 'OpenAI cloud models',
            group: 'cloud',
            symbol: 'AI'
        },
        {
            type: 'anthropic',
            name: 'Anthropic',
            description: 'Claude cloud models',
            group: 'cloud',
            symbol: 'A'
        },
        {
            type: 'ollama',
            name: 'Ollama',
            description: 'Local AI · Offline capable',
            group: 'local',
            symbol: 'O'
        },
        {
            type: 'custom',
            name: 'Custom Provider',
            description: 'OpenAI-compatible endpoint',
            group: 'local',
            symbol: 'API'
        }
    ];

    const names = Object.fromEntries(
        catalog.map(item => [item.type, item.name])
    );

    const events = new AbortController();

    let bridge = null;
    let providers = [];
    let status = null;
    let editingId = null;
    let busy = false;
    let initialized = false;
    let disposed = false;
    let synchronized = false;
    let statusVersion = 0;
    let refreshVersion = 0;
    let modelOptionsSignature = null;
    let unsubscribeStatus = null;

    // Utilities

    function element(tag, className, text) {
        const node = document.createElement(tag);

        if (className) node.className = className;
        if (text !== undefined) node.textContent = text;

        return node;
    }

    function listen(target, event, callback) {
        target?.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    async function unwrap(request) {
        const result = await request;

        if (!result?.success) {
            const error = new Error(
                result?.error || 'AI operation failed.'
            );

            error.code = result?.code || 'AI_OPERATION_FAILED';
            error.status = result?.status ?? null;
            error.provider = result?.provider ?? null;
            error.model = result?.model ?? null;
            error.retryable = Boolean(result?.retryable);

            throw error;
        }

        return result.data;
    }

    function message(text = '', error = false) {
        const target = $('ai-settings-message');

        target.textContent = text;
        target.dataset.error = String(error);
    }

    function controlMessage(text = '', error = false) {
        const target = $('ai-control-message');

        target.textContent = text;
        target.dataset.error = String(error);
    }

    function describeError(error) {
        let text = error?.message || 'AI operation failed.';

        if (error?.retryable) {
            text += ' You can try again.';
        }

        return text;
    }

    function action(label, callback, disabled = false) {
        const button = element('button', '', label);

        button.type = 'button';
        button.disabled = busy || disabled;

        button.addEventListener('click', callback);

        return button;
    }

    // Authoritative provider state

    function acceptStatus(nextStatus) {
        if (!nextStatus || typeof nextStatus !== 'object') {
            return false;
        }

        if (
            Number.isInteger(status?.revision) &&
            Number.isInteger(nextStatus.revision) &&
            nextStatus.revision < status.revision
        ) {
            return false;
        }

        status = nextStatus;

        return true;
    }

    function getConnectionLabel() {
        if (!synchronized) {
            return {
                text: busy ? 'Loading AI settings...' : 'AI status unavailable',
                state: 'unavailable'
            };
        }

        if (!status?.configured) {
            return {
                text: 'Not configured',
                state: 'unconfigured'
            };
        }

        switch (status.connectionStatus) {
            case 'connected':
                return {
                    text: 'Last connection test passed',
                    state: 'connected'
                };

            case 'failed':
                return {
                    text: 'Last connection test failed',
                    state: 'failed'
                };

            default:
                return {
                    text: 'Configured · Not tested',
                    state: 'untested'
                };
        }
    }

    function updateModelOptions() {
        const select = $('ai-model-select');

        const available = providers.filter(provider => provider.enabled);
        const active = status?.activeProvider;

        const signature = JSON.stringify(
            available.map(provider => [
                provider.id,
                provider.name,
                provider.model
            ])
        );

        if (signature !== modelOptionsSignature) {
            modelOptionsSignature = signature;

            select.replaceChildren(
                new Option('Select AI provider', '')
            );

            for (const provider of available) {
                select.add(new Option(
                    `${provider.name} · ${provider.model}`,
                    provider.id
                ));
            }
        }

        select.value = active?.id || '';

        select.disabled =
            busy ||
            !synchronized ||
            available.length === 0;
    }

    function updateControls() {
        if (disposed) return;

        const configured =
            synchronized && Boolean(status?.configured);

        const active = status?.activeProvider;
        const connection = getConnectionLabel();

        const indicator = $('ai-connection-status');

        indicator.textContent = connection.text;
        indicator.dataset.state = connection.state;

        const toggle = $('auto-analysis-toggle');

        toggle.checked = Boolean(status?.automaticAnalysis);
        toggle.disabled = busy || !configured;

        updateModelOptions();

        $('model-label').textContent = active
            ? `${names[active.provider_type] || active.provider_type} · ${active.model}`
            : '';

        const chat = window.DevOrbitChat;

        // Compatibility with the current chat controller.
        chat?.setConfigured?.(configured && !busy);

        // Richer state for the upcoming chat controller.
        chat?.setProviderState?.({
            configured,
            busy,
            synchronized,
            provider: active || null,
            connectionStatus: status?.connectionStatus || 'untested',
            revision: status?.revision ?? null
        });
    }

    // Provider catalog

    function renderSavedProvider(provider) {
        const card = element('article', 'provider-card');

        const selected = status?.activeProvider?.id === provider.id;

        const title = element(
            'strong',
            '',
            provider.name + (selected ? ' — Selected' : '')
        );

        const details = element(
            'div',
            'provider-details',
            `${provider.model} · ${
                provider.has_api_key ? 'API key saved' : 'No API key'
            }`
        );

        card.dataset.selected = String(selected);

        if (selected) {
            const connection = getConnectionLabel();

            details.textContent += ` · ${connection.text}`;
        }

        const actions = element('div', 'provider-actions');

        actions.append(
            action('Edit', () => openForm(provider)),

            action('Test connection', () => {
                run(async () => {
                    message(`Testing ${provider.name}...`);

                    const result = await unwrap(
                        bridge.testConnection(provider.id)
                    );

                    if (!result?.connected) {
                        throw new Error('Connection test did not succeed.');
                    }

                    message(
                        `${provider.name} · Connection test passed · ${result.latencyMs} ms`
                    );
                });
            }, !provider.enabled),

            action(selected ? 'Selected' : 'Select', () => {
                selectProvider(provider.id);
            }, selected || !provider.enabled),

            action('Remove', () => {
                if (!window.confirm(
                    `Remove ${provider.name} and its saved API key?`
                )) return;

                run(async () => {
                    await unwrap(bridge.removeProvider(provider.id));

                    if (editingId === provider.id) {
                        closeForm();
                    }

                    message('Provider removed.');
                });
            })
        );

        card.append(title, details, actions);

        return card;
    }

    function renderProviders() {
        if (disposed) return;

        const cloudList = $('cloud-provider-list');
        const localList = $('local-provider-list');

        cloudList.replaceChildren();
        localList.replaceChildren();

        for (const item of catalog) {
            const configurations = providers.filter(
                provider => provider.provider_type === item.type
            );

            const card = element('article', 'catalog-provider-card');
            const header = element('div', 'catalog-provider-header');

            const icon = element(
                'div',
                'catalog-provider-icon',
                item.symbol
            );

            icon.setAttribute('aria-hidden', 'true');

            const info = element('div', 'catalog-provider-info');

            const title = element('strong', '', item.name);

            const description = element(
                'div',
                'catalog-provider-description',
                item.description
            );

            const state = element(
                'div',
                'catalog-provider-status',
                configurations.length
                    ? `${configurations.length} saved configuration(s)`
                    : 'Not configured'
            );

            state.classList.toggle(
                'configured',
                configurations.length > 0
            );

            info.append(title, description, state);

            const configure = action(
                configurations.length ? 'Add model' : 'Configure',
                () => openForm(null, item.type)
            );

            header.append(icon, info, configure);
            card.append(header);

            if (configurations.length) {
                const saved = element(
                    'div',
                    'catalog-provider-configurations'
                );

                for (const provider of configurations) {
                    saved.append(renderSavedProvider(provider));
                }

                card.append(saved);
            }

            const target = item.group === 'cloud'
                ? cloudList
                : localList;

            target.append(card);
        }
    }

    // Synchronization and operation locking

    async function refresh() {
        const requestVersion = ++refreshVersion;
        const eventVersion = statusVersion;

        const [nextProviders, nextStatus] = await Promise.all([
            unwrap(bridge.listProviders()),
            unwrap(bridge.getStatus())
        ]);

        if (disposed || requestVersion !== refreshVersion) return;

        if (!Array.isArray(nextProviders)) {
            throw new Error('Invalid provider list received.');
        }

        if (eventVersion !== statusVersion) {
            return refresh();
        }

        providers = nextProviders;

        if (!acceptStatus(nextStatus)) {
            throw new Error('Unable to synchronize provider status.');
        }

        synchronized = true;

        updateControls();
        renderProviders();
    }

    function setBusy(value) {
        busy = Boolean(value);

        const form = $('ai-provider-form');

        for (const field of form.elements) {
            field.disabled = busy;
        }

        $('provider-type').disabled = true;

        const closeButton = $('close-ai-settings');

        closeButton.disabled = busy;

        updateControls();
        renderProviders();
    }

    async function run(callback) {
        if (busy || disposed) return false;

        setBusy(true);

        let success = true;

        try {
            await callback();

        } catch (error) {
            success = false;

            const text = describeError(error);

            message(text, true);
            controlMessage(text, true);

        } finally {
            if (!disposed) {
                try {
                    await refresh();

                } catch (error) {
                    success = false;
                    synchronized = false;

                    const text = describeError(error);

                    message(text, true);
                    controlMessage(text, true);
                }

                if (!disposed) {
                    setBusy(false);
                }
            }
        }

        return success;
    }

    function handleStatusChanged(nextStatus) {
        if (disposed || !acceptStatus(nextStatus)) return;

        statusVersion++;

        updateControls();

        // A running operation will refresh the full
        // provider list before unlocking the controls.
        if (busy) return;

        run(async () => {});
    }

    function selectProvider(id) {
        if (!id || busy || disposed) return;

        return run(async () => {
            controlMessage('Switching AI provider...');

            await unwrap(bridge.selectProvider(id));

            message('Provider selected.');
            controlMessage('');
        });
    }

    // Provider configuration form

    function resetKeyVisibility() {
        const input = $('provider-key');
        const button = $('toggle-provider-key');

        input.type = 'password';
        button.textContent = 'Show';
        button.setAttribute('aria-pressed', 'false');
    }

    function updateFormFields() {
        const type = $('provider-type').value;
        const customUrl = type === 'ollama' || type === 'custom';

        const url = $('provider-url');
        const key = $('provider-key');

        $('provider-url-field').hidden = !customUrl;
        url.required = customUrl;

        if (type === 'ollama' && !url.value) {
            url.value = 'http://localhost:11434/v1';
        }

        const existing = providers.find(
            provider => provider.id === editingId
        );

        const endpointChanged =
            customUrl &&
            existing &&
            url.value.trim().replace(/\/+$/, '') !==
                existing.base_url.replace(/\/+$/, '');

        const requiresKey =
            type !== 'ollama' && type !== 'custom';

        key.required = Boolean(
            (requiresKey && !existing?.has_api_key) ||
            (endpointChanged && existing?.has_api_key)
        );

        $('provider-key-hint').textContent =
            endpointChanged && existing?.has_api_key
                ? 'Enter the API key again when changing the endpoint.'
                : existing?.has_api_key
                    ? 'Leave blank to retain the saved API key.'
                    : requiresKey
                        ? 'API keys are stored using device encryption.'
                        : 'API key is optional for this provider.';
    }

    function openForm(provider = null, type = 'gemini') {
        if (busy || disposed) return;

        editingId = provider?.id || null;

        const selectedType = provider?.provider_type || type;
        const form = $('ai-provider-form');

        form.reset();

        $('provider-form-title').textContent = provider
            ? `Edit ${names[selectedType]}`
            : `Configure ${names[selectedType]}`;

        $('provider-type').value = selectedType;
        $('provider-type').disabled = true;

        $('provider-name').value =
            provider?.name || names[selectedType];

        $('provider-model').value = provider?.model || '';
        $('provider-url').value = provider?.base_url || '';
        $('provider-key').value = '';

        resetKeyVisibility();

        message('');

        form.hidden = false;

        updateFormFields();

        $('provider-name').focus();
    }

    function closeForm() {
        const form = $('ai-provider-form');

        $('provider-key').value = '';

        resetKeyVisibility();

        form.reset();
        form.hidden = true;

        editingId = null;
    }

    function submitProvider(event) {
        event.preventDefault();

        if (busy || disposed) return;

        const form = $('ai-provider-form');

        updateFormFields();

        if (!form.reportValidity()) return;

        const type = $('provider-type').value;
        const id = editingId;

        const config = {
            providerType: type,
            name: $('provider-name').value.trim(),
            model: $('provider-model').value.trim()
        };

        if (type === 'custom' || type === 'ollama') {
            config.baseUrl = $('provider-url').value.trim();
        }

        const key = $('provider-key').value.trim();

        if (key) config.apiKey = key;

        // Never retain the key in the form after submission.
        $('provider-key').value = '';
        resetKeyVisibility();

        run(async () => {
            try {
                if (id) {
                    await unwrap(bridge.updateProvider(id, config));
                } else {
                    await unwrap(bridge.createProvider(config));
                }

                closeForm();

                message(
                    'Provider saved. Test the connection to verify it.'
                );

                controlMessage('');

            } finally {
                delete config.apiKey;
            }
        });
    }

    // Settings dialog

    function openSettings() {
        if (!initialized || disposed) return;

        const dialog = $('ai-settings-dialog');

        if (dialog.open) return;

        message('');
        controlMessage('');

        dialog.showModal();

        if (!busy) {
            run(async () => {});
        }
    }

    function init() {
        if (initialized || disposed) return;

        bridge = window.devorbitAI;

        const required = [
            'ai-connection-status',
            'auto-analysis-toggle',
            'ai-model-select',
            'model-label',
            'cloud-provider-list',
            'local-provider-list',
            'ai-settings-message',
            'ai-control-message',
            'ai-settings-dialog',
            'close-ai-settings',
            'ai-provider-form',
            'provider-form-title',
            'provider-type',
            'provider-name',
            'provider-model',
            'provider-url-field',
            'provider-url',
            'provider-key',
            'provider-key-hint',
            'toggle-provider-key',
            'cancel-provider-form'
        ];

        const missing = required.filter(id => !$(id));

        if (!bridge || missing.length) {
            console.error(
                '[DevOrbit] AI settings unavailable.',
                missing
            );

            const indicator = $('ai-connection-status');

            if (indicator) {
                indicator.textContent = 'AI configuration unavailable';
            }

            window.DevOrbitChat?.setConfigured?.(false);

            return;
        }

        initialized = true;

        const dialog = $('ai-settings-dialog');

        listen($('open-ai-settings'), 'click', openSettings);
        listen($('open-global-settings'), 'click', openSettings);

        listen($('close-ai-settings'), 'click', () => {
            if (!busy) dialog.close();
        });

        listen(dialog, 'cancel', event => {
            if (busy) event.preventDefault();
        });

        listen(dialog, 'close', closeForm);

        listen($('cancel-provider-form'), 'click', () => {
            if (!busy) closeForm();
        });

        listen($('provider-url'), 'input', updateFormFields);

        listen($('toggle-provider-key'), 'click', () => {
            const input = $('provider-key');
            const button = $('toggle-provider-key');

            const visible = input.type === 'password';

            input.type = visible ? 'text' : 'password';
            button.textContent = visible ? 'Hide' : 'Show';

            button.setAttribute(
                'aria-pressed',
                String(visible)
            );
        });

        listen($('ai-provider-form'), 'submit', submitProvider);

        listen($('ai-model-select'), 'change', event => {
            const id = event.target.value;

            if (!id || busy) {
                updateControls();
                return;
            }

            selectProvider(id);
        });

        listen($('auto-analysis-toggle'), 'change', event => {
            const enabled = event.target.checked;

            if (busy || !synchronized) {
                updateControls();
                return;
            }

            run(async () => {
                await unwrap(
                    bridge.setAutomaticAnalysis(enabled)
                );

                controlMessage(
                    enabled
                        ? 'Automatic analysis enabled.'
                        : 'Automatic analysis disabled.'
                );
            });
        });

        unsubscribeStatus = bridge.onStatusChanged(
            handleStatusChanged
        );

        closeForm();

        run(async () => {});
    }

    window.DevOrbitAISettings = Object.freeze({
        init,
        open: openSettings,

        getState: () => ({
            configured: synchronized && Boolean(status?.configured),
            busy,
            synchronized,
            provider: status?.activeProvider
                ? { ...status.activeProvider }
                : null,
            connectionStatus: status?.connectionStatus || 'untested',
            automaticAnalysis: Boolean(status?.automaticAnalysis),
            revision: status?.revision ?? null
        })
    });

    window.addEventListener('pagehide', () => {
        disposed = true;

        events.abort();

        unsubscribeStatus?.();

        if ($('provider-key')) {
            $('provider-key').value = '';
        }
    }, { once: true });
})();
