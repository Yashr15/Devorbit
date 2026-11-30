(() => {

  let configured = false;
  let pending = false;

  function updateAvailability() {
    const input = document.getElementById('ask-input');

    const button = document
      .getElementById('ask-form')
      .querySelector('button');

    input.disabled = !configured || pending;
    button.disabled = !configured || pending;

    input.placeholder = configured
      ? 'Ask DevOrbit anything...'
      : 'Configure an AI provider...';

    button.textContent = pending ? '...' : 'Ask';
  }

  function setConfigured(value) {
    configured = Boolean(value);
    updateAvailability();
  }
  const {
    explanationList,
    clearEmptyState,
    addText,
    scrollToBottom,
    createCopyButton,
    renderAssistantContent
  } = window.DevOrbitUI;

  function init() {
    window.devopsBridge.onErrorExplanation((exp) => {

      clearEmptyState();

      const card = document.createElement('article');
      card.className = 'error-card';

      addText(
        card,
        'div',
        'cmd-badge',
        `${exp.command || 'Command'} (Exit ${exp.exitCode ?? '?'})`
      );

      addText(card, 'div', 'section-label', 'What Failed');

      addText(
        card,
        'div',
        'section-body',
        exp.summary || 'The command failed.'
      );

      addText(card, 'div', 'section-label', 'Probable Cause');

      addText(
        card,
        'div',
        'section-body',
        exp.likelyCause || exp.rootCause || 'No cause available.'
      );

      if (Array.isArray(exp.evidence) && exp.evidence.length > 0) {

        addText(card, 'div', 'section-label', 'Evidence');

        const evidenceList = document.createElement('ul');
        evidenceList.className = 'checks';

        exp.evidence.forEach((item) => {
          addText(evidenceList, 'li', '', item);
        });

        card.appendChild(evidenceList);
      }

      addText(card, 'div', 'section-label', 'Suggested Checks');

      const checks = document.createElement('ul');
      checks.className = 'checks';

      const steps = exp.nextSteps || exp.recommendedChecks || [];

      if (Array.isArray(steps)) {
        steps.forEach((step) => {
          addText(checks, 'li', '', step);
        });
      }

      card.appendChild(checks);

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

    function addChatMessage(role, message, meta = null) {

      clearEmptyState();

      const wrapper = document.createElement('div');
      wrapper.className = `chat-message ${role}`;

      addText(
        wrapper,
        'div',
        'chat-role',
        role === 'user' ? 'You' : 'DevOrbit AI'
      );

      const bubble = document.createElement('div');
      bubble.className = 'chat-bubble';

      if (role === 'assistant') {

        const content = document.createElement('div');
        content.className = 'chat-content';

        renderAssistantContent(content, message);

        bubble.appendChild(content);

      } else {
        bubble.textContent = String(message || '');
      }

      wrapper.appendChild(bubble);

      if (role === 'assistant') {

        const footer = document.createElement('div');
        footer.className = 'response-footer';

        const actions = document.createElement('div');
        actions.className = 'response-actions';

        actions.appendChild(
          createCopyButton(String(message || ''), 'Copy response')
        );

        footer.appendChild(actions);

        // Token usage returned by the provider.
        const usage = meta?.usage;

        const hasUsage =
          usage &&
          [
            usage.inputTokens,
            usage.outputTokens,
            usage.totalTokens
          ].some(Number.isFinite);

        if (hasUsage) {

          const usageCard = document.createElement('div');
          usageCard.className = 'usage-card';

          const fields = [
            ['inputTokens', 'Input'],
            ['outputTokens', 'Output'],
            ['totalTokens', 'Total'],
          ];

          fields.forEach(([key, label]) => {

            const item = document.createElement('div');
            item.className = 'usage-item';

            const value = usage[key];

            addText(
              item,
              'span',
              'usage-value',
              value === null || value === undefined
                ? '—'
                : Number(value).toLocaleString()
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

      loadingElement = addText(
        explanationList,
        'div',
        'chat-status',
        'DevOrbit AI is thinking...'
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
    // 10. RECEIVE AI RESPONSES
    // ==========================================

    const askForm = document.getElementById('ask-form');
    const askInput = document.getElementById('ask-input');
    const askButton = askForm.querySelector('button');

    window.devopsBridge.onAssistantReply((reply) => {

      hideLoading();

      pending = false;
      updateAvailability();

      const meta = reply?.meta || {};

      // Update actual provider and model from response metadata.


      addChatMessage(
        'assistant',
        reply?.answer || 'The assistant returned an empty response.',
        meta
      );

      askInput.focus();
    });


    // ==========================================
    // 11. SEND QUESTIONS
    // ==========================================

    askForm.addEventListener('submit', (event) => {

      event.preventDefault();

      const question = askInput.value.trim();

      if (question.length > 2000) {
        askInput.reportValidity();
        return;
      }

      if (!question || askButton.disabled) {
        return;
      }

      addChatMessage('user', question);

      askInput.value = '';

      pending = true;
      updateAvailability();

      showLoading();

      window.devopsBridge.askAssistant(question);
    });


  }

  window.DevOrbitChat = {
    init,
    setConfigured
  };
})();
