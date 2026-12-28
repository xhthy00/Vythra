'use strict';

const fs = require('node:fs');
const path = require('node:path');

module.exports = {
  description: 'keep the upstream Git filter safeguards while excluding paths outside sparse checkouts',
  apply(root) {
    const file = path.join(root, 'node_modules/@deepseek-ai/dsh-workspace-changes/lib/index.js');
    const source = fs.readFileSync(file, 'utf8');
    const selection = 'const checkedOut = entries.filter(entry => !entry.startsWith("S ")).map(entry => entry.slice(2));';
    if (source.includes(selection)) return 'sparse workspace snapshot handling already installed';

    const start = source.indexOf('async function renormalize(git, options, overrides, drivers) {');
    const end = source.indexOf('\nasync function snapshotTree(', start);
    if (start === -1 || end === -1) throw new Error('Pinned workspace snapshot renormalization changed');
    let body = source.slice(start, end);
    const replace = (anchor, replacement) => {
      if (body.split(anchor).length !== 2) throw new Error('Pinned workspace snapshot path selection changed');
      body = body.replace(anchor, () => replacement);
    };

    replace('"ls-files",\n\t\t"-z",', '"ls-files",\n\t\t"-t",\n\t\t"-z",');
    replace('if (!files.stdout) return true;', [
      'if (!files.stdout) return true;',
      'const entries = files.stdout.split("\\0");',
      'if (entries.pop() !== "" || entries.some(entry => entry.length < 3 || entry[1] !== " ")) return false;',
      selection,
      'if (!checkedOut.length) return true;',
    ].join('\n\t'));
    replace('stdin: files.stdout', 'stdin: checkedOut.join("\\0") + "\\0"');
    replace('const listed = files.stdout.split("\\0");\n\tconst fields = attrs.stdout.split("\\0");\n\tif (listed.pop() !== "" || fields.pop() !== "" || fields.length !== 3 * listed.length) return false;', [
      'const listed = checkedOut;',
      'const fields = attrs.stdout.split("\\0");',
      'if (fields.pop() !== "" || fields.length !== 3 * listed.length) return false;',
    ].join('\n\t'));
    fs.writeFileSync(file, source.slice(0, start) + body + source.slice(end));
    return 'excluded skip-worktree entries from Git filter renormalization';
  },
};
