import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import {
  PLUGIN_REPOSITORY_CATALOG,
  getPluginRepositoryArchiveUrl,
  getPluginRepositoryById,
  isAllowedPluginRepositoryDownload,
  extractPluginMarketplaceArchive
} from '../src/plugin-marketplace.js';

assert.equal(PLUGIN_REPOSITORY_CATALOG.length, 33, 'REA plus the 32 screenshot repositories must be listed');
assert.equal(PLUGIN_REPOSITORY_CATALOG[0].id, 'rea-companion', 'REA must be the first and featured entry');
assert.equal(PLUGIN_REPOSITORY_CATALOG.filter(item => item.repository).length, 32, 'Exactly 32 GitHub repositories must be downloadable');
assert.equal(new Set(PLUGIN_REPOSITORY_CATALOG.map(item => item.id)).size, 33, 'Catalog IDs must be unique');
assert.equal(new Set(PLUGIN_REPOSITORY_CATALOG.filter(item => item.repository).map(item => item.repository.toLowerCase())).size, 32, 'Repository sources must be unique');

for (const item of PLUGIN_REPOSITORY_CATALOG.filter(item => item.repository)) {
  assert.match(item.repository, /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, item.id + ' must use an owner/repository source');
  assert.match(item.sourceUrl, /^https:\/\/github\.com\//, item.id + ' must use GitHub as its source');
  const archive = getPluginRepositoryArchiveUrl(item.id);
  assert.match(archive, /^https:\/\/github\.com\/.+\/archive\/refs\/heads\/.+\.zip$/, item.id + ' must have a valid ZIP URL');
  assert.equal(isAllowedPluginRepositoryDownload(item.id, archive), true);
  assert.equal(isAllowedPluginRepositoryDownload(item.id, item.sourceUrl), false);
}
assert.equal(getPluginRepositoryArchiveUrl('rea-companion'), null, 'REA must not be misrepresented as a GitHub ZIP');
assert.equal(getPluginRepositoryArchiveUrl('../other-repo'), null, 'Unknown repository IDs must not produce download URLs');
assert.equal(getPluginRepositoryArchiveUrl('https://example.com'), null, 'External arbitrary URLs must not produce download URLs');
assert.equal(getPluginRepositoryById('rea-companion').docsUrl, 'https://rea.vaked.dev/get-started/');
assert.equal(getPluginRepositoryById('karpathy-skills').community, true, 'Third-party Karpathy skill bundle must be marked community-made');
assert.equal(getPluginRepositoryById('rtk').branch, 'develop', 'RTK branch must be explicit');
assert.equal(getPluginRepositoryById('wshobson-agents').archived, false, 'Current wshobson agents repo must not be marked archived');
assert.equal(getPluginRepositoryById('mattpocock-skills').repository, 'mattpocock/skills');
assert.equal(getPluginRepositoryById('beads').repository, 'steveyegge/beads');

const archiveBytes = zipSync({
  'skills-main/skills/example/SKILL.md': strToU8('---\nname: Example Skill\ndescription: A test skill\nstage: all\n---\n# Example Skill\nUse a clear test-first workflow.'),
  'skills-main/ai-studio.plugins.json': strToU8(JSON.stringify({format:'ai-studio-prompts-v1',plugins:[{name:'Test Prompt',prompt:'Help with {{gorev}}'}]})),
  'skills-main/scripts/install.js': strToU8('throw new Error("must never run");'),
  'skills-main/README.md': strToU8('# Sample repository'),
  'skills-main/agents/reviewer.md': strToU8('---\nname: Reviewer\n---\n# Reviewer Agent\nReview changes for correctness and tests.')
});
const extracted = extractPluginMarketplaceArchive(archiveBytes, 'anthropic-skills');
assert.equal(extracted.skills.length, 1, 'Only SKILL.md files should be extracted');
assert.match(extracted.skills[0].content, /test-first workflow/);
assert.equal(extracted.prompts.length, 2, 'Explicit manifest and agents/*.md prompts should be imported');
assert.equal(extracted.prompts[0].name, 'Test Prompt');
assert.equal(extracted.prompts[1].name, 'Reviewer Agent');
assert.match(extracted.prompts[1].prompt, /correctness and tests/);
assert.ok(extracted.ignoredFiles >= 2, 'Scripts and unrelated files must remain unexecuted and ignored');

assert.throws(() => extractPluginMarketplaceArchive(archiveBytes, 'superpowers'), /ait görünmüyor/, 'ZIP must match the selected repository');
assert.throws(() => extractPluginMarketplaceArchive(new Uint8Array(), 'anthropic-skills'), /boş/);
assert.throws(() => extractPluginMarketplaceArchive(new Uint8Array(20 * 1024 * 1024 + 1), 'anthropic-skills'), /20 MB/);
assert.throws(() => extractPluginMarketplaceArchive(archiveBytes, 'rea-companion'), /kurulum için uygun değil/);
assert.throws(() => extractPluginMarketplaceArchive(archiveBytes, 'repomix'), /kurulum için uygun değil/);
console.log('Plugin marketplace contract passed: repository allowlist, archive identity, text-only Skill import, explicit prompt manifest and safe non-execution.');
