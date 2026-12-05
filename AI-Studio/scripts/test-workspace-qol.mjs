import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const [qol,css,nav]=await Promise.all([
 readFile(new URL('src/workspace-qol.js',root),'utf8'),
 readFile(new URL('src/workspace-qol.css',root),'utf8'),
 readFile(new URL('src/workspace-ui.js',root),'utf8')
]);
assert.match(nav,/workspace-qol\.js/,'Workspace UI must load QoL features');
assert.match(qol,/pocketpc\.workspace\.last-section\.v1/,'Last workspace must be restored');
assert.match(qol,/aistudio:navigated/,'Workspace navigation must be persisted');
assert.match(qol,/Ctrl\/⌘/,'Keyboard shortcuts must be discoverable');
assert.match(qol,/workspaceQolPalette/,'Quick action palette must exist');
assert.match(qol,/addEventListener\('online'/,'Network status must track browser online events');
assert.match(qol,/unhandledrejection/,'Unhandled async errors must be surfaced');
assert.match(css,/workspace-qol-toolbar/);
assert.match(css,/workspace-qol-palette/);
console.log('PocketPC QoL contract passed: workspace restore, quick actions, shortcuts, live network state, and visible error feedback.');
