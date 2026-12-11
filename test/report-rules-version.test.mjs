// Review, 4 Dec 2026: the pieces kept in mis_report_kept are finished tables built by the rule code of their day, and they
// outlive a release. Each kept piece's key in the database holds the version of that code: a hash of the files the build
// runs (followed through their imports) and of the files that read its inputs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {codeVersion} from '../server/services/report-rules-version.mjs';
import {MANPOWER_RULES} from '../server/routes/manpower-report-api.mjs';

function codeTree(t){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'rules-version-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 fs.mkdirSync(path.join(dir,'shared'));
 const files={
  'build.mjs':"import {rule} from './shared/rule.mjs';\nexport {more} from './shared/more.mjs';\nexport const build=()=>rule();\n",
  'shared/rule.mjs':"export const rule=()=>'red';\n",
  'shared/more.mjs':"export const more=1;\n",
  'reader.mjs':"import {other} from './shared/other.mjs';\nexport const SQL='SELECT 1';\n",
  'shared/other.mjs':"export const other=1;\n",
  'unrelated.mjs':"export const x=1;\n",
 };
 for(const [name,text] of Object.entries(files))fs.writeFileSync(path.join(dir,name),text);
 const at=name=>path.join(dir,name);
 const version=()=>codeVersion({follow:[at('build.mjs')],plain:[at('reader.mjs')],root:dir});
 return {at,version,write:(name,text)=>fs.writeFileSync(at(name),text)};
}

test('the version changes with the build code and every file it imports, and with the plain files, and not with others',t=>{
 const tree=codeTree(t),first=tree.version();
 assert.match(first.version,/^[0-9a-f]{16}$/);
 assert.deepEqual(first.files,['build.mjs','reader.mjs','shared/more.mjs','shared/rule.mjs']);
 tree.write('shared/rule.mjs',"export const rule=()=>'amber';\n");
 assert.notEqual(tree.version().version,first.version,'a rule the build imports changed');
 tree.write('shared/rule.mjs',"export const rule=()=>'red';\n");
 assert.equal(tree.version().version,first.version,'the same code gives the same version');
 tree.write('shared/rule.mjs',"export const rule=()=>'red';\r\n");
 assert.equal(tree.version().version,first.version,'line endings do not count');
 tree.write('reader.mjs',"import {other} from './shared/other.mjs';\nexport const SQL='SELECT 2';\n");
 assert.notEqual(tree.version().version,first.version,'the reader of the inputs changed');
 tree.write('reader.mjs',"import {other} from './shared/other.mjs';\nexport const SQL='SELECT 1';\n");
 tree.write('shared/other.mjs',"export const other=2;\n");
 tree.write('unrelated.mjs',"export const x=2;\n");
 assert.equal(tree.version().version,first.version,'a plain file\'s imports and other files do not count');
});

test('a file that cannot be read gives this process a version of its own, so nothing kept by another is used',t=>{
 const tree=codeTree(t);
 const missing=codeVersion({follow:[tree.at('build.mjs'),tree.at('gone.mjs')],root:path.dirname(tree.at('build.mjs'))});
 assert.match(missing.version,/^unread-/);
 assert.notEqual(missing.version,tree.version().version);
 assert.equal(codeVersion({follow:[tree.at('gone.mjs')]}).version,missing.version,'stable within this process');
});

test('the Manpower rules version covers the worker build code, the Manpower route and the card reads',()=>{
 assert.match(MANPOWER_RULES.version,/^[0-9a-f]{16}$/);
 for(const file of ['server/services/report-builds.mjs','server/rules/manpower-report.mjs','server/rules/manpower-week.mjs','server/rules/attendance-read.mjs',
  'shared/shift-master.mjs','server/routes/manpower-report-api.mjs','server/services/attendance-day-store.mjs'])
  assert.ok(MANPOWER_RULES.files.includes(file),file);
 assert.ok(!MANPOWER_RULES.files.includes('server/routes/hr-master-import.mjs'),'not every file the route imports');
});
