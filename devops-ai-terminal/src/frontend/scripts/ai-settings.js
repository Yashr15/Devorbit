(() => {
  'use strict';

  const names = {
    gemini: 'Google Gemini',
    openai: 'OpenAI',
    anthropic: 'Anthropic',
    ollama: 'Ollama',
    custom: 'Custom Provider'
  };

  const catalog = [
    {
      type: 'gemini',
      description: 'Google cloud AI',
      group: 'cloud',
      icon: '<path d="M12 2C12 8 16 12 22 12C16 12 12 16 12 22C12 16 8 12 2 12C8 12 12 8 12 2Z"/>'
    },
    {
      type: 'openai',
      description: 'OpenAI cloud models',
      group: 'cloud',
      icon: '<circle cx="12" cy="12" r="8"/><path d="M12 4L19 16H5Z"/>'
    },
    {
      type: 'anthropic',
      description: 'Claude cloud models',
      group: 'cloud',
      icon: '<path d="M12 2v20M2 12h20M5 5l14 14M5 19L19 5"/>'
    },
    {
      type: 'ollama',
      description: 'Local AI · Offline capable',
      group: 'local',
      icon: '<rect x="5" y="5" width="14" height="14" rx="3"/><rect x="9" y="9" width="6" height="6"/><path d="M9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>'
    },
    {
      type: 'custom',
      description: 'OpenAI-compatible endpoint',
      group: 'local',
      icon: '<path d="M9 3v6M15 3v6M7 9h10v3a5 5 0 0 1-10 0V9ZM12 17v5"/>'
    }
  ];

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
  const cloudList = $('cloud-provider-list');
  const localList = $('local-provider-list');

  cloudList.replaceChildren();
  localList.replaceChildren();

  for (const item of catalog) {
    const configurations = providers.filter(
      provider => provider.provider_type === item.type
    );

    const card = document.createElement('article');
    card.className = 'catalog-provider-card';

    const header = document.createElement('div');
    header.className = 'catalog-provider-header';

    const icon = document.createElement('div');
    icon.className = 'catalog-provider-icon';
    icon.setAttribute('aria-hidden', 'true');

    // Only static, locally defined SVG markup is used.
    icon.innerHTML = `
      <svg viewBox="0 0 24 24"
           fill="none"
           stroke="currentColor"
           stroke-width="1.6"
           stroke-linecap="round"
           stroke-linejoin="round">
        ${item.icon}
      </svg>
    `;

    const info = document.createElement('div');
    info.className = 'catalog-provider-info';

    const title = document.createElement('strong');
    title.textContent = names[item.type];

    const description = document.createElement('div');
    description.className =
      'catalog-provider-description';

    description.textContent = item.description;

    const state = document.createElement('div');
    state.className = 'catalog-provider-status';

    if (configurations.length) {
      state.textContent =
        `${configurations.length} saved configuration(s)`;

      state.classList.add('configured');
    } else {
      state.textContent = 'Not configured';
    }

    info.append(title, description, state);

    const configure = action(
      configurations.length
        ? 'Add model'
        : 'Configure',
      () => openForm(null, item.type)
    );

    header.append(icon, info, configure);
    card.appendChild(header);

    if (configurations.length) {
      const saved = document.createElement('div');

      saved.className =
        'catalog-provider-configurations';

      for (const provider of configurations) {
        saved.appendChild(
          renderSavedProvider(provider)
        );
      }

      card.appendChild(saved);
    }

    const target = item.group === 'cloud'
      ? cloudList
      : localList;

    target.appendChild(card);
  }
}

function renderSavedProvider(provider) {
  const card = document.createElement('article');
  card.className = 'provider-card';

  const selected =
    status?.activeProvider?.id === provider.id;

  const title = document.createElement('strong');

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

  const selectButton = action(
    selected ? 'Selected' : 'Select',
    () => {
      run(async () => {
        await unwrap(
          window.devorbitAI.selectProvider(
            provider.id
          )
        );

        message('Provider selected.');
      });
    }
  );

  selectButton.disabled =
    busy || selected || !provider.enabled;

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

    selectButton,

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

  return card;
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

function openForm(provider = null, type = 'gemini') {
  if (busy) return;

  editingId = provider?.id || null;

  const selectedType =
    provider?.provider_type || type;

  $('ai-provider-form').reset();

  $('provider-form-title').textContent =
    provider
      ? `Edit ${names[selectedType]}`
      : `Configure ${names[selectedType]}`;

  $('provider-type').value = selectedType;
  $('provider-type').disabled = true;

  $('provider-name').value =
    provider?.name || names[selectedType];

  $('provider-model').value =
    provider?.model || '';

  $('provider-url').value =
    provider?.base_url || '';

  $('provider-key').value = '';

  resetKeyVisibility();

  message('');

  $('ai-provider-form').hidden = false;

  updateFormFields();

  $('provider-name').focus();
}

function resetKeyVisibility() {
  $('provider-key').type = 'password';

  $('toggle-provider-key').textContent = 'Show';

  $('toggle-provider-key').setAttribute(
    'aria-pressed',
    'false'
  );
}

function closeForm() {
  $('provider-key').value = '';

  resetKeyVisibility();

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

function openSettings() {
  if (dialog.open) return;

  $('ai-control-message').textContent = '';
  message('');

  dialog.showModal();

  run(async () => {});
}

$('open-ai-settings').addEventListener(
  'click',
  openSettings
);

$('open-global-settings').addEventListener(
  'click',
  openSettings
);

$('toggle-provider-key').addEventListener(
  'click',
  () => {
    const input = $('provider-key');
    const button = $('toggle-provider-key');

    const visible = input.type === 'password';

    input.type = visible
      ? 'text'
      : 'password';

    button.textContent = visible
      ? 'Hide'
      : 'Show';

    button.setAttribute(
      'aria-pressed',
      String(visible)
    );
  }
);

    $('close-ai-settings').addEventListener(
      'click',
      () => dialog.close()
    );

    dialog.addEventListener('close', closeForm);


    $('cancel-provider-form').addEventListener(
      'click',
      closeForm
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