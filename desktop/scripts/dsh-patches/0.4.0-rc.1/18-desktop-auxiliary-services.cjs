const fs = require('node:fs');
const path = require('node:path');

module.exports = {
  description: 'expose DSH report scheduling and review classification to the desktop host',
  apply(root) {
    const exportsByPackage = {
      'dsh-timeline': 'installReports, liveConfig, registerProjection, TimelineStorage',
      'dsh-experimental-auto-review': 'classifyRisk',
    };
    for (const [pkg, symbols] of Object.entries(exportsByPackage)) {
      const file = path.join(root, 'node_modules', '@deepseek-ai', pkg, 'lib/index.js');
      const source = fs.readFileSync(file, 'utf8');
      const marker = `export { ${symbols} };`;
      if (source.includes(marker)) continue;
      for (const symbol of symbols.split(', ')) {
        if (!new RegExp(`(?:function|class|const|var|let) ${symbol}\\b`).test(source)) {
          throw new Error(`Pinned DSH ${pkg} no longer exposes internal ${symbol}`);
        }
      }
      fs.appendFileSync(file, `\n${marker}\n`);
    }
  },
};
