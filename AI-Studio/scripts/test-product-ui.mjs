import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const [html,ui,nav,computer,sidebar,hub,main,pocketShell]=await Promise.all([
 readFile(new URL('index.html',root),'utf8'),readFile(new URL('src/ui-refresh.css',root),'utf8'),
 readFile(new URL('src/workspace-ui.js',root),'utf8'),readFile(new URL('src/computer-control.js',root),'utf8'),readFile(new URL('src/studio-navigation.js',root),'utf8'),
 readFile(new URL('src/ai-power-hub.js',root),'utf8'),readFile(new URL('src/main.js',root),'utf8'),
 readFile(new URL('src/pocketpc-shell.css',root),'utf8')
]);
assert.match(ui,/#workspaceNav\{position:fixed;inset:auto 0 0/,'Android navigation must be bottom-fixed');
assert.match(ui,/@media\(min-width:900px\)[\s\S]*grid-template-areas:/,'Desktop must use a sidebar/workspace layout');
assert.match(ui,/background:#0d1526!important;color:var\(--text\)!important/,'Sidebar must remain dark');
assert.match(ui,/background:#111a2d!important;color:var\(--text\)!important/,'Plugin dialog must remain dark');
for(const id of ['pcPermissionAgent','pcPermissionScreen','pcPermissionMouse','pcPermissionKeyboard','pcPermissionText'])assert.match(html,new RegExp('id=\"'+id+'\"'));
assert.match(html,/<title>PocketPC<\/title>/);assert.match(html,/POCKETPC · LIVE DESKTOP/);assert.match(html,/AI STUDIO EKLENTİSİ/);
assert.match(nav,/\['agents','Ajanlar'/);assert.doesNotMatch(nav,/\['social'|\['automation'/);assert.match(sidebar,/ECC Skills/);assert.match(sidebar,/Agent Orchestrator/);assert.match(sidebar,/Plugin Market & MCP/);assert.match(nav,/Social Media Studio/);assert.match(nav,/Automation Center/);
assert.match(sidebar,/const OPTIONAL_NAV/);assert.match(sidebar,/'social-media-studio'/);assert.match(sidebar,/'automation-center'/);assert.match(sidebar,/installedOptionalModules\.map/);assert.match(nav,/göreve özel ajanlar ekle ve görev dağılımını kendin değiştir/i);
assert.match(computer,/requireComputerPermission\('screen'\)/);assert.match(computer,/requireComputerPermission\(permissionForTool\(tool\),proposal.permissionAgentId/);assert.match(computer,/permissionAgentId};/);
assert.match(computer,/aistudio:computer-agent-request/,'Agent Orchestrator must be able to route a task to the computer-control agent');
assert.match(html,/value="orchestrator"/,'Agent Orchestrator must have its own permission profile');
assert.match(html,/value="optimizer"/,'Performance expert must have a dedicated computer permission profile');
assert.match(hub,/id="swarmComputerAgent"/,'AI Power Hub must allow choosing the specialist requesting computer access');
assert.match(main,/selectAgentWorkflow/,'AI Power Hub role selection must be imported from the task orchestrator');
assert.match(computer,/optimizer.*documenter.*integrator.*ux.*reliability.*auditor/,'All expert profiles must be recognized by the computer-control bridge');
assert.doesNotMatch(html,/PocketPC ayrı üründür/,'PocketPC is the main product, not a computer panel inside AI Studio');
assert.match(nav,/pocketpcWorkspace/,'PocketPC composite screen is the primary workspace');
assert.match(nav,/aiStudioPlugin/,'AI Studio is a secondary plugin route');
assert.match(main,/collaborativeAgentMode/,'Normal chat routes through collaborative agents by default');
assert.match(main,/runAgentSwarm/,'Collaborative chat uses the multi-agent swarm');
assert.ok(main.includes("go('pocketpcWorkspace')"),'PocketPC composite home must be selected after application initialization');
assert.ok(pocketShell.includes('grid-template-columns:minmax(0,1.55fr) minmax(340px,.92fr)'),'Desktop home must show computer view beside chat');
assert.ok(pocketShell.includes('@media(max-width:999px)'),'Mobile layout breakpoint must exist');
assert.ok(pocketShell.includes('grid-template-columns:1fr'),'Mobile home must stack computer view and chat');
assert.ok(pocketShell.includes('main>#computerControl.active{grid-column:1;grid-row:1'),'Computer view must be the first mobile pane');
assert.ok(pocketShell.includes('main>#chat.active{grid-column:1;grid-row:2'),'Chat must appear below computer view on mobile');
console.log('Product UI contract passed: mobile navigation, desktop workspace, dark theme, separate product identity, and per-agent computer permissions.');
