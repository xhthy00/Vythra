import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'

const reference = resolve(process.argv[2] || '../LobsterAI')
const commit = '129c2f0e83e9bdc46fb06c1f61e492a113a9c9d8'
const git = (...args) => execFileSync('git', args, { cwd: reference, encoding: 'utf8', maxBuffer: 8_000_000 })
assert.equal(git('rev-parse', 'HEAD').trim(), commit, 'Reference version changed')
assert.equal(git('status', '--porcelain', '--untracked-files=no').trim(), '', 'Reference has local edits')
const files = git('ls-files', '-z').split('\0').filter(file =>
  file && !/^(?:apps|docs|specs|\.github|\.husky)\//.test(file)
    && !/(^|\/)(AGENTS|CLAUDE)\.md$/.test(file)
    && !['.codexignore', '.env.example'].includes(file))
const adapted = new Set([
  'src/renderer/index.css', 'src/renderer/components/cowork/homeHeadlineFont.test.ts',
  'src/renderer/components/homeShowcase/HomeShowcaseHub.tsx',
  'src/renderer/components/homeShowcase/HomeShowcaseHub.test.ts',
  // Vythra desktop branding, icons, localized copy and default assistant identity.
  'build/icons/mac/icon.icns',
  'build/icons/png/1024x1024.png',
  'build/icons/png/128x128.png',
  'build/icons/png/16x16.png',
  'build/icons/png/24x24.png',
  'build/icons/png/256x256.png',
  'build/icons/png/32x32.png',
  'build/icons/png/48x48.png',
  'build/icons/png/512x512.png',
  'build/icons/png/64x64.png',
  'build/icons/win/icon.ico',
  'companion-composer.html',
  'companion-screenshot.html',
  'desktop-companion.html',
  'dsh-bundles/lobsterai-host/cordis.patch.yml',
  'dsh-bundles/lobsterai-host/plugins/host-tools.mjs',
  'dsh-bundles/lobsterai-host/plugins/persona-scope.mjs',
  'dsh-bundles/lobsterai-host/plugins/shared-state.mjs',
  'public/desktop-companion/pets/danpapa/pet.json',
  'public/desktop-companion/pets/jingyiming/pet.json',
  'public/desktop-companion/pets/liuliuyu/pet.json',
  'public/desktop-companion/pets/qingqingpiao/pet.json',
  'public/desktop-companion/pets/ruanruanxia/pet.json',
  'public/desktop-companion/pets/shaee/pet.json',
  'public/desktop-companion/pets/xingxingxing/pet.json',
  'public/desktop-companion/pets/zhangduoduo/pet.json',
  'public/logo.png',
  'public/oauth/lobsterai-mark.png',
  'public/oauth/lobsterai.webp',
  'public/oauth/qichacha-success.html',
  'public/oauth/qichacha-success.js',
  'resources/error.html',
  'resources/tray/tray-icon-mac.png',
  'resources/tray/tray-icon-mac@2x.png',
  'resources/tray/tray-icon.ico',
  'resources/tray/tray-icon.png',
  'src/main/libs/openclawMemoryFile.ts',
  'src/main/skins/skinPackKit.test.ts',
  'src/main/skins/skinPackKit.ts',
  'src/renderer/assets/agent-avatars/lobster.svg',
  'src/renderer/components/Settings.tsx',
  'src/renderer/components/WelcomeDialog.tsx',
  'src/renderer/components/agent/AgentAvatarIcon.tsx',
  'src/renderer/components/artifacts/ArtifactPreviewCard.tsx',
  'src/renderer/components/cowork/CoworkSessionDetail.tsx',
  'src/renderer/components/desktopCompanion/mascot/LobsterMark.tsx',
  'src/renderer/components/mcp/ConnectorDialog.tsx',
  'src/renderer/components/skin/HomeSkinEmblem.tsx',
  'src/renderer/components/update/AppUpdateBlockingPanel.tsx',
  'src/renderer/components/update/AppUpdateDialog.tsx',
  'src/renderer/components/window/WindowsAppTitleBar.test.ts',
  'src/renderer/services/office/core/officeAgentRunner.ts',
  'src/renderer/services/office/sheet/sheetEditorSession.ts',
  'src/renderer/services/office/sheet/xlsxNotes.ts',
  'src/renderer/store/slices/coworkSlice.ts',
  'src/shared/agent/avatarSelection.test.ts',
  'src/shared/agent/avatarSelection.ts',
  'src/shared/agent/draft.ts',
  'src/shared/computerUse/constants.ts',
  'src/shared/desktopCompanion/copy.ts',
  'src/shared/desktopCompanion/languageToolsCopy.ts',
  'src/shared/homeShowcase/copy.ts',
  'src/shared/imageCreation/copy.ts',
  'src/shared/imageEditing/prompts.ts',
  'src/shared/neteaseMail/copy.ts',
  'src/shared/pptCreation/copy.ts',
  // Application integration.
  'src/renderer/components/Sidebar.tsx', 'src/renderer/components/cowork/CoworkView.tsx',
  'src/renderer/services/auth.ts', 'src/renderer/services/auth.test.ts',
  '.gitattributes', 'electron-builder.json', 'index.html', 'package-lock.json', 'package.json',
  'scripts/electron-builder-config.cjs', 'vite.config.ts', 'tests/channelInstallPolicy.test.ts',
  'src/main/appConstants.ts', 'src/main/i18n.ts', 'src/main/main.ts',
  'src/main/libs/appQuitConfirmation.test.ts', 'src/main/libs/logExportEntries.test.ts',
  'src/main/libs/logExportEntries.ts', 'src/renderer/App.tsx', 'src/renderer/constants/app.ts',
  'src/renderer/services/i18n.ts', 'src/renderer/components/ModelSelector.tsx',
  'src/renderer/components/cowork/ChatLoginExperienceModal.tsx',
  'src/renderer/components/cowork/ModelSwitchConfirmDialog.test.ts',
  'src/renderer/components/login/FirstRunLoginIntroduction.tsx',
  'src/renderer/components/update/AppUpdateBlockingPanel.test.ts',
  'src/renderer/components/update/AppUpdateModal.test.ts',
  'src/renderer/components/window/WindowsAppTitleBar.tsx',
])
const changes = []
for (const file of files) {
  const a = readFileSync(join(reference, file))
  const b = readFileSync(join('desktop', file))
  if (a.equals(b)) continue
  if (!a.includes(0) && !b.includes(0) && a.toString().replaceAll('\r\n', '\n') === b.toString().replaceAll('\r\n', '\n')) continue
  changes.push(file)
}
console.log({ commit, checked: files.length, matched: files.length - changes.length, changes })
assert.deepEqual(changes.filter(file => !adapted.has(file)), [], 'Unexpected divergence')
