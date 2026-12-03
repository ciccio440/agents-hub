import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProposal, buildProposalMessages, chatContext } from '../bridge/proposals.js';
import { JOBS } from '../bridge/jobs.js';

test('parseProposal legge il JSON anche dentro un blocco ```json', () => {
  const text = 'Ecco la mia idea:\n```json\n{"title":"Login sicuro","why":"Oggi la password e in chiaro","files":["auth.js"],"effort":"piccolo","prompt":"Aggiungi hash"}\n```';
  assert.deepEqual(parseProposal(text), {
    title: 'Login sicuro', why: 'Oggi la password e in chiaro', files: ['auth.js'], effort: 'piccolo', prompt: 'Aggiungi hash',
  });
});

test('parseProposal rifiuta testo senza JSON o senza prompt', () => {
  assert.equal(parseProposal('Nessuna idea oggi.'), null);
  assert.equal(parseProposal('{"title":"x","why":"y"}'), null);
  assert.equal(parseProposal('{"title":"","prompt":"p"}'), null);
});

test('parseProposal normalizza effort e lunghezze', () => {
  const p = parseProposal(JSON.stringify({ title: 't'.repeat(200), prompt: 'p', effort: 'enorme', files: Array(20).fill('f') }));
  assert.equal(p.effort, 'medio');
  assert.equal(p.title.length, 80);
  assert.equal(p.files.length, 12);
  assert.equal(p.why, '');
});

test('buildProposalMessages elenca le idee scartate', () => {
  const messages = buildProposalMessages({ name: 'Bit', role: 'sicurezza', tasks: '' }, 'CONTESTO', ['Dark mode', 'Cache']);
  const all = messages.map((m) => m.content).join('\n');
  assert.ok(all.includes('Dark mode') && all.includes('Cache'));
  assert.ok(all.includes('CONTESTO'));
  assert.equal(messages[0].role, 'system');
});

test('i mestieri sono 10, con id unico e indicazioni per le proposte', () => {
  assert.equal(JOBS.length, 10);
  assert.equal(new Set(JOBS.map((j) => j.id)).size, 10);
  assert.ok(JOBS.every((j) => j.label && j.brief.length > 40));
});

test('buildProposalMessages usa il mestiere scelto', () => {
  const job = JOBS.find((j) => j.id === 'ux');
  const messages = buildProposalMessages({ name: 'Nova', role: '', tasks: '', job: 'ux' }, 'CONTESTO');
  assert.ok(messages[0].content.includes(job.brief));
  assert.ok(messages[0].content.includes(job.label));
  const senza = buildProposalMessages({ name: 'Nova', role: 'scrittore', tasks: '', job: '' }, 'CONTESTO');
  assert.ok(!senza[0].content.includes(job.brief));
});

test('chatContext porta in chat mestiere, progetto e idea in discussione', () => {
  const agent = { id: 'a', job: 'game', project: 'D:\godot\sci_race' };
  const proposals = [
    { agentId: 'a', status: 'discarded', title: 'Vecchia', why: 'x', files: [], effort: 'piccolo' },
    { agentId: 'a', status: 'discussed', title: 'Passione del vento', why: 'Premia le linee strette', files: ['scripts/ui/'], effort: 'medio' },
  ];
  const text = chatContext(agent, proposals);
  assert.ok(text.includes('Ideatore di giochi'));
  assert.ok(text.includes('sci_race'));
  assert.ok(text.includes('Passione del vento') && text.includes('Premia le linee strette') && text.includes('scripts/ui/'));
  assert.ok(!text.includes('Vecchia'));
  assert.equal(chatContext({ id: 'b', job: '', project: '' }, []), '');
});
