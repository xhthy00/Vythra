'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

async function verifyPatchedTools(runtime) {
  const load = name => import(pathToFileURL(path.join(runtime, 'node_modules', '@deepseek-ai', name, 'lib/index.js')).href);
  const { fileOperation } = await load('dsh-util-file-operations');
  const pwsh = await load('dsh-tool-pwsh');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'dsh-patched-tools-'));
  try {
    const file = path.join(dir, 'sample.txt');
    const original = 'original text';
    await fs.writeFile(file, original + '\r\n');
    const edit = (oldString, newString, expected) => fileOperation({
      op: 'edit', path: file, display: 'sample.txt', expected,
      edit: { oldString, newString, replaceAll: false },
    }, { fs, path });
    const before = await fs.stat(file, { bigint: true });
    const unchanged = await edit(original, original);
    assert.equal(unchanged.before, unchanged.after);
    assert.equal((await fs.stat(file, { bigint: true })).ctimeNs, before.ctimeNs);
    await assert.rejects(edit('1: original text', 'changed'), {
      code: 'FS_EDIT_NOT_FOUND', message: /Possible match near line 1/,
    });
    await edit(original, 'changed', unchanged.version);
    await assert.rejects(edit('changed', original, unchanged.version), { code: 'FS_STALE_VERSION' });
    assert.equal(await fs.readFile(file, 'utf8'), 'changed\r\n');

    // Only exercise rejection paths. No shell executor is installed.
    let tool;
    let cwd = dir;
    const ctx = {
      shell: {},
      tools: { register(definition) { tool = definition; } },
      workingDirectory: { ensure: async () => cwd },
      systemPrompt: { section() {}, getSectionOrder: () => 0 },
    };
    pwsh.apply(ctx, { enableRunInBackground: false });
    const args = { command: 'Get-Location', description: 'Report current directory' };
    const exec = { agent: {}, arguments: args, signal: new AbortController().signal };
    assert.equal(await tool[Symbol.for('lobsterai.pwshApproval.v1')](exec), dir);
    await assert.rejects(tool.execute({ ...args, command: 'Get-Date' }, exec), /arguments changed after approval/);
    cwd = path.dirname(dir);
    await assert.rejects(tool.execute(args, exec), /working directory changed after approval/);

    // rc.4 keeps description in the model schema but accepts calls without it.
    const bash = await load('dsh-tool-bash');
    bash.apply({ ...ctx, inject() {} }, { enableRunInBackground: false });
    assert.deepEqual(tool.parameters.required, ['description', 'command']);
    cwd = dir;
    const command = { command: 'pwd' };
    const call = { ...exec, arguments: command };
    assert.equal(await tool[Symbol.for('lobsterai.bashApprovalWorkdir.v1')](call), dir);
    assert.equal(tool[Symbol.for('lobsterai.bashEscalationArguments.v1')](call), true);
    await assert.rejects(tool.execute({ command: 'date' }, call), /arguments changed after sandbox approval/);
    cwd = path.dirname(dir);
    await assert.rejects(tool.execute(command, call), /working directory changed after approval/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

module.exports = { verifyPatchedTools };
