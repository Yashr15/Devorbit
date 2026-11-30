(() => {
  'use strict';

  // ==========================================
  // 1. CHAT STATE
  // ==========================================

  let configured = false;
  let pending = false;

  // ==========================================
  // 2. SHARED UI UTILITIES
  // ==========================================

  const {
    explanationList,
    clearEmptyState,
    addText,
    scrollToBottom,
    createCopyButton,
    renderAssistantContent
  } = window.DevOrbitUI;

  // ==========================================
  // 3. COMPOSER AVAILABILITY
  // ==========================================

  function updateAvailability() {
    const form = document.getElementById('ask-form');
    const input = document.getElementById('ask-input');
    const button = document.getElementById('ask-send-button');

    const configureButton =
      document.getElementById('welcome-configure-ai');

    const hasMessage =
      Boolean(input.value.trim());

    input.disabled = !configured || pending;

    button.disabled =
      !configured ||
      pending ||
      !hasMessage ||
      input.value.length > 2000;

    input.placeholder = pending
      ? 'Waiting for AI response...'
      : configured
        ? 'Ask anything about your project...'
        : 'Configure an AI provider...';

    form.classList.toggle(
      'is-loading',
      pending
    );

    form.setAttribute(
      'aria-busy',
      String(pending)
    );

    button.setAttribute(
      'aria-label',
      pending
        ? 'Waiting for response'
        : 'Send message'
    );

    button.title = pending
      ? 'Waiting for response'
      : 'Send message';

    if (configureButton) {
      configureButton.hidden = configured;
    }
  }

  // ==========================================
  // 4. AUTOMATIC COMPOSER RESIZING
  // ==========================================

  function resizeComposer() {
    const input = document.getElementById('ask-input');

    if (!input || !input.clientWidth) return;

    input.style.height = 'auto';

    const maxHeight = parseFloat(
      getComputedStyle(input).maxHeight
    ) || 160;

    const height = Math.min(
      input.scrollHeight,
      maxHeight
    );

    input.style.height = `${height}px`;

    input.style.overflowY =
      input.scrollHeight > maxHeight
        ? 'auto'
        : 'hidden';
  }

  // ==========================================
  // 5. AI CONFIGURATION STATE
  // ==========================================

  function setConfigured(value) {
    configured = Boolean(value);

    updateAvailability();
  }

  // ==========================================
  // 6. INITIALIZATION
  // ==========================================

  function init() {

    const askForm =
      document.getElementById('ask-form');

    const askInput =
      document.getElementById('ask-input');

    const askButton =
      document.getElementById('ask-send-button');

    const configureButton =
      document.getElementById('welcome-configure-ai');

    // ==========================================
    // 7. AUTOMATIC ERROR EXPLANATIONS
    // ==========================================

    window.devopsBridge.onErrorExplanation((exp) => {

      clearEmptyState();

      const card = document.createElement('article');

      card.className = 'error-card';

      // Identify the terminal that generated the error.

      if (exp.sessionId) {

        card.dataset.sessionId = exp.sessionId;

        addText(
          card,
          'div',
          'ai-session-label',
          `>_ ${exp.sessionName || 'Terminal'} · Automatic analysis`
        );

      }

      addText(
        card,
        'div',
        'cmd-badge',
        `${exp.command || 'Command'} (Exit ${exp.exitCode ?? '?'})`
      );

      addText(
        card,
        'div',
        'section-label',
        'What Failed'
      );

      addText(
        card,
        'div',
        'section-body',
        exp.summary || 'The command failed.'
      );

      addText(
        card,
        'div',
        'section-label',
        'Probable Cause'
      );

      addText(
        card,
        'div',
        'section-body',
        exp.likelyCause ||
        exp.rootCause ||
        'No cause available.'
      );

      // Evidence returned by the AI provider.

      if (
        Array.isArray(exp.evidence) &&
        exp.evidence.length > 0
      ) {

        addText(
          card,
          'div',
          'section-label',
          'Evidence'
        );

        const evidenceList =
          document.createElement('ul');

        evidenceList.className = 'checks';

        exp.evidence.forEach((item) => {

          addText(
            evidenceList,
            'li',
            '',
            item
          );

        });

        card.appendChild(evidenceList);
      }

      // Suggested diagnostic checks.

      addText(
        card,
        'div',
        'section-label',
        'Suggested Checks'
      );

      const checks = document.createElement('ul');

      checks.className = 'checks';

      const steps =
        exp.nextSteps ||
        exp.recommendedChecks ||
        [];

      if (Array.isArray(steps)) {

        steps.forEach((step) => {

          addText(
            checks,
            'li',
            '',
            step
          );

        });
      }

      card.appendChild(checks);

      // Confidence indicator.

      if (exp.confidence) {

        addText(
          card,
          'span',
          'confidence',
          `Confidence: ${exp.confidence}`
        );

      }

      explanationList.appendChild(card);

      scrollToBottom();

    });

    // ==========================================
    // 8. CHAT MESSAGE RENDERING
    // ==========================================

    function addChatMessage(
      role,
      message,
      meta = null,
      session = null
    ) {

      clearEmptyState();

      const wrapper =
        document.createElement('div');

      wrapper.className =
        `chat-message ${role}`;

      addText(
        wrapper,
        'div',
        'chat-role',
        role === 'user'
          ? 'You'
          : 'DevOrbit AI'
      );

      // Display the terminal associated with this request.

      if (role === 'assistant' && session?.id) {

        wrapper.dataset.sessionId = session.id;

        addText(
          wrapper,
          'div',
          'ai-session-label',
          `>_ ${session.name || 'Terminal'} · Chat request`
        );

      }

      const bubble =
        document.createElement('div');

      bubble.className = 'chat-bubble';

      // Safely render assistant responses.

      if (role === 'assistant') {

        const content =
          document.createElement('div');

        content.className = 'chat-content';

        renderAssistantContent(
          content,
          message
        );

        bubble.appendChild(content);

      } else {

        bubble.textContent =
          String(message || '');

      }

      wrapper.appendChild(bubble);

      // Assistant response footer.

      if (role === 'assistant') {

        const footer =
          document.createElement('div');

        footer.className = 'response-footer';

        const actions =
          document.createElement('div');

        actions.className = 'response-actions';

        actions.appendChild(
          createCopyButton(
            String(message || ''),
            'Copy response'
          )
        );

        footer.appendChild(actions);

        // Actual token usage returned by provider.

        const usage = meta?.usage;

        const hasUsage =
          usage &&
          [
            usage.inputTokens,
            usage.outputTokens,
            usage.totalTokens
          ].some(Number.isFinite);

        if (hasUsage) {

          const usageCard =
            document.createElement('div');

          usageCard.className = 'usage-card';

          const fields = [
            ['inputTokens', 'Input'],
            ['outputTokens', 'Output'],
            ['totalTokens', 'Total']
          ];

          fields.forEach(([key, label]) => {

            const item =
              document.createElement('div');

            item.className = 'usage-item';

            const value = usage[key];

            addText(
              item,
              'span',
              'usage-value',
              Number.isFinite(value)
                ? value.toLocaleString()
                : '—'
            );

            addText(
              item,
              'span',
              'usage-label',
              label
            );

            usageCard.appendChild(item);

          });

          footer.appendChild(usageCard);

        } else {

          addText(
            footer,
            'div',
            'usage-unavailable',
            'Token usage unavailable from provider'
          );

        }

        wrapper.appendChild(footer);

      }

      explanationList.appendChild(wrapper);

      scrollToBottom();

    }

    // ==========================================
    // 9. LOADING INDICATOR
    // ==========================================

    let loadingElement = null;

    function showLoading() {

      if (loadingElement) return;

      loadingElement = addText(
        explanationList,
        'div',
        'chat-status',
        'DevOrbit AI is thinking...'
      );

      loadingElement.setAttribute(
        'role',
        'status'
      );

      scrollToBottom();

    }

    function hideLoading() {

      if (loadingElement) {

        loadingElement.remove();

        loadingElement = null;

      }

    }

    // ==========================================
    // 10. WELCOME SCREEN ACTION
    // ==========================================

    configureButton?.addEventListener(
      'click',
      () => {

        document
          .getElementById('open-ai-settings')
          .click();

      }
    );

    // ==========================================
    // 11. MULTILINE INPUT
    // ==========================================

    askInput.addEventListener(
      'input',
      () => {

        resizeComposer();

        updateAvailability();

      }
    );

    // ==========================================
    // 12. KEYBOARD SHORTCUTS
    // ==========================================

    askInput.addEventListener(
      'keydown',
      event => {

        // Shift + Enter inserts a new line.
        // Enter submits the message.
        // Respect international input methods.

        if (
          event.key !== 'Enter' ||
          event.shiftKey ||
          event.isComposing ||
          event.keyCode === 229
        ) {
          return;
        }

        event.preventDefault();

        if (!askButton.disabled) {

          askForm.requestSubmit();

        }

      }
    );

    // ==========================================
    // 13. RESPONSIVE COMPOSER
    // ==========================================

    let previousWidth = -1;

    const composerObserver =
      new ResizeObserver(() => {

        const width = askInput.clientWidth;

        if (
          width > 0 &&
          width !== previousWidth
        ) {

          previousWidth = width;

          resizeComposer();

        }

      });

    composerObserver.observe(askInput);

    window.addEventListener(
      'resize',
      resizeComposer
    );

    window.addEventListener(
      'pagehide',
      () => {

        composerObserver.disconnect();

        window.removeEventListener(
          'resize',
          resizeComposer
        );

      },
      { once: true }
    );

    // ==========================================
    // 14. RECEIVE AI RESPONSES
    // ==========================================

    window.devopsBridge.onAssistantReply(
      (reply) => {

        hideLoading();

        pending = false;

        updateAvailability();

        const meta = reply?.meta || {};

        addChatMessage(
          'assistant',
          reply?.answer ||
          'The assistant returned an empty response.',
          meta,
          {
            id: reply?.sessionId || null,
            name: reply?.sessionName || null
          }
        );

        resizeComposer();

        // Do not steal focus from the terminal,
        // settings or other workspace controls.

        if (
          !askInput.disabled &&
          askInput.getClientRects().length &&
          !document.querySelector('dialog[open]') &&
          document.activeElement === document.body
        ) {

          askInput.focus();

        }

      }
    );

    // ==========================================
    // 15. SEND QUESTIONS
    // ==========================================

    askForm.addEventListener(
      'submit',
      event => {

        event.preventDefault();

        // Prevent duplicate requests and requests
        // without a configured AI provider.

        if (!configured || pending) {
          return;
        }

        const question =
          askInput.value.trim();

        if (
          !question ||
          askInput.value.length > 2000
        ) {
          return;
        }

        addChatMessage(
          'user',
          question
        );

        askInput.value = '';

        pending = true;

        resizeComposer();

        updateAvailability();

        showLoading();

        try {

          // Send a real request through Electron IPC.

          window.devopsBridge.askAssistant(
            question
          );

        } catch (error) {

          hideLoading();

          pending = false;

          // Restore the message if sending fails.

          askInput.value = question;

          resizeComposer();

          updateAvailability();

          addChatMessage(
            'assistant',
            'Unable to send the message. Please try again.'
          );

          console.error(
            '[DevOrbit] Assistant request could not be sent.'
          );

        }

      }
    );

    // ==========================================
    // 16. INITIAL COMPOSER STATE
    // ==========================================

    updateAvailability();

    resizeComposer();

  }

  // ==========================================
  // 17. EXPORT CHAT CONTROLLER
  // ==========================================

  window.DevOrbitChat = {
    init,
    setConfigured
  };

})();