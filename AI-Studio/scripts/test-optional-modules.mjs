import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { OPTIONAL_MODULES, normalizeInstalledOptionalModules, isOptionalModuleInstalled } from '../src/optional-modules.js';

assert.deepEqual(OPTIONAL_MODULES.map(item => item.id), ['social-media-studio', 'automation-center']);
assert.deepEqual(normalizeInstalledOptionalModules(undefined), [], 'optional modules must not be installed by default');
assert.deepEqual(normalizeInstalledOptionalModules(['automation-center','social-media-studio','automation-center','unknown']), ['automation-center','social-media-studio']);
assert.equal(isOptionalModuleInstalled('social-media-studio', []), false);
assert.equal(isOptionalModuleInstalled('automation-center', ['automation-center']), true);

const [main, social, navigation, automation, marketplace] = await Promise.all([
  readFile(new URL('../src/main.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/social-studio.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/studio-navigation.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/automation-center.js', import.meta.url), 'utf8'),
  readFile(new URL('../src/plugin-marketplace.js', import.meta.url), 'utf8')
]);
assert.doesNotMatch(main, /import\s*\{\s*mountSocialStudio\s*\}\s*from/, 'Social Studio must be lazy-loaded, not eagerly imported by the main bundle');
assert.match(main, /await import\('\.\/social-studio\.js'\)/);
assert.match(main, /await import\('\.\/automation-center\.js'\)/);
assert.match(main, /installedOptionalModuleIds=normalizeInstalledOptionalModules/);
assert.match(main, /data-optional-module-action/);
assert.match(social, /return \(\) => \{/,'Social Studio must provide an uninstall cleanup');
assert.match(automation, /confirm\(/,'Automation Center must require user confirmation before running a workflow');
assert.match(automation, /scanPrompt\(item\.prompt, 'automation-workflow'\)/,'Automation Center must scan workflow prompts with AgentShield');
assert.match(automation, /Dosya, terminal, ağ aracı veya bilgisayar kontrolü eylemi başlatma/);
assert.match(navigation, /aistudio:optional-modules-changed/,'Optional navigation must follow installed module state');
assert.match(main, /list.querySelector\('\.plugin-built-in-modules'\)\?\.remove\(\)/,'the Plugin Market must replace rather than duplicate official optional module cards on each render');
assert.match(main, /pluginMarketplaceList/);
console.log('Optional Plugin Market module tests passed.');
