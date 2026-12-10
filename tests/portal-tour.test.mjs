import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
test('the retired portal tour has no script, styles, startup hook or replay button',()=>{
 const source=readFileSync(new URL('../public/migration/index.html',import.meta.url),'utf8');assert.doesNotMatch(source,/portal-tour|portalTour|data-tour-user/);assert.equal(existsSync(new URL('../public/portal-tour.js',import.meta.url)),false);assert.equal(existsSync(new URL('../public/portal-tour.css',import.meta.url)),false);
});
