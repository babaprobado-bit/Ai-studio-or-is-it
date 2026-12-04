import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const [html,ui,nav,computer,sidebar]=await Promise.all([
 readFile(new URL('index.html',root),'utf8'),readFile(new URL('src/ui-refresh.css',root),'utf8'),
 readFile(new URL('src/workspace-ui.js',root),'utf8'),readFile(new URL('src/computer-control.js',root),'utf8'),readFile(new URL('src/studio-navigation.js',root),'utf8')
]);
assert.match(ui,/#workspaceNav\{position:fixed;inset:auto 0 0/,'Android navigation must be bottom-fixed');
assert.match(ui,/@media\(min-width:900px\)[\s\S]*grid-template-areas:/,'Desktop must use a sidebar/workspace layout');
assert.match(ui,/background:#0d1526!important;color:var\(--text\)!important/,'Sidebar must remain dark');
assert.match(ui,/background:#111a2d!important;color:var\(--text\)!important/,'Plugin dialog must remain dark');
for(const id of ['pcPermissionAgent','pcPermissionScreen','pcPermissionMouse','pcPermissionKeyboard','pcPermissionText'])assert.match(html,new RegExp('id=\"'+id+'\"'));
assert.match(html,/AI STUDIO · COMPUTER CONTROL/);assert.doesNotMatch(html,/POCKETPC AI · DESKTOP VIEW/);
assert.match(nav,/\['agents','Ajanlar'/);assert.doesNotMatch(nav,/\['social'|\['automation'/);assert.match(sidebar,/ECC Skills/);assert.match(sidebar,/Agent Orchestrator/);assert.match(sidebar,/Plugin Market & MCP/);assert.match(nav,/Social Media Studio/);assert.match(nav,/Automation Center/);
assert.match(html,/Varsayılan kurulumda bulunmuyor/);assert.doesNotMatch(sidebar,/Creator Studio|Automation Center/);assert.match(nav,/göreve özel ajanlar ekle ve görev dağılımını kendin değiştir/i);
assert.match(computer,/requireComputerPermission\('screen'\)/);assert.match(computer,/requireComputerPermission\(permissionForTool\(tool\),proposal.permissionAgentId/);assert.match(computer,/permissionAgentId};/);
console.log('Product UI contract passed: mobile navigation, desktop workspace, dark theme, separate product identity, and per-agent computer permissions.');
