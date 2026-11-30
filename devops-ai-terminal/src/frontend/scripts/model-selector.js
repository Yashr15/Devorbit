(() => {
  function update(provider, model) {
    const label = document.getElementById('model-label');

    if (label) {
      label.textContent = `${provider} · ${model}`;
    }
  }

  window.DevOrbitModel = { update };
})();
