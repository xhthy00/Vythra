// The CLI omits the signed Windows Desktop capture and texture transport.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const hashes = {
  'frame-forwarding.json': '42A70ACBF8CCC6BA4455A1CB5BDBD3BE6157EA94859D69C1E9E664EE55C9E220',
  'frame-forwarding.node': 'E5857B7E44C73E45E554B45C0BEB0E0E2D5AFA437A93F01FD83E62DC7CA49979',
  'shared-texture-hop.node': 'AC8C2703051FA22EDD507CED01EC21E0FC5480813524A29325A121388FF43E36',
  'shared-texture-ingress.node': '4235C59FF07BF9E1F30767CE1E48B074F3FEA68D23E49D6156CD0D2A17F9CFCA',
  'dsh-app-cast-helper.exe': '411EC40B62DEC4E99F5191DEF26FB36C42A795A66224A17C4FA41FC91C2A92A5',
};
function valid(file, hash) {
  return (
    fs.existsSync(file) &&
    crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').toUpperCase() === hash
  );
}
function stage(runtime) {
  const roots = [
    process.env.DSH_DESKTOP_RESOURCES,
    path.join(process.env.LOCALAPPDATA || '', 'Programs/DeepSeek Harness/resources'),
    path.join(process.env.ProgramFiles || '', 'DeepSeek Harness/resources'),
  ].filter(Boolean);
  // Checked in so clean checkouts (including CI) can build Windows without
  // first installing the matching DSH Desktop build.
  const cache = path.join(__dirname, 'native-cache');
  for (const [name, hash] of Object.entries(hashes)) {
    const dir = name.endsWith('.exe')
      ? 'node_modules/@deepseek-ai/dsh-app-cast/native/bin/win32-x64'
      : 'lib/native/win32-x64';
    const target = path.join(runtime, dir, name);
    const cached = path.join(cache, name);
    const source = [
      target,
      cached,
      ...roots.map(root =>
        path.join(root, 'app.asar.unpacked', name.endsWith('.exe') ? 'dsh' : '', dir, name),
      ),
    ].find(file => valid(file, hash));
    if (!source)
      throw new Error(
        'Missing verified rc.4 ' +
          name +
          '. Set DSH_DESKTOP_RESOURCES to DeepSeek Harness rc.4 resources.',
      );
    for (const file of [cached, target]) {
      if (valid(file, hash)) continue;
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.copyFileSync(source, file);
    }
  }
}
module.exports = { stage };
