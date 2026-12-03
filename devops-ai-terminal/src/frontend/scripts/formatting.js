
(() => {
    'use strict';

    const explanationList = document.getElementById('explanations');

    if (!explanationList) {
        console.error('[DevOrbit] Explanation container not found.');
        return;
    }

    // Shared DOM utilities

    function clearEmptyState() {
        explanationList.querySelector('.empty-state')?.remove();
    }

    function addText(parent, tag, className, value) {
        const element = document.createElement(tag);

        if (className) element.className = className;

        element.textContent = String(value ?? '');
        parent.append(element);

        return element;
    }

    function scrollToBottom() {
        explanationList.scrollTop = explanationList.scrollHeight;
    }

    // Clipboard

    function createCopyButton(text, label = 'Copy') {
        const button = document.createElement('button');

        button.type = 'button';
        button.className = 'copy-button';
        button.textContent = label;

        button.addEventListener('click', async () => {
            if (button.disabled) return;

            button.disabled = true;

            try {
                if (!navigator.clipboard?.writeText) {
                    throw new Error('Clipboard API unavailable.');
                }

                await navigator.clipboard.writeText(String(text ?? ''));

                button.textContent = '✓ Copied';

            } catch {
                button.textContent = 'Copy failed';
            }

            setTimeout(() => {
                button.textContent = label;
                button.disabled = false;
            }, 1500);
        });

        return button;
    }

    // Safe inline formatting


function appendInlineFormatting(parent, text) {
    const regex =
        /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))/g;

    let lastIndex = 0;
    let match;

    while ((match = regex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            parent.append(document.createTextNode(
                text.slice(lastIndex, match.index)
            ));
        }

        const token = match[0];

        if (token.startsWith('`')) {
            addText(
                parent,
                'code',
                'inline-code',
                token.slice(1, -1)
            );
        } else if (
            token.startsWith('**') ||
            token.startsWith('__')
        ) {
            addText(parent, 'strong', '', token.slice(2, -2));
        } else if (token.startsWith('~~')) {
            addText(parent, 'del', '', token.slice(2, -2));
        } else {
            addText(parent, 'em', '', token.slice(1, -1));
        }

        lastIndex = regex.lastIndex;
    }

    if (lastIndex < text.length) {
        parent.append(
            document.createTextNode(text.slice(lastIndex))
        );
    }
}


    // Paragraphs, headings and lists


function renderTextBlock(parent, text) {
    const lines = text.split('\n');

    let paragraph = [];
    let list = null;
    let listType = null;

    function flushParagraph() {
        if (!paragraph.length) return;

        const node = document.createElement('p');

        appendInlineFormatting(node, paragraph.join('\n'));

        parent.append(node);
        paragraph = [];
    }

    function closeList() {
        if (!list) return;

        parent.append(list);

        list = null;
        listType = null;
    }

    for (const line of lines) {
        const trimmed = line.trim();

        if (!trimmed) {
            flushParagraph();
            closeList();
            continue;
        }

        // Markdown horizontal separators.
        if (/^(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/.test(trimmed)) {
            flushParagraph();
            closeList();

            const divider = document.createElement('hr');
            divider.className = 'chat-divider';

            parent.append(divider);
            continue;
        }

        // Markdown headings.
        const heading = trimmed.match(/^(#{1,6})\s+(.+)$/);

        if (heading) {
            flushParagraph();
            closeList();

            const node = document.createElement(
                `h${heading[1].length}`
            );

            appendInlineFormatting(node, heading[2]);
            parent.append(node);

            continue;
        }

        // Markdown lists.
        const bullet = trimmed.match(/^[-*+]\s+(.+)$/);
        const numbered = trimmed.match(/^(\d+)[.)]\s+(.+)$/);

        if (bullet || numbered) {
            flushParagraph();

            const type = bullet ? 'ul' : 'ol';

            if (!list || listType !== type) {
                closeList();

                list = document.createElement(type);
                listType = type;

                if (numbered) {
                    const start = Number(numbered[1]);

                    if (Number.isSafeInteger(start)) {
                        list.start = start;
                    }
                }
            }

            const item = document.createElement('li');

            appendInlineFormatting(
                item,
                bullet ? bullet[1] : numbered[2]
            );

            list.append(item);
            continue;
        }

        closeList();
        paragraph.push(line);
    }

    flushParagraph();
    closeList();
}


    // Fenced code blocks

    function renderCodeBlock(parent, language, codeText) {
        const container = document.createElement('div');
        container.className = 'code-container';

        const header = document.createElement('div');
        header.className = 'code-header';

        addText(header, 'span', 'code-language', language || 'code');

        header.append(createCopyButton(codeText, 'Copy code'));

        const pre = document.createElement('pre');
        const code = document.createElement('code');

        code.textContent = codeText;

        pre.append(code);
        container.append(header, pre);
        parent.append(container);
    }

    // Safe assistant response rendering

    function renderAssistantContent(parent, message) {
        const text = String(message ?? '').replace(/\r\n?/g, '\n');
        const lines = text.split('\n');

        let textBuffer = [];
        let codeBuffer = [];
        let fence = null;
        let language = '';

        function flushText() {
            if (!textBuffer.length) return;

            renderTextBlock(parent, textBuffer.join('\n'));
            textBuffer = [];
        }

        function flushCode() {
            renderCodeBlock(parent, language, codeBuffer.join('\n'));

            codeBuffer = [];
            fence = null;
            language = '';
        }

        for (const line of lines) {
            if (!fence) {
                const opening = line.match(
                    /^\s{0,3}(`{3,}|~{3,})\s*(.*?)\s*$/
                );

                if (opening) {
                    flushText();

                    fence = opening[1];
                    language = opening[2].slice(0, 80);

                    continue;
                }

                textBuffer.push(line);
                continue;
            }

            const trimmed = line.trim();

            const closesFence =
                trimmed.length >= fence.length &&
                Array.from(trimmed).every(char => char === fence[0]);

            if (closesFence) {
                flushCode();
            } else {
                codeBuffer.push(line);
            }
        }

        // Preserve code from incomplete provider responses.
        if (fence) {
            flushCode();
        }

        flushText();
    }

    // Shared frontend API

    window.DevOrbitUI = Object.freeze({
        explanationList,
        clearEmptyState,
        addText,
        scrollToBottom,
        createCopyButton,
        renderAssistantContent
    });
})();
