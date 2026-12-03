import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseProposal, buildProposalMessages } from '../bridge/proposals.js';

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

test('parseProposal in modalita libera non richiede il prompt', () => {
  const p = parseProposal('{"title":"Scrivere una guida","why":"Aiuta chi arriva"}', { free: true });
  assert.equal(p.title, 'Scrivere una guida');
  assert.equal(p.prompt, '');
});

test('buildProposalMessages senza progetto chiede un\'idea libera dal ruolo', () => {
  const messages = buildProposalMessages({ name: 'Nova', role: 'scrittore', tasks: 'bozze testi' }, '');
  const all = messages.map((m) => m.content).join('\n');
  assert.ok(all.includes('bozze testi'));
  assert.ok(!all.includes('Riassunto del progetto'));
  assert.ok(!all.includes('"prompt"'));
});
