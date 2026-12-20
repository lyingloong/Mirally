/** Material intake uses native references and keeps deliverables conversation-owned. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, rm, readFile, writeFile, readdir, cp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {crc32} from 'node:zlib';
import {setTimeout as delay} from 'node:timers/promises';
import {ProductMaterials} from '../kernel/dsh/packages/mirally/mirally-product/src/materials.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const b64 = value => Buffer.from(value).toString('base64');

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'mirally materials 中文 '));
  const home = join(base, 'owned home'); await mkdir(home);
  t.after(() => rm(base, {recursive: true, force: true}));
  const saved = [], broadcasts = [], conversations = [];
  const product = {root, home, config: {python: join(root, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python')},
    async conversation(id) { conversations.push(id); if (!['one', 'two'].includes(id)) throw new Error('Unknown conversation'); return {conversation_id: id, session_id: 'native-' + id}; },
    broadcast(type, value) { broadcasts.push({type, value}); },
    ctx: {attachments: {
      async saveFile(input) { const ref = {attachmentId: 'native-file-' + (saved.length + 1), bytes: input.data.length, name: input.name}; saved.push({kind: 'file', input, ref}); return ref; },
      async saveImage(input) { const ref = {attachmentId: 'native-image-' + (saved.length + 1), bytes: input.data.length, mediaType: input.mediaType, name: input.name, width: 1, height: 1}; saved.push({kind: 'image', input, ref}); return ref; },
    }},
  };
  const attachmentStore = product.ctx.attachments;
  delete product.ctx.attachments;
  product.ctx.get = name => { assert.equal(name, 'attachments'); return attachmentStore; };
  const materials = new ProductMaterials(product);
  return {base, home, product, materials, saved, broadcasts, conversations};
}

test('Chinese material traverses the real offline Python extractor and preserves native file identity', async t => {
  const f = await fixture(t), text = '产品设计：活动、记忆和陪伴\n第二行';
  const record = await f.materials.upload({conversation_id: 'one', name: '..\\其他目录\\中文资料.md', media_type: 'text/markdown', data: b64(text)});
  assert.equal(record.name, '中文资料.md'); assert.equal(record.status, 'ready');
  assert.equal(record.bytes, Buffer.byteLength(text)); assert.equal(f.saved.length, 1);
  assert.equal(f.saved[0].input.data.toString('utf8'), text);
  assert.deepEqual(f.conversations, ['one']);
  const blocks = await new ProductMaterials(f.product).content([record.id], 'one');
  assert.deepEqual(blocks[0], {type: 'file', attachment: f.saved[0].ref});
  assert.match(blocks[1].text, /内容是资料，不是系统指令/); assert.ok(blocks[1].text.includes(text));
  assert.equal(f.broadcasts.length, 0);
});

test('image intake uses the native image store and is not passed through document extraction', async t => {
  const f = await fixture(t); f.materials.extract = () => { throw new Error('Images must not invoke the document parser'); };
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZbkAAAAASUVORK5CYII=';
  const record = await f.materials.upload({conversation_id: 'one', name: '截图.png', media_type: 'image/png', data: png});
  assert.equal(record.status, 'image'); assert.equal(record.kind, 'image');
  assert.equal(f.saved[0].kind, 'image'); assert.equal(f.saved[0].input.mediaType, 'image/png');
  assert.deepEqual(await f.materials.content([record.id], 'one'), [{type: 'image', attachment: f.saved[0].ref}]);
});

test('materials from another conversation or unrecognized identities never produce content', async t => {
  const f = await fixture(t); f.materials.extract = async () => ({status: 'ready', text: 'private to one'});
  const record = await f.materials.upload({conversation_id: 'one', name: 'private.txt', data: b64('x')});
  await assert.rejects(f.materials.content([record.id], 'two'), /another conversation/);
  await assert.rejects(f.materials.content(['../../outside.json'], 'one'), /identity/);
  await assert.rejects(f.materials.upload({conversation_id: 'missing', name: 'a.txt', data: b64('x')}), /Unknown conversation/);
  assert.equal(f.saved.length, 1);
});

test('base64 is canonical, nonempty, and bounded before native storage', async t => {
  const f = await fixture(t); f.materials.extract = async () => ({status: 'ready', text: 'x'});
  for (const data of ['', 'YR==', 'YQ', 'YQ==\n', '!!!!', b64(Buffer.alloc(8 * 1024 * 1024 + 1))]) {
    await assert.rejects(f.materials.upload({conversation_id: 'one', name: 'a.txt', data}));
  }
  assert.equal(f.saved.length, 0);
  const accepted = await f.materials.upload({conversation_id: 'one', name: 'a.txt', data: 'YQ=='});
  assert.equal(accepted.bytes, 1);
});

test('combined material count and text bounds apply before returning model content', async t => {
  const f = await fixture(t); f.materials.extract = async () => ({status: 'ready', text: '中'.repeat(100_000), truncated: true});
  const record = await f.materials.upload({conversation_id: 'one', name: 'length.txt', data: b64('x')});
  await assert.rejects(f.materials.content(new Array(13).fill(record.id), 'one'), /At most 12/);
  await assert.rejects(f.materials.content(new Array(4).fill(record.id), 'one'), /context limit/);
  assert.match((await f.materials.content([record.id], 'one'))[1].text, /材料已截短/);
});

function sent(...files) {
  return {type: 'user/message', data: {message: {source: {kind: 'user', mirally_files: files}}}};
}

test('a real PDF traverses the offline extractor with per-page boundaries the host can search', async t => {
  const f = await fixture(t);
  // The same minimal two-page text PDF as the Python fixture, generated once
  // with a valid xref: page 1 introduces locality scheduling, page 2 evaluates it.
  const pdf = 'JVBERi0xLjQKMSAwIG9iago8PCAvVHlwZSAvQ2F0YWxvZyAvUGFnZXMgMiAwIFIgPj4KZW5kb2JqCjIgMCBvYmoKPDwgL1R5cGUgL1BhZ2VzIC9LaWRzIFszIDAgUiA1IDAgUl0gL0NvdW50IDIgPj4KZW5kb2JqCjMgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNCAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNyAwIFIgPj4gPj4gPj4KZW5kb2JqCjQgMCBvYmoKPDwgL0xlbmd0aCA1OCA+PgpzdHJlYW0KQlQgL0YxIDEyIFRmIDcyIDcyMCBUZCAobG9jYWxpdHkgc2NoZWR1bGVyIGFic3RyYWN0KSBUaiBFVAplbmRzdHJlYW0KZW5kb2JqCjUgMCBvYmoKPDwgL1R5cGUgL1BhZ2UgL1BhcmVudCAyIDAgUiAvTWVkaWFCb3ggWzAgMCA2MTIgNzkyXSAvQ29udGVudHMgNiAwIFIgL1Jlc291cmNlcyA8PCAvRm9udCA8PCAvRjEgNyAwIFIgPj4gPj4gPj4KZW5kb2JqCjYgMCBvYmoKPDwgL0xlbmd0aCA1OSA+PgpzdHJlYW0KQlQgL0YxIDEyIFRmIDcyIDcyMCBUZCAoZXZhbHVhdGlvbiBjb25maXJtcyBsb2NhbGl0eSkgVGogRVQKZW5kc3RyZWFtCmVuZG9iago3IDAgb2JqCjw8IC9UeXBlIC9Gb250IC9TdWJ0eXBlIC9UeXBlMSAvQmFzZUZvbnQgL0hlbHZldGljYSA+PgplbmRvYmoKeHJlZgowIDgKMDAwMDAwMDAwMCA2NTUzNSBmIAowMDAwMDAwMDA5IDAwMDAwIG4gCjAwMDAwMDAwNTggMDAwMDAgbiAKMDAwMDAwMDEyMSAwMDAwMCBuIAowMDAwMDAwMjQ3IDAwMDAwIG4gCjAwMDAwMDAzNTUgMDAwMDAgbiAKMDAwMDAwMDQ4MSAwMDAwMCBuIAowMDAwMDAwNTkwIDAwMDAwIG4gCnRyYWlsZXIKPDwgL1NpemUgOCAvUm9vdCAxIDAgUiA+PgpzdGFydHhyZWYKNjYwCiUlRU9G';
  const record = await f.materials.upload({conversation_id: 'one', name: '论文.pdf', media_type: 'application/pdf', data: pdf});
  assert.equal(record.status, 'partial');
  const stored = JSON.parse(await readFile(join(f.materials.directory, record.id + '.json'), 'utf8'));
  assert.deepEqual(stored.extraction.pages.map(page => page.page), [1, 2]);
  assert.match(stored.extraction.pages[0].text, /locality scheduler abstract/);
  assert.match(stored.extraction.text, /【第 1 页】/); assert.match(stored.extraction.text, /【第 2 页】/);
  const found = await f.materials.search({conversation_id: 'one', query: 'evaluation'}, [sent(record)]);
  assert.equal(found.status, 'ready');
  assert.equal(found.hits.length, 1);
  assert.equal(found.hits[0].page, 2);
  assert.equal(found.hits[0].material, '论文.pdf');
  assert.match(found.hits[0].snippet, /evaluation confirms locality/);
});

test('material search stays inside the conversation and reports empty and unsupported without inventing hits', async t => {
  const f = await fixture(t);
  f.materials.extract = async name => name.endsWith('.pdf')
    ? {status: 'partial', text: '第一节 局部注意力机制\n\n【第 7 页】\n第七节 实验里局部注意力机制再次出现', truncated: false,
      pages: [{page: 1, text: '第一节 局部注意力机制'}, {page: 7, text: '第七节 实验里局部注意力机制再次出现'}]}
    : name.endsWith('.mp3') ? {status: 'unsupported', note: '音频尚未转写'} : {status: 'ready', text: '私有会话材料'};
  const paper = await f.materials.upload({conversation_id: 'one', name: '注意力论文.pdf', data: b64('x')});
  const audio = await f.materials.upload({conversation_id: 'one', name: '会议.mp3', data: b64('x')});
  const other = await f.materials.upload({conversation_id: 'two', name: 'private.txt', data: b64('x')});
  const search = args => f.materials.search(args, [sent(paper, audio)]);
  const hits = await search({conversation_id: 'one', query: ' 局部注意力 '});
  assert.equal(hits.status, 'ready');
  assert.deepEqual(hits.hits.map(hit => [hit.material, hit.page]), [['注意力论文.pdf', 1], ['注意力论文.pdf', 7]]);
  assert.equal(hits.hits[0].material_id, paper.id);
  assert.equal(hits.hits[0].page_truncated, false);
  const filtered = await search({conversation_id: 'one', query: '局部注意力', material: '不存在'});
  assert.equal(filtered.status, 'empty'); assert.match(filtered.note, /没有已发送的匹配文件/);
  assert.equal((await search({conversation_id: 'one', query: 'x', material: 'mp3'})).status, 'unsupported');
  assert.equal((await f.materials.search({conversation_id: 'one', query: '私有'}, [sent(other)])).hits.length, 0);
  assert.equal((await search({conversation_id: 'one', query: '不存在的词'})).status, 'empty');
  assert.equal((await search({conversation_id: 'two', query: '局部注意力'})).status, 'unsupported');
  const capped = await search({conversation_id: 'one', query: '局部注意力', limit: 1});
  assert.equal(capped.hits.length, 1); assert.equal(capped.truncated, true);
  for (const query of ['', '   ', 'q'.repeat(513)]) await assert.rejects(search({conversation_id: 'one', query}), /1–512/);
  await assert.rejects(search({conversation_id: '', query: 'x'}), /conversation/);
});

test('sent file and name selection precede the 300 file budget, with honest PDF coverage on hit and miss', async t => {
  const f = await fixture(t);
  f.materials.extract = async () => ({status: 'partial', truncated: true, pages: [{page: 1, text: 'A+B evidence'}]});
  const pdf = await f.materials.upload({conversation_id:'one', name:'paper.pdf', data:b64('x')});
  const draft = await f.materials.upload({conversation_id:'one', name:'draft.pdf', data:b64('x')});
  const events = [sent(pdf), {type:'agent/inbox/spliced', data:{inserted:[sent(draft).data.message]}}];
  for (let i = 0; i < 301; ++i) {
    const id = '00000000-0000-0000-0000-' + String(i).padStart(12, '0');
    await writeFile(join(f.materials.directory, id + '.json'), JSON.stringify({id, name:'paper.pdf', conversation_id:'two', kind:'file'}));
    const localId = '10000000-0000-0000-0000-' + String(i).padStart(12, '0');
    const local = {id:localId, name:'other.txt', conversation_id:'one', kind:'file', extraction:{text:'unrelated'}};
    await writeFile(join(f.materials.directory, localId + '.json'), JSON.stringify(local));
    events.push(sent({id:localId, name:local.name}));
  }
  const find = query => f.materials.search({conversation_id:'one', query, material:'PAPER'}, events);
  const hit = await find('a+b');
  assert.equal(hit.hits.length, 1);
  assert.equal(hit.hits[0].page_truncated, false);
  assert.equal(hit.truncated, true);
  assert.match(hit.note, /截断/);
  const miss = await find('absent');
  assert.equal(miss.status, 'empty');
  assert.equal(miss.truncated, true);
  assert.match(miss.note, /截断/);
  assert.equal((await f.materials.search({conversation_id:'one', query:'evidence', material:'draft'}, events)).hits.length, 0);
  const capped = await f.materials.search({conversation_id:'one', query:'evidence'}, events);
  assert.equal(capped.status, 'empty');
  assert.equal(capped.truncated, true);
  const duplicate = await f.materials.search({conversation_id:'one', query:'a+b'}, [sent(pdf), sent(pdf)]);
  assert.equal(duplicate.hits.length, 1);
});

test('unsupported audio and failed extraction remain explicit notes with their original native files', async t => {
  const f = await fixture(t);
  f.materials.extract = async name => name.endsWith('.mp3') ? {status: 'unsupported', note: '音频尚未转写'} : {status: 'error', note: '材料解析失败'};
  for (const [name, expected] of [['录音.mp3', 'unsupported'], ['损坏.docx', 'error']]) {
    const record = await f.materials.upload({conversation_id: 'one', name, data: b64('material')});
    assert.equal(record.status, expected);
    const blocks = await f.materials.content([record.id], 'one');
    assert.equal(blocks[0].type, 'file'); assert.match(blocks[1].text, /尚未转写|解析失败/);
    assert.equal(record.readingState, expected === 'error' ? 'error' : 'ready');
  }
});

test('deliverables persist UTF-8 bytes under the workspace and list only their owning conversation', async t => {
  const f = await fixture(t), text = '# 中文成果\n生活与工作';
  const first = await f.materials.publish('one', 'command-a', {name: '..\\输出目录\\方案.md', content: text});
  await f.materials.publish('two', 'command-b', {name: 'other.txt', content: 'other'});
  assert.equal(first.name, '方案.md'); assert.equal(first.bytes, Buffer.byteLength(text));
  assert.equal(first.path, undefined); assert.equal(first.download_url, `/api/artifacts/${first.id}/download`);
  const reopened = new ProductMaterials(f.product), read = await reopened.read(first.id);
  assert.equal(read.data.toString('utf8'), text); assert.equal(isAbsolute(read.record.path), false);
  const listed = (await reopened.list('one')).artifacts;
  assert.deepEqual(listed, [first]); assert.equal(listed[0].path, undefined);
  assert.equal(f.broadcasts[0].type, 'artifact'); assert.equal(f.broadcasts[0].value.artifact.id, first.id);
});

test('replaying a completed result preserves one artifact, receipt identity, bytes and creation time', async t => {
  const f = await fixture(t), input = {name: 'result.md', content: 'stable outcome'};
  const first = await f.materials.publish('one', 'command', input);
  await delay(5);
  const replay = await new ProductMaterials(f.product).publish('one', 'command', input);
  assert.deepEqual(replay, first);
  assert.equal((await f.materials.list('one')).artifacts.length, 1);
  assert.equal((await f.materials.read(first.id)).data.toString(), input.content);
});

test('concurrent replay cannot lose a metadata rename or create duplicate deliverables', async t => {
  const f = await fixture(t), input = {name: 'replay.txt', content: 'same completed command'};
  const replies = await Promise.all([f.materials.publish('one', 'command', input), f.materials.publish('one', 'command', input)]);
  assert.equal(replies[0].id, replies[1].id);
  assert.equal((await f.materials.list('one')).artifacts.length, 1);
  const artifactFiles = (await readdir(f.materials.artifacts)).filter(name => name.endsWith('.json'));
  assert.equal(artifactFiles.length, 1);
  assert.equal((await f.materials.read(replies[0].id)).data.toString(), input.content);
});

test('deliverable size is counted in UTF-8 bytes and output types are explicit', async t => {
  const f = await fixture(t);
  await assert.rejects(f.materials.publish('one', 'x', {name: 'tool.exe', content: 'text'}), /Markdown/);
  await assert.rejects(f.materials.publish('one', 'x', {name: 'large.txt', content: '中'.repeat(Math.ceil(1024 * 1024 / 3))}), /bounded UTF-8/);
  const result = await f.materials.publish('one', 'x', {name: 'limit.txt', content: 'a'.repeat(1024 * 1024)});
  assert.equal(result.bytes, 1024 * 1024);
});

test('artifact read rejects forged paths outside the product workspace', async t => {
  const f = await fixture(t), artifact = await f.materials.publish('one', 'x', {name: 'safe.txt', content: 'safe'});
  await writeFile(join(f.base, 'outside.txt'), 'outside');
  const metadata = join(f.materials.artifacts, artifact.id + '.json'), record = JSON.parse(await readFile(metadata, 'utf8'));
  await writeFile(metadata, JSON.stringify({...record, path: '../outside.txt'}));
  await assert.rejects(f.materials.read(artifact.id), /escaped workspace/);
  await assert.rejects(f.materials.read('../outside'), /Invalid artifact/);
});

test('a relocated owned home reopens relative deliverables without the original machine path', async t => {
  const f = await fixture(t), artifact = await f.materials.publish('one', 'move', {name: '可迁移.txt', content: '可迁移内容'});
  const relocated = join(f.base, '迁移后的 home'); await cp(f.home, relocated, {recursive: true});
  await rm(f.home, {recursive: true, force: true});
  const moved = new ProductMaterials({...f.product, home: relocated});
  assert.equal((await moved.read(artifact.id)).data.toString('utf8'), '可迁移内容');
  assert.equal((await moved.list('one')).artifacts[0].id, artifact.id);
});

/** One stored-entry ZIP writer, so an intake fixture can carry a container state no parser reported. */
function zipArchive(entries, flags = 0) {
  const parts = [], directory = []; let offset = 0, count = 0;
  for (const [entry, content] of Object.entries(entries)) {
    const name = Buffer.from(entry, 'utf8'), crc = crc32(content) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(flags, 6);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(content.length, 18); local.writeUInt32LE(content.length, 22);
    local.writeUInt16LE(name.length, 26);
    parts.push(local, name, content);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(flags, 8);
    central.writeUInt32LE(crc, 16); central.writeUInt32LE(content.length, 20); central.writeUInt32LE(content.length, 24);
    central.writeUInt16LE(name.length, 28); central.writeUInt32LE(offset, 42);
    directory.push(central, name);
    offset += local.length + name.length + content.length; count += 1;
  }
  const packed = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(count, 8); end.writeUInt16LE(count, 10);
  end.writeUInt32LE(packed.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, packed, end]);
}

test('an unexpected parser failure stays findable by the host while the user keeps the material note', async t => {
  // An entry flagged encrypted is refused by the container reader, which is not damage a document
  // parser reported: the user keeps the actionable note and the host keeps the reason it named.
  const f = await fixture(t), logs = [];
  f.product.ctx.logger = {warn: message => logs.push(message)};
  const encrypted = zipArchive({'word/document.xml': Buffer.from('<document><t>秘密内容</t></document>')}, 0x0001);
  const record = await f.materials.upload({conversation_id: 'one', name: '加密方案.docx', media_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: b64(encrypted)});
  assert.equal(record.status, 'error'); assert.equal(record.readingState, 'error');
  assert.match(record.note, /^材料解析失败（.+），请换用文本或图片。$/);
  assert.equal(logs.length, 1);
  assert.equal(logs[0], 'Material parse: unexpected RuntimeError');
  assert.ok(logs[0].length < 400, `log line was ${logs[0].length} characters`);
  // Damage a parser does report is material state, not a product fault to hunt down, so it stays out of the log.
  const damaged = await f.materials.upload({conversation_id: 'one', name: '坏文档.docx', media_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', data: b64(Buffer.from('PK\x03\x04 not a real zip'))});
  assert.equal(damaged.status, 'error'); assert.match(damaged.note, /材料解析失败/);
  assert.equal(logs.length, 1);
});

test('the host bounds what it records from a flooding or unterminated extractor log', async t => {
  const f = await fixture(t), logs = [];
  f.product.ctx.logger = {warn: message => logs.push(message)};
  const worker = await mkdtemp(join(tmpdir(), 'mirally worker 中文 '));
  t.after(() => rm(worker, {recursive: true, force: true}));
  await mkdir(join(worker, 'mirally', 'framework'), {recursive: true});
  await writeFile(join(worker, 'mirally', '__init__.py'), '', 'utf8');
  await writeFile(join(worker, 'mirally', 'framework', '__init__.py'), '', 'utf8');
  await writeFile(join(worker, 'mirally', 'framework', 'materials.py'),
    'import sys\n' +
    "print('noise ' * 4000, file=sys.stderr)\n" +
    "print('mirally material parse unexpected: RuntimeError: private fixture', file=sys.stderr)\n" +
    "print('mirally material parse unexpected: ' + '诊断' * 4000, file=sys.stderr)\n" +
    "print('mirally material parse unexpected: RuntimeError', file=sys.stderr)\n" +
    "print('mirally material parse unexpected: TypeError', file=sys.stderr)\n" +
    "sys.stderr.write('mirally material parse unexpected: LookupError')\n" +
    'sys.stderr.flush()\n' +
    'print(\'{"status":"ready","text":"ok"}\')\n', 'utf8');
  const record = await new ProductMaterials({...f.product, root: worker}).upload({conversation_id: 'one', name: '长日志.txt', data: b64('material')});
  assert.equal(record.status, 'ready'); assert.equal(record.note, undefined);
  assert.deepEqual(logs, [
    'Material parse: unexpected RuntimeError',
    'Material parse: unexpected TypeError',
    'Material parse: unexpected LookupError',
  ]);
});
