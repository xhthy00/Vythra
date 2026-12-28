const fs = require('node:fs');
const path = require('node:path');
const esbuild = require('esbuild');
const { stage } = require('./native.cjs');
const dist = path.resolve(__dirname, '../dist-electron');
const runtime = path.resolve(__dirname, '../vendor/dsh-runtime/current');
const common = { bundle: true, target: 'chrome150', logLevel: 'warning', external: ['electron'] };

async function prepare(root) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return;
  const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json')));
  if (!['0.3.0-rc.4', '0.4.0-rc.1'].includes(version)) {
    throw new Error('Review Desktop GPU ABI before changing DSH version');
  }
  stage(root);
  const host = path.join(root, 'lib/vythra-texture-host.mjs');
  const code = esbuild.transformSync(
    fs.readFileSync(path.join(__dirname, 'upstream/host.ts'), 'utf8'),
    { loader: 'ts', format: 'esm', target: 'node24' },
  ).code;
  if (!fs.existsSync(host) || fs.readFileSync(host, 'utf8') !== code) fs.writeFileSync(host, code);
}

async function compile() {
  if (process.platform !== 'win32' || process.arch !== 'x64' || !fs.existsSync(runtime)) return;
  await prepare(runtime);
  const modules = path.join(runtime, 'node_modules');
  const src = name => path.join(modules, '@deepseek-ai', name, 'src/client');
  await esbuild.build({
    ...common,
    entryPoints: [path.join(__dirname, 'upstream/shared-texture/main.ts')],
    platform: 'node',
    format: 'cjs',
    outfile: path.join(dist, 'appCastBridge.cjs'),
    nodePaths: [modules],
    define: { 'import.meta.url': '__filename' },
  });
  const compat = path.join(__dirname, 'compat.jsx');
  const output = await esbuild.build({
    ...common,
    entryPoints: [path.join(__dirname, 'preview.jsx')],
    platform: 'browser',
    format: 'iife',
    jsx: 'automatic',
    minify: true,
    write: false,
    nodePaths: [modules],
    outfile: 'preview.js',
    loader: { '.module.css': 'local-css', '.svg': 'dataurl' },
    define: { 'process.env.NODE_ENV': '"production"' },
    alias: {
      cast: src('dsh-app-cast'),
      frames: src('dsh-frame-forwarding'),
      animations: src('dsh-cua-animations'),
      '@deepseek-ai/dsh-client-store': compat,
      '@deepseek-ai/dsh-client-ui-primitives/client': compat,
    },
    plugins: [
      {
        name: 'react18-ref-cleanup',
        setup(build) {
          build.onResolve({ filter: /^\.\/presenters\.ts$/ }, () => ({
            path: path.join(__dirname, 'presenter.js'),
          }));
          build.onLoad({ filter: /[\\/]Panel\.tsx$/ }, ({ path: file }) => {
            // The upstream ref callback returns a React 19 disposer. React 18 needs an effect.
            const source = fs.readFileSync(file, 'utf8');
            const before =
              'const [connect] = useState(() => (element: HTMLDivElement) => attach(element, media, setError))';
            if (!source.includes(before)) throw new Error('Review updated App Cast panel mount');
            return {
              loader: 'tsx',
              contents: source.replace(
                before,
                'const connect = useRef<HTMLDivElement>(null); useEffect(() => attach(connect.current!, media, setError), [media.rx, attach])',
              ),
            };
          });
        },
      },
    ],
  });
  const js = output.outputFiles.find(f => f.path.endsWith('.js')).text;
  const css = output.outputFiles.find(f => f.path.endsWith('.css')).text;
  // Electron sandboxed preloads cannot require local modules. Keep this bundle in the
  // isolated world of the product window only, never in guest browser views.
  const bundle =
    ';if(process.isMainFrame){const castCss=' + JSON.stringify(css) + ';\n' + js + '\n}\n';
  return bundle;
}
module.exports = { compile };
if (require.main === module)
  (process.argv[2]
    ? prepare(path.resolve(process.argv[2]))
    : compile().then(code => {
        if (code) fs.writeFileSync(path.join(dist, 'appCastPreload.js'), code);
      })
  ).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
