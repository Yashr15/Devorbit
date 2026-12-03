
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Frontend paths
const FRONTEND_ROOT = path.resolve(
    __dirname,
    '../src/frontend'
);

const ENTRY_FILE = path.join(
    FRONTEND_ROOT,
    'app.html'
);

const OUTPUT_FILE = path.join(
    FRONTEND_ROOT,
    'index.html'
);

const MAX_INCLUDE_DEPTH = 20;

// Match standalone and inline include directives.
const INCLUDE_PATTERN =
    /^[ \t]*<!--\s*@include\s+([^\s]+)\s*-->[ \t]*(?:\r?\n|$)|<!--\s*@include\s+([^\s]+)\s*-->/gm;


/**
 * Resolve an HTML template inside the frontend directory.
 */
function resolveTemplate(relativePath) {
    if (
        typeof relativePath !== 'string' ||
        path.isAbsolute(relativePath) ||
        path.extname(relativePath) !== '.html'
    ) {
        throw new Error(
            `Invalid HTML template: ${relativePath}`
        );
    }

    const resolvedPath = path.resolve(
        FRONTEND_ROOT,
        relativePath
    );

    const relative = path.relative(
        FRONTEND_ROOT,
        resolvedPath
    );

    if (
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error(
            `Template is outside frontend directory: ${relativePath}`
        );
    }

    if (!fs.existsSync(resolvedPath)) {
        throw new Error(
            `Template not found: ${relativePath}`
        );
    }

    const realRoot = fs.realpathSync(FRONTEND_ROOT);
    const realPath = fs.realpathSync(resolvedPath);

    const realRelative = path.relative(
        realRoot,
        realPath
    );

    if (
        realRelative === '..' ||
        realRelative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(realRelative)
    ) {
        throw new Error(
            `Template resolves outside frontend directory: ${relativePath}`
        );
    }

    if (
        realPath === realRoot ||
        !fs.statSync(realPath).isFile()
    ) {
        throw new Error(
            `Template is not a file: ${relativePath}`
        );
    }

    if (
        realPath === OUTPUT_FILE ||
        (
            fs.existsSync(OUTPUT_FILE) &&
            realPath === fs.realpathSync(OUTPUT_FILE)
        )
    ) {
        throw new Error(
            'Generated index.html cannot be included as a template.'
        );
    }

    return realPath;
}


/**
 * Recursively expand local HTML includes.
 */
function renderTemplate(filePath, stack = []) {
    if (stack.includes(filePath)) {
        throw new Error(
            `Circular HTML include detected:\n${
                [...stack, filePath].join('\n -> ')
            }`
        );
    }

    if (stack.length >= MAX_INCLUDE_DEPTH) {
        throw new Error(
            'Maximum HTML include depth exceeded.'
        );
    }

    const nextStack = [...stack, filePath];

    const source = fs.readFileSync(
        filePath,
        'utf8'
    );

    return source.replace(
        INCLUDE_PATTERN,
        (match, standalonePath, inlinePath) => {
            const relativePath =
                standalonePath ?? inlinePath;

            const templatePath =
                resolveTemplate(relativePath);

            const rendered = renderTemplate(
                templatePath,
                nextStack
            );

            // Inline includes preserve their surrounding
            // whitespace and existing document structure.
            if (standalonePath === undefined) {
                return rendered;
            }

            // Standalone includes consume their directive
            // indentation and original line ending.
            if (rendered.length === 0) {
                return '';
            }

            // Preserve the included template's content.
            if (rendered.endsWith('\n')) {
                return rendered;
            }

            const lineEnding = match.endsWith('\r\n')
                ? '\r\n'
                : match.endsWith('\n')
                    ? '\n'
                    : '';

            return rendered + lineEnding;
        }
    );
}


/**
 * Assemble the frontend into a single HTML document.
 */
function buildFrontend({ checkOnly = false } = {}) {
    const entryPath = resolveTemplate(
        path.relative(FRONTEND_ROOT, ENTRY_FILE)
    );

    const html = renderTemplate(entryPath);

    if (!/^\s*<!DOCTYPE html>/i.test(html)) {
        throw new Error(
            'Application template must begin with an HTML doctype.'
        );
    }

    if (/<!--\s*@include\b/i.test(html)) {
        throw new Error(
            'Unresolved HTML include directive detected.'
        );
    }

    const output = html.trimEnd() + '\n';

    if (checkOnly) {
        console.log(
            '[DevOrbit] Frontend templates validated.'
        );

        return;
    }

    const existing = fs.existsSync(OUTPUT_FILE)
        ? fs.readFileSync(OUTPUT_FILE, 'utf8')
        : null;

    if (existing === output) {
        console.log(
            '[DevOrbit] Frontend is already up to date.'
        );

        return;
    }

    const temporaryFile =
        `${OUTPUT_FILE}.${process.pid}.tmp`;

    let temporaryFileCreated = false;

    try {
        const descriptor = fs.openSync(
            temporaryFile,
            'wx'
        );

        temporaryFileCreated = true;

        try {
            fs.writeFileSync(
                descriptor,
                output,
                'utf8'
            );
        } finally {
            fs.closeSync(descriptor);
        }

        fs.renameSync(
            temporaryFile,
            OUTPUT_FILE
        );

        temporaryFileCreated = false;
    } finally {
        if (
            temporaryFileCreated &&
            fs.existsSync(temporaryFile)
        ) {
            fs.unlinkSync(temporaryFile);
        }
    }

    console.log(
        '[DevOrbit] Frontend build completed.'
    );

    console.log(
        `[DevOrbit] Generated: ${
            path.relative(process.cwd(), OUTPUT_FILE)
        }`
    );
}


// Command-line entry point
if (require.main === module) {
    try {
        buildFrontend({
            checkOnly: process.argv.includes('--check')
        });
    } catch (error) {
        console.error(
            `[DevOrbit] Frontend build failed: ${error.message}`
        );

        process.exitCode = 1;
    }
}

module.exports = {
    buildFrontend
};
