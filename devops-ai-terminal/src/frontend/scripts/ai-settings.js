(() => {
  'use strict';

  const names = {
    gemini: 'Google Gemini',
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    ollama: 'Ollama',
    custom: 'Custom Provider'
  };

  const $ = id => document.getElementById(id);

  let providers = [];
  let status = null;
  let editingId = null;
  let busy = false;

  async function unwrap(request) {
    const result = await request;

    if (!result?.success) {
      throw new Error(
        result?.error || 'AI operation failed.'
      );
    }

    return result.data;
  }

  function message(text) {
    $('ai-settings-message').textContent = text;
  }

  function updateControls() {
    const configured = Boolean(status?.configured);

    $('ai-connection-status').textContent =
      configured
        ? 'Provider configured'
        : 'Not configured';

    const toggle = $('auto-analysis-toggle');

    toggle.checked =
      Boolean(status?.automaticAnalysis);

    toggle.disabled = busy || !configured;

    const select = $('ai-model-select');

    select.replaceChildren();

    const available = providers.filter(
      provider => provider.enabled
    );

    if (!configured) {
      select.add(
        new Option('Select AI provider', '')
      );
    }

    for (const provider of available) {
      select.add(
        new Option(
          `${provider.name} · ${provider.model}`,
          provider.id
        )
      );
    }

    select.value =
      status?.activeProvider?.id || '';

    select.disabled =
      busy || available.length === 0;

    const active = status?.activeProvider;

    $('model-label').textContent = active
      ? `${active.provider_type} · ${active.model}`
      : '';

    window.DevOrbitChat.setConfigured(configured);
  }

  function action(label, callback) {
    const button = document.createElement('button');

    button.type = 'button';
    button.textContent = label;
    button.disabled = busy;

    button.addEventListener('click', callback);

    return button;
  }

  function renderProviders() {
    const list = $('ai-provider-list');

    list.replaceChildren();

    if (!providers.length) {
      const empty = document.createElement('div');

      empty.className = 'provider-details';

      empty.textContent =
        'No providers configured. Add a provider to begin.';

      list.appendChild(empty);
      return;
    }

    for (const provider of providers) {
      const card = document.createElement('article');

      card.className = 'provider-card';

      const title = document.createElement('strong');

      const selected =
        status?.activeProvider?.id === provider.id;

      title.textContent =
        provider.name + (selected ? ' — Selected' : '');

      const details = document.createElement('div');

      details.className = 'provider-details';

      details.textContent =
        `${provider.model} · ` +
        (provider.has_api_key
          ? 'API key saved'
          : 'No API key');

      const actions = document.createElement('div');

      actions.className = 'provider-actions';

      actions.append(
        action('Edit', () => {
          openForm(provider);
        }),

        action('Test connection', () => {
          run(async () => {
            message('Testing real API connection...');

            const result = await unwrap(
              window.devorbitAI.testConnection(
                provider.id
              )
            );

            message(
              `Connection successful · ${result.latencyMs} ms`
            );
          });
        }),

        action('Select', () => {
          run(async () => {
            await unwrap(
              window.devorbitAI.selectProvider(
                provider.id
              )
            );

            message('Provider selected.');
          });
        }),

        action('Remove', () => {
          if (!window.confirm(
            `Remove ${provider.name} and its saved API key?`
          )) return;

          run(async () => {
            await unwrap(
              window.devorbitAI.removeProvider(
                provider.id
              )
            );

            closeForm();
            message('Provider removed.');
          });
        })
      );

      card.append(title, details, actions);
      list.appendChild(card);
    }
  }

  async function refresh() {
    const results = await Promise.all([
      unwrap(window.devorbitAI.listProviders()),
      unwrap(window.devorbitAI.getStatus())
    ]);

    providers = results[0];
    status = results[1];

    updateControls();
    renderProviders();
  }

  function setBusy(value) {
    busy = value;

    const form = $('ai-provider-form');

    for (const element of form.elements) {
      element.disabled = value;
    }

    $('provider-type').disabled =
      value || Boolean(editingId);

    $('add-ai-provider').disabled = value;

    updateControls();
    renderProviders();
  }

  async function run(callback) {
    if (busy) return;

    setBusy(true);

    try {
      await callback();
    } catch (error) {
      message(error.message);

      $('ai-control-message').textContent =
        error.message;
    } finally {
      try {
        await refresh();
      } catch (error) {
        message(error.message);
      }

      setBusy(false);
    }
  }

  function updateFormFields() {
    const type = $('provider-type').value;

    const customUrl =
      type === 'ollama' || type === 'custom';

    $('provider-url-field').hidden = !customUrl;
    $('provider-url').required = customUrl;

    if (type === 'ollama' &&
        !$('provider-url').value) {
      $('provider-url').value =
        'http://localhost:11434/v1';
    }

    const existing = providers.find(
      provider => provider.id === editingId
    );

    $('provider-key').required =
      !existing?.has_api_key &&
      type !== 'ollama' &&
      type !== 'custom';

    $('provider-key-hint').textContent =
      existing?.has_api_key
        ? 'Leave blank to keep the saved API key.'
        : 'API keys are encrypted on this device.';
  }

  function openForm(provider = null) {
    editingId = provider?.id || null;

    $('ai-provider-form').reset();

    $('provider-form-title').textContent =
      provider ? 'Edit provider' : 'Add provider';

    $('provider-type').value =
      provider?.provider_type || 'gemini';

    $('provider-type').disabled =
      Boolean(provider);

    $('provider-name').value =
      provider?.name || names.gemini;

    $('provider-model').value =
      provider?.model || '';

    $('provider-url').value =
      provider?.base_url || '';

    $('provider-key').value = '';

    $('ai-provider-form').hidden = false;

    updateFormFields();

    $('provider-name').focus();
  }

  function closeForm() {
    $('provider-key').value = '';

    $('ai-provider-form').reset();
    $('ai-provider-form').hidden = true;

    editingId = null;
  }

  function init() {
    if (!window.devorbitAI) {
      $('ai-connection-status').textContent =
        'AI configuration unavailable';

      return;
    }

    const dialog = $('ai-settings-dialog');

    $('open-ai-settings').addEventListener(
      'click',
      () => {
        $('ai-control-message').textContent = '';
        message('');
        dialog.showModal();

        run(async () => {});
      }
    );

    $('close-ai-settings').addEventListener(
      'click',
      () => dialog.close()
    );

    dialog.addEventListener('close', closeForm);

    $('add-ai-provider').addEventListener(
      'click',
      () => openForm()
    );

    $('cancel-provider-form').addEventListener(
      'click',
      closeForm
    );

    $('provider-type').addEventListener(
      'change',
      () => {
        $('provider-name').value =
          names[$('provider-type').value];

        $('provider-url').value = '';
        $('provider-key').value = '';

        updateFormFields();
      }
    );

    $('ai-provider-form').addEventListener(
      'submit',
      event => {
        event.preventDefault();

        if (busy) return;

        const type = $('provider-type').value;

        const config = {
          providerType: type,

          name: $('provider-name').value.trim(),

          model: $('provider-model').value.trim()
        };

        if (type === 'custom' || type === 'ollama') {
          config.baseUrl =
            $('provider-url').value.trim();
        }

        const key = $('provider-key').value.trim();

        if (key) config.apiKey = key;

        const id = editingId;

        $('provider-key').value = '';

        run(async () => {
          if (id) {
            await unwrap(
              window.devorbitAI.updateProvider(
                id,
                config
              )
            );
          } else {
            await unwrap(
              window.devorbitAI.createProvider(
                config
              )
            );
          }

          closeForm();

          message(
            'Provider saved. Test the connection to verify it.'
          );
        });
      }
    );

    $('ai-model-select').addEventListener(
      'change',
      event => {
        const id = event.target.value;

        if (!id) return;

        run(async () => {
          await unwrap(
            window.devorbitAI.selectProvider(id)
          );

          $('ai-control-message').textContent = '';
        });
      }
    );

    $('auto-analysis-toggle').addEventListener(
      'change',
      event => {
        const enabled = event.target.checked;

        run(async () => {
          await unwrap(
            window.devorbitAI.setAutomaticAnalysis(
              enabled
            )
          );

          $('ai-control-message').textContent =
            enabled
              ? 'Automatic analysis enabled.'
              : 'Automatic analysis disabled.';
        });
      }
    );

    run(async () => {});
  }

  window.DevOrbitAISettings = {
    init
  };
})();