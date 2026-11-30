    // ==========================================

    const explanationList = document.getElementById('explanations');
    const modelLabel = document.getElementById('model-label');

    function clearEmptyState() {
      const empty = explanationList.querySelector('.empty-state');

      if (empty) empty.remove();
    }

    function addText(parent, tag, className, value) {
      const element = document.createElement(tag);

      if (className) {
        element.className = className;
      }

      element.textContent = String(value ?? '');

      parent.appendChild(element);

      return element;
    }

    function scrollToBottom() {
      explanationList.scrollTop = explanationList.scrollHeight;
    }


    // ==========================================
    // 5. COPY FUNCTIONALITY
    // ==========================================

    async function copyText(text, button) {

      try {

        if (navigator.clipboard && window.isSecureContext) {
          await navigator.clipboard.writeText(text);
        } else {
          const textarea = document.createElement('textarea');

          textarea.value = text;
          textarea.style.position = 'fixed';
          textarea.style.opacity = '0';

          document.body.appendChild(textarea);
          textarea.select();

          const successful = document.execCommand('copy');

          textarea.remove();

          if (!successful) {
            throw new Error('Clipboard copy failed.');
          }
        }

        const originalText = button.textContent;

        button.textContent = '✓ Copied';
        button.disabled = true;

        setTimeout(() => {
          button.textContent = originalText;
          button.disabled = false;
        }, 1500);

      } catch (error) {
        console.error('Copy failed:', error);
        button.textContent = 'Copy failed';

        setTimeout(() => {
          button.textContent = 'Copy';
        }, 1500);
      }
    }

    function createCopyButton(text, label = 'Copy') {
      const button = document.createElement('button');

      button.type = 'button';
      button.className = 'copy-button';
      button.textContent = label;

      button.addEventListener('click', () => {
        copyText(text, button);
      });

      return button;
    }


    // ==========================================
    // 6. SAFE CHAT FORMATTING
    // ==========================================

    function appendInlineFormatting(parent, text) {

      const regex = /(`[^`]+`|\*\*[^*]+\*\*)/g;
      let lastIndex = 0;
      let match;

      while ((match = regex.exec(text)) !== null) {

        if (match.index > lastIndex) {
          parent.appendChild(
            document.createTextNode(
              text.slice(lastIndex, match.index)
            )
          );
        }

        const token = match[0];

        if (token.startsWith('`')) {
          const code = document.createElement('code');
          code.className = 'inline-code';
          code.textContent = token.slice(1, -1);
          parent.appendChild(code);
        } else {
          const strong = document.createElement('strong');
          strong.textContent = token.slice(2, -2);
          parent.appendChild(strong);
        }

        lastIndex = regex.lastIndex;
      }

      if (lastIndex < text.length) {
        parent.appendChild(
          document.createTextNode(text.slice(lastIndex))
        );
      }
    }

    function renderTextBlock(parent, text) {

      const lines = text.split('\n');
      let paragraph = [];
      let list = null;
      let listType = null;

      function flushParagraph() {
        if (!paragraph.length) return;

        const p = document.createElement('p');
        appendInlineFormatting(p, paragraph.join('\n'));

        parent.appendChild(p);
        paragraph = [];
      }

      function closeList() {
        if (list) {
          parent.appendChild(list);
          list = null;
          listType = null;
        }
      }

      for (const line of lines) {

        const trimmed = line.trim();

        if (!trimmed) {
          flushParagraph();
          closeList();
          continue;
        }

        const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);

        if (heading) {
          flushParagraph();
          closeList();

          const level = heading[1].length;
          const h = document.createElement('h' + level);

          appendInlineFormatting(h, heading[2]);
          parent.appendChild(h);

          continue;
        }

        const bullet = trimmed.match(/^[-*]\s+(.+)$/);
        const numbered = trimmed.match(/^\d+[.)]\s+(.+)$/);

        if (bullet || numbered) {

          flushParagraph();

          const type = bullet ? 'ul' : 'ol';

          if (!list || listType !== type) {
            closeList();

            list = document.createElement(type);
            listType = type;
          }

          const li = document.createElement('li');

          appendInlineFormatting(
            li,
            (bullet || numbered)[1]
          );

          list.appendChild(li);
          continue;
        }

        closeList();
        paragraph.push(line);
      }

      flushParagraph();
      closeList();
    }

    function renderAssistantContent(parent, message) {

      const text = String(message || '');
      const fenceRegex = /```([^\n`]*)\n([\s\S]*?)```/g;

      let lastIndex = 0;
      let match;

      while ((match = fenceRegex.exec(text)) !== null) {

        if (match.index > lastIndex) {
          renderTextBlock(
            parent,
            text.slice(lastIndex, match.index)
          );
        }

        const language = match[1].trim() || 'code';
        const codeText = match[2].replace(/\n$/, '');

        const container = document.createElement('div');
        container.className = 'code-container';

        const header = document.createElement('div');
        header.className = 'code-header';

        addText(
          header,
          'span',
          'code-language',
          language
        );

        header.appendChild(
          createCopyButton(codeText, 'Copy command')
        );

        const pre = document.createElement('pre');
        const code = document.createElement('code');

        code.textContent = codeText;

        pre.appendChild(code);
        container.appendChild(header);
        container.appendChild(pre);

        parent.appendChild(container);

        lastIndex = fenceRegex.lastIndex;
      }

      if (lastIndex < text.length) {
        renderTextBlock(parent, text.slice(lastIndex));
      }
    }

// ==========================================
// EXPORT SHARED UI UTILITIES
// ==========================================

window.DevOrbitUI = {
  explanationList,
  clearEmptyState,
  addText,
  scrollToBottom,
  createCopyButton,
  renderAssistantContent
};
