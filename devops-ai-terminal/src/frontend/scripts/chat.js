
(() => {
    'use strict';

    const $ = id => document.getElementById(id);
    const MAX_QUESTION_LENGTH = 2000;
    const REQUEST_WARNING_MS = 45000;

    const requests = new Map();
    const subscriptions = [];
    const events = new AbortController();

    let bridge = null;
    let ui = null;
    let initialized = false;
    let disposed = false;
    let manualRequestId = null;
    let composerObserver = null;

    let providerState = {
        configured: false,
        synchronized: false,
        busy: false,
        provider: null,
        revision: null
    };

    // DOM utilities

    function element(tag, className, text) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (text !== undefined) node.textContent = String(text);
        return node;
    }

    function listen(target, event, callback) {
        target?.addEventListener(event, callback, {
            signal: events.signal
        });
    }

    function action(label, callback) {
        const button = element('button', 'chat-action-button', label);
        button.type = 'button';
        button.addEventListener('click', callback);
        return button;
    }

    function appendMessage(node) {
        ui.clearEmptyState();
        ui.explanationList.append(node);
        ui.scrollToBottom();
    }

    // Composer state

    function canSend() {
        return (
            initialized &&
            !disposed &&
            providerState.configured &&
            providerState.synchronized &&
            !providerState.busy &&
            !manualRequestId
        );
    }

    function updateAvailability() {
        if (!initialized || disposed) return;

        const form = $('ask-form');
        const input = $('ask-input');
        const button = $('ask-send-button');
        const configureButton = $('welcome-configure-ai');

        const pending = Boolean(manualRequestId);
        const question = input.value.trim();

        input.disabled = !canSend();

        button.disabled =
            !canSend() ||
            !question ||
            Array.from(question).length > MAX_QUESTION_LENGTH;

        if (pending) {
            input.placeholder = 'Waiting for AI response...';
        } else if (providerState.busy) {
            input.placeholder = 'Updating AI configuration...';
        } else if (!providerState.synchronized) {
            input.placeholder = 'AI configuration unavailable...';
        } else if (!providerState.configured) {
            input.placeholder = 'Configure an AI provider...';
        } else {
            input.placeholder = 'Ask anything about your project...';
        }

        form.classList.toggle('is-loading', pending);
        form.setAttribute('aria-busy', String(pending));

        button.title = pending ? 'Request in progress' : 'Send message';
        button.setAttribute('aria-label', button.title);

        if (configureButton) {
            configureButton.hidden = providerState.configured;
        }

        const contextToggle = $('chat-include-context');

        if (contextToggle) {
            contextToggle.disabled = !canSend();
        }
    }

    function setProviderState(state) {
        if (!state || typeof state !== 'object') return;

        providerState = {
            configured: Boolean(state.configured),
            synchronized: Boolean(state.synchronized),
            busy: Boolean(state.busy),
            provider: state.provider || null,
            revision: state.revision ?? null
        };

        updateAvailability();
    }

    function setConfigured(value) {
        // Temporary compatibility with the settings controller.
        providerState.configured = Boolean(value);
        updateAvailability();
    }

    function resizeComposer() {
        const input = $('ask-input');

        if (!input || !input.clientWidth) return;

        input.style.height = 'auto';

        const maxHeight =
            parseFloat(getComputedStyle(input).maxHeight) || 160;

        input.style.height =
            `${Math.min(input.scrollHeight, maxHeight)}px`;

        input.style.overflowY =
            input.scrollHeight > maxHeight ? 'auto' : 'hidden';
    }

    // Request metadata

    function getProviderLabel(payload) {
        const provider = payload?.provider || payload?.meta?.provider;
        const model = payload?.model || payload?.meta?.model;

        const names = {
            gemini: 'Google Gemini',
            openai: 'OpenAI',
            anthropic: 'Anthropic',
            ollama: 'Ollama',
            custom: 'Custom provider'
        };

        return [
            names[provider] || provider,
            model
        ].filter(Boolean).join(' · ');
    }

    function getSessionLabel(payload) {
        if (!payload.sessionId) return '';

        return payload.sessionName || 'Terminal';
    }

    function getActiveSession() {
        return window.DevOrbitTerminal?.getActiveSession?.() || null;
    }

    function mergeMetadata(request, payload) {
        for (const key of [
            'sessionId',
            'sessionName',
            'provider',
            'model',
            'configurationId',
            'configurationRevision',
            'startedAt',
            'completedAt',
            'command',
            'exitCode'
        ]) {
            if (payload[key] !== undefined) {
                request.metadata[key] = payload[key];
            }
        }

        if (payload.meta) {
            request.metadata.meta = payload.meta;
        }
    }

    // Message rendering

    function addUserMessage(question, session, includeContext) {
        const wrapper = element('div', 'chat-message user');

        wrapper.append(element('div', 'chat-role', 'You'));

        if (includeContext && session?.id) {
            wrapper.append(element(
                'div',
                'ai-session-label',
                `${session.name} · Terminal context requested`
            ));
        }

        wrapper.append(element('div', 'chat-bubble', question));

        appendMessage(wrapper);
    }

    function addSection(parent, title, content) {
        if (!content) return;

        parent.append(
            element('div', 'section-label', title),
            element('div', 'section-body', content)
        );
    }

    function addList(parent, title, items) {
        if (!Array.isArray(items) || !items.length) return;

        parent.append(element('div', 'section-label', title));

        const list = element('ul', 'checks');

        for (const item of items) {
            if (typeof item === 'string') {
                list.append(element('li', '', item));
            }
        }

        parent.append(list);
    }

    function createFooter(meta, copyText) {
        const footer = element('div', 'response-footer');
        const actions = element('div', 'response-actions');

        if (copyText) {
            actions.append(ui.createCopyButton(copyText, 'Copy response'));
        }

        footer.append(actions);

        const usage = meta?.usage;
        const fields = [
            ['inputTokens', 'Input'],
            ['outputTokens', 'Output'],
            ['totalTokens', 'Total']
        ];

        if (usage && fields.some(([key]) => Number.isFinite(usage[key]))) {
            const usageCard = element('div', 'usage-card');

            for (const [key, label] of fields) {
                const item = element('div', 'usage-item');
                const value = usage[key];

                item.append(
                    element(
                        'span',
                        'usage-value',
                        Number.isFinite(value) ? value.toLocaleString() : '—'
                    ),
                    element('span', 'usage-label', label)
                );

                usageCard.append(item);
            }

            footer.append(usageCard);
        } else {
            footer.append(element(
                'div',
                'usage-unavailable',
                'Token usage unavailable from provider'
            ));
        }

        if (Number.isFinite(meta?.latencyMs)) {
            footer.append(element(
                'div',
                'response-latency',
                `${(meta.latencyMs / 1000).toFixed(1)} s`
            ));
        }

        return footer;
    }

    // Independent request cards

    function createRequest(payload) {
        if (!payload?.requestId) return null;

        const existing = requests.get(payload.requestId);

        if (existing) return existing;

        const automatic = payload.type === 'explanation';

        const card = element(
            automatic ? 'article' : 'div',
            automatic ? 'error-card' : 'chat-message assistant'
        );

        card.dataset.requestId = payload.requestId;
        card.dataset.state = 'pending';

        const header = element('div', 'ai-request-header');
        const body = element('div', 'ai-request-body');
        const controls = element('div', 'ai-request-actions');

        const request = {
            id: payload.requestId,
            type: automatic ? 'explanation' : 'chat',
            metadata: { ...payload },
            state: 'pending',
            card,
            header,
            body,
            controls,
            timer: null,
            cancelling: false
        };

        card.append(header, body, controls);

        requests.set(request.id, request);

        renderHeader(request);
        renderPending(request);
        appendMessage(card);

        request.timer = setTimeout(() => {
            if (request.state !== 'pending' || disposed) return;

            renderPending(request, true);
        }, REQUEST_WARNING_MS);

        return request;
    }

    function renderHeader(request) {
        const metadata = request.metadata;
        const automatic = request.type === 'explanation';

        request.header.replaceChildren();

        request.header.append(element(
            'div',
            automatic ? 'ai-session-label' : 'chat-role',
            automatic ? 'Automatic analysis' : 'DevOrbit AI'
        ));

        const session = getSessionLabel(metadata);

        if (session) {
            request.card.dataset.sessionId = metadata.sessionId;

            request.header.append(element(
                'div',
                'ai-session-label',
                session
            ));
        }

        const provider = getProviderLabel(metadata);

        if (provider) {
            request.header.append(element(
                'div',
                'ai-provider-label',
                provider
            ));
        }

        if (automatic) {
            request.header.append(element(
                'div',
                'cmd-badge',
                `${metadata.command || 'Command'} · Exit ${metadata.exitCode ?? '?'}`
            ));
        }
    }

    function renderPending(request, delayed = false) {
        request.body.replaceChildren();
        request.controls.replaceChildren();

        const status = element(
            'div',
            'chat-status',
            request.cancelling
                ? 'Cancelling request...'
                : delayed
                    ? 'The request is taking longer than expected.'
                    : request.type === 'explanation'
                        ? 'Command failed. Analyzing error...'
                        : 'Waiting for AI response...'
        );

        status.setAttribute('role', 'status');

        request.body.append(status);

        const cancelButton = action(
            request.type === 'explanation'
                ? 'Cancel analysis'
                : 'Stop response',
            () => cancelRequest(request.id)
        );

        cancelButton.disabled = request.cancelling;

        request.controls.append(cancelButton);
    }

    function finishRequest(request, state) {
        if (!request || request.state !== 'pending') return false;

        clearTimeout(request.timer);

        request.timer = null;
        request.state = state;
        request.cancelling = false;

        request.card.dataset.state = state;
        request.body.replaceChildren();
        request.controls.replaceChildren();

        if (manualRequestId === request.id) {
            manualRequestId = null;
        }

        updateAvailability();
        resizeComposer();

        return true;
    }

    // Successful automatic analysis

    function handleExplanation(payload) {
        if (disposed || !payload?.requestId) return;

        const request = requests.get(payload.requestId) ||
            createRequest({ ...payload, type: 'explanation' });

        if (!finishRequest(request, 'completed')) return;

        mergeMetadata(request, payload);
        renderHeader(request);

        addSection(request.body, 'What failed', payload.summary);

        addSection(
            request.body,
            'Probable cause',
            payload.likelyCause || payload.rootCause
        );

        addList(request.body, 'Verified evidence', payload.evidence);

        addList(
            request.body,
            'Suggested checks',
            payload.nextSteps || payload.recommendedChecks
        );

        if (payload.confidence) {
            request.body.append(element(
                'span',
                'confidence',
                `Confidence: ${payload.confidence}`
            ));
        }

        if (payload.evidenceDropped) {
            request.body.append(element(
                'div',
                'ai-validation-note',
                'Unsupported evidence was removed from the AI response.'
            ));
        }

        const copyText = [
            payload.summary,
            payload.likelyCause || payload.rootCause,
            ...(payload.evidence || []),
            ...(payload.nextSteps || payload.recommendedChecks || [])
        ].filter(Boolean).join('\n\n');

        request.body.append(createFooter(payload.meta, copyText));

        ui.scrollToBottom();
    }

    // Successful manual response

    function handleReply(payload) {
        if (disposed || !payload?.requestId) return;

        const request = requests.get(payload.requestId) ||
            createRequest({ ...payload, type: 'chat' });

        if (!finishRequest(request, 'completed')) return;

        mergeMetadata(request, payload);
        renderHeader(request);

        const bubble = element('div', 'chat-bubble');
        const content = element('div', 'chat-content');

        if (typeof payload.answer === 'string' && payload.answer.trim()) {
            ui.renderAssistantContent(content, payload.answer);
        } else {
            content.textContent = 'The provider returned an empty response.';
        }

        bubble.append(content);
        request.body.append(bubble);

        if (payload.incomplete) {
            request.body.append(element(
                'div',
                'ai-validation-note',
                'The provider returned an incomplete answer.'
            ));
        }

        request.body.append(createFooter(payload.meta, payload.answer));

        ui.scrollToBottom();
    }

    // Backend request lifecycle

    function handleStarted(payload) {
        if (disposed || !payload?.requestId) return;

        const request = createRequest(payload);

        if (!request || request.state !== 'pending') return;

        mergeMetadata(request, payload);
        renderHeader(request);
        renderPending(request);
    }

    function handleFailed(payload) {
        if (disposed || !payload?.requestId) return;

        const request = requests.get(payload.requestId) ||
            createRequest(payload);

        if (!finishRequest(request, 'failed')) return;

        mergeMetadata(request, payload);
        renderHeader(request);

        const error = typeof payload.error === 'object'
            ? payload.error
            : { message: payload.error };

        const title = request.type === 'explanation'
            ? 'Automatic analysis failed'
            : 'AI request failed';

        request.body.append(
            element('div', 'ai-request-error-title', title),
            element(
                'div',
                'ai-request-error',
                error?.message || 'The AI provider could not complete the request.'
            )
        );

        if (error?.code) {
            request.body.append(element(
                'div',
                'ai-request-error-code',
                error.code
            ));
        }

        if (request.type === 'explanation') {
            request.body.append(element(
                'div',
                'ai-validation-note',
                'The terminal error was detected, but AI analysis did not complete.'
            ));
        }

        if (error?.retryable) {
            request.body.append(element(
                'div',
                'ai-validation-note',
                'This failure may be temporary. You can try again.'
            ));
        }

        // Restore a manual question without silently
        // submitting it to a potentially different provider.
        if (request.type === 'chat' && request.question) {
            request.controls.append(action('Edit and retry', () => {
                restoreQuestion(request);
            }));
        }

        ui.scrollToBottom();
    }

    function handleCancelled(payload) {
        if (disposed || !payload?.requestId) return;

        const request = requests.get(payload.requestId) ||
            createRequest(payload);

        if (!finishRequest(request, 'cancelled')) return;

        mergeMetadata(request, payload);
        renderHeader(request);

        request.body.append(element(
            'div',
            'chat-status',
            request.type === 'explanation'
                ? 'Automatic analysis cancelled.'
                : 'AI request cancelled.'
        ));

        if (payload.reason) {
            request.body.append(element(
                'div',
                'ai-validation-note',
                payload.reason
            ));
        }

        if (request.type === 'chat' && request.question) {
            request.controls.append(action('Restore question', () => {
                restoreQuestion(request);
            }));
        }

        ui.scrollToBottom();
    }

    async function cancelRequest(id) {
        const request = requests.get(id);

        if (
            !request ||
            request.state !== 'pending' ||
            request.cancelling ||
            disposed
        ) return;

        request.cancelling = true;
        renderPending(request);

        try {
            const response = await bridge.cancel(id);

            if (!response?.success) {
                throw new Error(response?.error || 'Unable to cancel request.');
            }

            if (request.state !== 'pending' || disposed) return;

            if (!response.data?.cancelled) {
                request.cancelling = false;
                renderPending(request, true);

                request.body.append(element(
                    'div',
                    'ai-validation-note',
                    'Cancellation was not confirmed. Waiting for the final request status.'
                ));
            }

            // A confirmed cancellation is finalized only
            // by the backend cancellation event.

        } catch (error) {
            if (request.state !== 'pending' || disposed) return;

            request.cancelling = false;
            renderPending(request);

            request.body.append(element(
                'div',
                'ai-request-error',
                error.message
            ));
        }
    }

    // Manual question submission

    function restoreQuestion(request) {
        if (!canSend()) return;

        const input = $('ask-input');

        if (
            input.value.trim() &&
            !window.confirm('Replace the current draft with this question?')
        ) return;

        input.value = request.question || '';

        const contextToggle = $('chat-include-context');

        if (contextToggle) {
            contextToggle.checked = Boolean(request.includeContext);
        }

        resizeComposer();
        updateAvailability();
        input.focus();
    }

    function submitQuestion(event) {
        event.preventDefault();

        if (!canSend()) return;

        const input = $('ask-input');
        const question = input.value.trim();

        if (
            !question ||
            Array.from(question).length > MAX_QUESTION_LENGTH
        ) return;

        const session = getActiveSession();

        // Terminal context is included only when requested.
        const includeContext = Boolean(
            session?.id && $('chat-include-context')?.checked
        );

        const requestId = crypto.randomUUID();

        addUserMessage(question, session, includeContext);

        manualRequestId = requestId;

        const request = createRequest({
            requestId,
            type: 'chat',
            sessionId: session?.id || null,
            sessionName: session?.name || null
        });

        request.question = question;
        request.includeContext = includeContext;

        input.value = '';

        resizeComposer();
        updateAvailability();

        try {
            bridge.ask(question, {
                requestId,
                sessionId: session?.id || null,
                includeContext
            });

        } catch (error) {
            handleFailed({
                requestId,
                type: 'chat',
                error: {
                    message: error.message || 'Unable to send the request.',
                    code: 'REQUEST_SEND_FAILED'
                }
            });
        }
    }

    // Initialization

    function init() {
        if (initialized || disposed) return;

        bridge = window.devorbitAssistant;
        ui = window.DevOrbitUI;

        const form = $('ask-form');
        const input = $('ask-input');
        const button = $('ask-send-button');

        const requiredMethods = [
            'ask',
            'cancel',
            'onRequestStarted',
            'onRequestFailed',
            'onRequestCancelled',
            'onExplanation',
            'onReply'
        ];

        if (
            !bridge ||
            !ui?.explanationList ||
            !form ||
            !input ||
            !button ||
            requiredMethods.some(name => typeof bridge[name] !== 'function')
        ) {
            console.error('[DevOrbit] Chat controller dependencies unavailable.');
            return;
        }

        initialized = true;

        subscriptions.push(
            bridge.onRequestStarted(handleStarted),
            bridge.onRequestFailed(handleFailed),
            bridge.onRequestCancelled(handleCancelled),
            bridge.onExplanation(handleExplanation),
            bridge.onReply(handleReply)
        );

        listen($('welcome-configure-ai'), 'click', () => {
            window.DevOrbitAISettings?.open();
        });

        listen(form, 'submit', submitQuestion);

        listen(input, 'input', () => {
            resizeComposer();
            updateAvailability();
        });

        listen(input, 'keydown', event => {
            if (
                event.key !== 'Enter' ||
                event.shiftKey ||
                event.isComposing ||
                event.keyCode === 229
            ) return;

            event.preventDefault();

            if (!button.disabled) {
                form.requestSubmit();
            }
        });

        let previousWidth = -1;

        composerObserver = new ResizeObserver(() => {
            const width = input.clientWidth;

            if (width > 0 && width !== previousWidth) {
                previousWidth = width;
                resizeComposer();
            }
        });

        composerObserver.observe(input);

        listen(window, 'resize', resizeComposer);

        const currentState = window.DevOrbitAISettings?.getState?.();

        if (currentState) {
            setProviderState(currentState);
        }

        updateAvailability();
        resizeComposer();
    }

    // Cleanup

    window.addEventListener('pagehide', () => {
        disposed = true;

        events.abort();
        composerObserver?.disconnect();

        for (const unsubscribe of subscriptions) {
            unsubscribe();
        }

        for (const request of requests.values()) {
            clearTimeout(request.timer);
        }

        requests.clear();
        manualRequestId = null;

    }, { once: true });

    window.DevOrbitChat = Object.freeze({
        init,
        setConfigured,
        setProviderState
    });
})();
