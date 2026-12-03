
'use strict';

const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class FixtureEvent {
    constructor(type, options = {}) {
        Object.assign(this, options);

        this.type = type;
        this.defaultPrevented = false;
        this.propagationStopped = false;
    }

    preventDefault() {
        this.defaultPrevented = true;
    }

    stopPropagation() {
        this.propagationStopped = true;
    }
}

class FixtureEventTarget {
    constructor() {
        this.listeners = new Map();
    }

    addEventListener(type, callback, options = {}) {
        if (options.signal?.aborted) return;

        if (!this.listeners.has(type)) {
            this.listeners.set(type, []);
        }

        const entry = {
            callback,
            once: Boolean(options.once)
        };

        this.listeners.get(type).push(entry);

        options.signal?.addEventListener(
            'abort',
            () => this.removeEventListener(type, callback),
            { once: true }
        );
    }

    removeEventListener(type, callback) {
        const entries = this.listeners.get(type) || [];

        this.listeners.set(
            type,
            entries.filter(
                entry => entry.callback !== callback
            )
        );
    }

    dispatchEvent(event) {
        event.target ||= this;
        event.currentTarget = this;

        const entries = [
            ...(this.listeners.get(event.type) || [])
        ];

        for (const entry of entries) {
            if (entry.once) {
                this.removeEventListener(
                    event.type,
                    entry.callback
                );
            }

            entry.callback.call(this, event);
        }

        return !event.defaultPrevented;
    }

    listenerCount(type) {
        return (
            this.listeners.get(type) || []
        ).length;
    }
}

class FixtureElement extends FixtureEventTarget {
    constructor(tagName = 'div', ownerDocument = null) {
        super();

        this.tagName = tagName.toUpperCase();
        this.ownerDocument = ownerDocument;

        this.id = '';
        this.className = '';
        this.dataset = {};
        this.attributes = new Map();

        this.children = [];
        this.parentElement = null;

        this.hidden = false;
        this.disabled = false;
        this.open = false;

        this.value = '';
        this.title = '';
        this.type = '';

        this.clientWidth = 0;
        this.offsetWidth = 0;
        this.clientHeight = 0;

        this._textContent = '';
        this._pointerCaptures = new Set();

        const properties = new Map();

        this.style = {
            setProperty(name, value) {
                properties.set(name, String(value));
            },

            getPropertyValue(name) {
                return properties.get(name) || '';
            },

            removeProperty(name) {
                const previous =
                    properties.get(name) || '';

                properties.delete(name);

                return previous;
            }
        };

        const getClasses = () =>
            new Set(
                this.className
                    .split(/\s+/)
                    .filter(Boolean)
            );

        const saveClasses = classes => {
            this.className =
                Array.from(classes).join(' ');
        };

        this.classList = {
            contains: name =>
                getClasses().has(name),

            add: (...names) => {
                const classes = getClasses();

                names.forEach(
                    name => classes.add(name)
                );

                saveClasses(classes);
            },

            remove: (...names) => {
                const classes = getClasses();

                names.forEach(
                    name => classes.delete(name)
                );

                saveClasses(classes);
            },

            toggle: (name, force) => {
                const classes = getClasses();

                const enabled =
                    force === undefined
                        ? !classes.has(name)
                        : Boolean(force);

                if (enabled) {
                    classes.add(name);
                } else {
                    classes.delete(name);
                }

                saveClasses(classes);

                return enabled;
            }
        };
    }

    get textContent() {
        return (
            this._textContent +
            this.children
                .map(child => child.textContent)
                .join('')
        );
    }

    set textContent(value) {
        this.replaceChildren();

        this._textContent = String(value ?? '');
    }

    get innerHTML() {
        throw new Error(
            'HTML parsing is not supported by this fixture.'
        );
    }

    set innerHTML(value) {
        throw new Error(
            'Unsafe or unsupported innerHTML assignment.'
        );
    }

    setAttribute(name, value) {
        this.attributes.set(
            name,
            String(value)
        );

        if (name === 'id') {
            this.id = String(value);
        }

        if (name === 'class') {
            this.className = String(value);
        }
    }

    getAttribute(name) {
        return this.attributes.has(name)
            ? this.attributes.get(name)
            : null;
    }

    removeAttribute(name) {
        this.attributes.delete(name);
    }

    hasAttribute(name) {
        return this.attributes.has(name);
    }

    append(...nodes) {
        for (const node of nodes) {
            node.remove();

            node.parentElement = this;

            this.children.push(node);
        }
    }

    appendChild(node) {
        this.append(node);

        return node;
    }

    replaceChildren(...nodes) {
        for (const child of this.children) {
            child.parentElement = null;
        }

        this.children = [];
        this._textContent = '';

        this.append(...nodes);
    }

    remove() {
        if (!this.parentElement) return;

        const parent = this.parentElement;

        parent.children =
            parent.children.filter(
                child => child !== this
            );

        this.parentElement = null;
    }

    after(node) {
        if (!this.parentElement) return;

        const parent = this.parentElement;

        node.remove();

        const index =
            parent.children.indexOf(this);

        parent.children.splice(
            index + 1,
            0,
            node
        );

        node.parentElement = parent;
    }

    matches(selector) {
        selector = selector.trim();

        if (selector.startsWith('.')) {
            return this.classList.contains(
                selector.slice(1)
            );
        }

        if (selector.startsWith('#')) {
            return this.id === selector.slice(1);
        }

        if (
            selector.startsWith('[') &&
            selector.endsWith(']')
        ) {
            return this.hasAttribute(
                selector.slice(1, -1)
            );
        }

        return (
            this.tagName.toLowerCase() ===
            selector.toLowerCase()
        );
    }

    querySelectorAll(selector) {
        const selectors = selector
            .split(',')
            .map(item => item.trim());

        const result = [];

        function visit(node) {
            for (const child of node.children) {
                if (
                    selectors.some(
                        item => child.matches(item)
                    )
                ) {
                    result.push(child);
                }

                visit(child);
            }
        }

        visit(this);

        return result;
    }

    querySelector(selector) {
        return (
            this.querySelectorAll(selector)[0] ||
            null
        );
    }

    closest(selector) {
        let current = this;

        while (current) {
            if (current.matches(selector)) {
                return current;
            }

            current = current.parentElement;
        }

        return null;
    }

    focus() {
        if (this.ownerDocument) {
            this.ownerDocument.activeElement = this;
        }
    }

    blur() {
        if (
            this.ownerDocument?.activeElement === this
        ) {
            this.ownerDocument.activeElement = null;
        }

        this.dispatchEvent(
            new FixtureEvent('blur')
        );
    }

    select() {
        this.selectionStart = 0;
        this.selectionEnd = this.value.length;
    }

    click() {
        if (this.disabled) return;

        this.dispatchEvent(
            new FixtureEvent('click')
        );
    }

    showModal() {
        this.open = true;
    }

    close() {
        this.open = false;
    }

    reset() {
        for (
            const input of
            this.querySelectorAll('input, textarea')
        ) {
            input.value = '';
        }
    }

    getBoundingClientRect() {
        const width = this.hidden
            ? 0
            : this.clientWidth;

        const height = this.hidden
            ? 0
            : this.clientHeight;

        return {
            x: 0,
            y: 0,
            top: 0,
            left: 0,
            right: width,
            bottom: height,
            width,
            height
        };
    }

    setPointerCapture(id) {
        this._pointerCaptures.add(id);
    }

    hasPointerCapture(id) {
        return this._pointerCaptures.has(id);
    }

    releasePointerCapture(id) {
        this._pointerCaptures.delete(id);
    }
}

class FixtureDocument {
    constructor() {
        this.activeElement = null;

        this.body = new FixtureElement(
            'body',
            this
        );
    }

    createElement(tagName) {
        return new FixtureElement(
            tagName,
            this
        );
    }

    getElementById(id) {
        return this.body.querySelector(`#${id}`);
    }

    querySelector(selector) {
        return this.body.querySelector(selector);
    }

    querySelectorAll(selector) {
        return this.body.querySelectorAll(selector);
    }

    addElement(id, tagName = 'div', parent = this.body) {
        const element =
            this.createElement(tagName);

        element.id = id;

        parent.append(element);

        return element;
    }
}

class FixtureObserver {
    constructor(callback) {
        this.callback = callback;
        this.targets = new Set();
        this.disconnected = false;
    }

    observe(target) {
        this.targets.add(target);
    }

    disconnect() {
        this.disconnected = true;
        this.targets.clear();
    }

    trigger(records = []) {
        if (!this.disconnected) {
            this.callback(records, this);
        }
    }
}

function createEnvironment(globals = {}) {
    const document = new FixtureDocument();

    const window = new FixtureEventTarget();

    const mutationObservers = [];
    const resizeObservers = [];

    class MutationObserver extends FixtureObserver {
        constructor(callback) {
            super(callback);
            mutationObservers.push(this);
        }
    }

    class ResizeObserver extends FixtureObserver {
        constructor(callback) {
            super(callback);
            resizeObservers.push(this);
        }
    }

    Object.assign(window, globals, {
        document,
        Event: FixtureEvent,
        MutationObserver,
        ResizeObserver
    });

    window.window = window;

    const context = vm.createContext({
        window,
        document,
        console,
        AbortController,
        Event: FixtureEvent,
        MutationObserver,
        ResizeObserver,
        setTimeout,
        clearTimeout,
        queueMicrotask
    });

    function loadScript(filename) {
        const scriptPath = path.resolve(
            __dirname,
            '../../scripts',
            filename
        );

        const source = fs.readFileSync(
            scriptPath,
            'utf8'
        );

        vm.runInContext(source, context, {
            filename: scriptPath,
            timeout: 1000
        });
    }

    function dispose() {
        window.dispatchEvent(
            new FixtureEvent('pagehide')
        );
    }

    return {
        window,
        document,
        context,
        loadScript,
        dispose,
        mutationObservers,
        resizeObservers
    };
}

function deferred() {
    let resolve;
    let reject;

    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });

    return {
        promise,
        resolve,
        reject
    };
}

function flushAsync() {
    return new Promise(
        resolve => setImmediate(resolve)
    );
}

function success(data = null) {
    return {
        success: true,
        data
    };
}

function failure(error, code = 'TEST_ERROR') {
    return {
        success: false,
        error,
        code
    };
}

module.exports = {
    FixtureEvent,
    FixtureEventTarget,
    FixtureElement,
    FixtureDocument,
    FixtureObserver,
    createEnvironment,
    deferred,
    flushAsync,
    success,
    failure
};
