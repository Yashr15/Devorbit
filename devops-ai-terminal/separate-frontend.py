
from pathlib import Path
import re

root = Path("src/frontend")
scripts = root / "scripts"

html_path = root / "index.html"
html = html_path.read_text()

match = re.search(r"<script>\s*(.*?)</script>", html, re.S)

if not match:
    raise SystemExit("Inline JavaScript not found.")

inline = match.group(1)

marker = "window.devopsBridge.onErrorExplanation"

if marker not in inline:
    raise SystemExit("Chat code not found.")

chat = inline[inline.index(marker):]

chat = chat.replace(
    "const question = askInput.value.trim();",
    """const question = askInput.value.trim();

      if (question.length > 2000) {
        askInput.reportValidity();
        return;
      }"""
)

chat = chat.replace(
    "modelLabel.textContent = `${provider} · ${model}`;",
    "window.DevOrbitModel.update(provider, model);"
)

chat = """(() => {
  const {
    explanationList,
    clearEmptyState,
    addText,
    scrollToBottom,
    createCopyButton,
    renderAssistantContent
  } = window.DevOrbitUI;

  function init() {
""" + chat + """
  }

  window.DevOrbitChat = { init };
})();
"""

formatting_path = scripts / "formatting.js"
formatting = formatting_path.read_text()

formatting = re.sub(
    r"const modelLabel = document.getElementById\('model-label'\);",
    "",
    formatting
)

model_selector = """(() => {
  function update(provider, model) {
    const label = document.getElementById('model-label');

    if (label) {
      label.textContent = `${provider} · ${model}`;
    }
  }

  window.DevOrbitModel = { update };
})();
"""

renderer = """(() => {
  'use strict';

  if (!window.devopsBridge) {
    console.error('DevOrbit IPC bridge unavailable.');
    return;
  }

  window.DevOrbitChat.init();

  console.info('DevOrbit renderer initialized.');
})();
"""

html = html[:match.start()] + """
  <script src="./scripts/model-selector.js"></script>
  <script src="./scripts/chat.js"></script>
  <script src="./scripts/renderer.js"></script>
""" + html[match.end():]

# Start terminal after chat listeners are registered.
terminal_tag = '<script src="./scripts/terminal.js"></script>'
html = html.replace(terminal_tag, "")
html = html.replace("</body>", f"  {terminal_tag}\n</body>")

html = html.replace(
    'id="ask-input"',
    'id="ask-input"\n        maxlength="2000"'
)

formatting_path.write_text(formatting)
(scripts / "chat.js").write_text(chat)
(scripts / "model-selector.js").write_text(model_selector)
(scripts / "renderer.js").write_text(renderer)
html_path.write_text(html)

print("Frontend separation completed.")
