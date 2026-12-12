import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules, replaceWord } from '../public/js/parser.js';
import { seedData } from '../public/js/data.js';
import { resolveCustomer, resolveItem } from '../public/js/match.js';
import { readNumber, extractDigits } from '../public/js/numbers.js';
import { toLatin } from '../public/js/translit.js';

const data = seedData();
const p = (t) => parseRules(t, data);
const cust = (phrase) => resolveCustomer(phrase, data.customers);
const item = (phrase) => resolveItem(phrase, data.items)?.name;

test('spoken numbers in English, Tamil and Hindi', () => {
  const n = (s) => readNumber(s.split(' '), 0).value;
  assert.equal(n('two thousand five hundred'), 2500);
  assert.equal(n('rendu'), 2);
  assert.equal(n('arai'), 0.5);
  assert.equal(n('aadha'), 0.5);
  assert.equal(n('dedh'), 1.5);
  assert.equal(n('one and half'), 1.5);
  assert.equal(n('saade teen'), 3.5);
  assert.equal(n('ainooru'), 500);
  assert.equal(n('twenty five'), 25);
});

test('add credit: Tanglish sentence with brand names', () => {
  const r = p('Lakshmi akka, two kilo ponni rice, one Aavin milk, udhaar.');
  assert.equal(r.intent, 'credit');
  assert.equal(cust(r.customer).customer.id, 'c1');
  assert.deepEqual(r.items.map((i) => [item(i.name), i.qty, i.unit]),
    [['Ponni rice', 2, 'kg'], ['Aavin milk', 1, null]]);
  assert.ok(r.confidence >= 0.7);
});

test('add credit: no punctuation, Tamil word order', () => {
  const r = p('lakshmi akka arisi rendu kilo paal onnu');
  assert.deepEqual(r.items.map((i) => [item(i.name), i.qty]), [['Ponni rice', 2], ['Aavin milk', 1]]);
});

test('add credit: Hinglish with fractions', () => {
  const r = p('Fatima didi do kilo chawal aur aadha kilo cheeni likh do');
  assert.equal(cust(r.customer).customer.id, 'c5');
  assert.deepEqual(r.items.map((i) => [item(i.name), i.qty]), [['Ponni rice', 2], ['Sugar', 0.5]]);
  assert.equal(r.lang, 'hi');
});

test('misheard name: Lechumi -> Lakshmi akka', () => {
  const r = p('Lechumi akka rendu kilo arisi');
  assert.equal(cust(r.customer).status, 'match');
  assert.equal(cust(r.customer).customer.id, 'c1');
  assert.equal(cust('laxmi akka').customer.id, 'c1');
});

test('two Lakshmis are ambiguous without honorific or surname', () => {
  assert.equal(cust('lakshmi').status, 'ambiguous');
  assert.equal(cust('lakshmi murugan').customer.id, 'c2');
  assert.equal(cust('lakshmi akka').customer.id, 'c1');
});

test('unknown customer and unknown item', () => {
  assert.equal(cust('selvam').status, 'unknown');
  const r = p('Lakshmi akka half kilo kadalai paruppu');
  assert.equal(r.items[0].name, 'kadalai paruppu');
  assert.equal(r.items[0].qty, 0.5);
  assert.equal(item('kadalai paruppu'), undefined);
});

test('payments in three languages', () => {
  for (const t of ['Ravi paid 500 cash', 'Ravi 500 kuduthaan', 'Ravi ne 500 diya']) {
    const r = p(t);
    assert.equal(r.intent, 'payment', t);
    assert.equal(r.amount, 500);
    assert.equal(cust(r.customer).customer.id, 'c3');
  }
});

test('queries', () => {
  const a = p('Who owes more than two thousand?');
  assert.equal(a.intent, 'query');
  assert.equal(a.amount, 2000);
  const b = p('Lakshmi akka evvalavu baaki?');
  assert.equal(b.intent, 'query');
  assert.equal(cust(b.customer).customer.id, 'c1');
});

test('undo, reminder, confirm, deny', () => {
  assert.equal(p('Cancel last entry').intent, 'undo');
  assert.equal(p('last entry delete pannu').intent, 'undo');
  const r = p('Send reminder to Lakshmi akka');
  assert.equal(r.intent, 'reminder');
  assert.equal(cust(r.customer).customer.id, 'c1');
  for (const w of ['sari', 'haan', 'ok', 'yes']) assert.equal(p(w).intent, 'confirm', w);
  for (const w of ['no', 'illa', 'nahi']) assert.equal(p(w).intent, 'deny', w);
});

test('native script from ta-IN / hi-IN recognisers', () => {
  assert.equal(toLatin('ரெண்டு கிலோ'), 'rendu kilo');
  const r = p('லட்சுமி அக்கா ரெண்டு கிலோ அரிசி');
  assert.equal(cust(r.customer).customer.id, 'c1');
  assert.equal(item(r.items[0].name), 'Ponni rice');
  const h = p('फातिमा दो किलो चावल');
  assert.equal(cust(h.customer).customer.id, 'c5');
  assert.equal(h.items[0].qty, 2);
});

test('phone digits spoken as words', () => {
  assert.equal(extractDigits('nine eight seven six five double four three two one'.split(' ')), '9876544321');
});

test('replaceWord (tap-to-fix chips): regex characters in a heard word are literal', () => {
  assert.equal(replaceWord('Ravi (milk) two', 'Ravi (milk)', 'Ravi anna'), 'Ravi anna two');
  assert.equal(replaceWord('add C++ oil', 'c++', 'coconut'), 'add coconut oil');
  assert.equal(replaceWord('Lakshmi+1 rice', 'Lakshmi+1', 'Lakshmi akka'), 'Lakshmi akka rice');
});

test('replaceWord matches whole words only, also in Tamil script, and returns null when absent', () => {
  assert.equal(replaceWord('ravindran rice ravi', 'ravi', 'Ravi anna'), 'ravindran rice Ravi anna');
  assert.equal(replaceWord('லட்சுமி அரிசி', 'அரிசி', 'rice'), 'லட்சுமி rice');
  assert.equal(replaceWord('அரிசிமா', 'அரிசி', 'rice'), null, 'part of a longer Tamil word');
  assert.equal(replaceWord('milk two', 'sugar', 'x'), null);
  assert.equal(replaceWord('a.c milk', '.', 'x'), null, 'a lone dot is not a word');
});
test('Collections Copilot: "who should I chase today" in three languages, and "Munshi" is a wake word, not a name', () => {
  for (const t of ['who should I chase today', 'Munshi, who should I chase today?', 'yaar kitta baaki kekkanum',
    'aaj kisse paise maangne hain', 'who to remind today', 'collections brief']) {
    assert.equal(p(t).intent, 'chase', t);
  }
  assert.equal(p('yaar kitta baaki kekkanum').lang, 'ta');
  assert.equal(p('aaj kisse paise maangne hain').lang, 'hi');
  assert.equal(p('send reminder to Lakshmi akka').intent, 'reminder');
  assert.equal(p('remind everyone').intent, 'reminder');
  const c = p('Munshi Lakshmi akka two kilo ponni rice udhaar');
  assert.equal(c.intent, 'credit');
  assert.equal(c.customer, 'lakshmi akka');
});

// Field report: "Yes" got "cancelled". Chrome's ta-IN / hi-IN recognisers write English replies in native script
// ("எஸ்", "ओके"), and people add particles, polite endings and repeats. All of these must stay a plain yes or no.
test('yes / no replies in Latin, Tamil and Devanagari script, with particles, polite endings and repeats', () => {
  const yes = ['Yes', 'Yes.', 'yes yes', 'yes yes yes yes', 'Yes sir', 'yes boss', 'yes please', 'Yes, correct',
    'yeah go ahead', 'go ahead', 'yes save it', 'yeah', 'yep', 'yup', 'alright', "yes ma'am", 'okay done', 'ok ok', 'Ok.',
    'okie', 'fine', 'confirm it', 'sure', 'Sari', 'sari sari sari sari', 'sariya', 'seri', 'seri da', 'sari pa', 'sari ma',
    'saringka', 'sari thaan', 'aamam', 'aamaa sari', 'aama', 'podu', 'podunga', 'Haan', 'haan ji', 'haanji', 'haan bhai',
    'haan haan theek hai', 'theek hai', 'thik hai', 'ha', 'ji', 'bilkul', 'accha', 'haan sahi',
    'சரி', 'சரி சரி', 'சரிங்க', 'சரி தான்', 'ஆமா', 'ஆமாம்', 'ஆமாங்க', 'எஸ்', 'ஓகே', 'ஓகே சரி', 'போடு',
    'हाँ', 'हां', 'हाँ जी', 'जी हाँ', 'जी', 'ठीक है', 'हाँ ठीक है', 'ओके', 'यस', 'बिल्कुल'];
  const no = ['no', 'No.', 'no no', 'nope', 'nahi', 'nahin', 'nahi ji', 'illa', 'illai', 'illanga', 'venam', 'vendaam',
    'vendaanga', 'wrong', 'galat hai', 'thappu', 'இல்லை', 'வேண்டாம்', 'नहीं', 'नहीं जी', 'गलत'];
  const cancel = ['cancel', 'cancel it', 'no cancel', 'stop', 'chodo', 'vidu'];
  const bad = [];
  for (const t of yes) if (p(t).intent !== 'confirm') bad.push(`${t} -> ${p(t).intent} (want confirm)`);
  for (const t of no) if (p(t).intent !== 'deny') bad.push(`${t} -> ${p(t).intent} (want deny)`);
  for (const t of cancel) if (p(t).intent !== 'cancel') bad.push(`${t} -> ${p(t).intent} (want cancel)`);
  assert.deepEqual(bad, []);
});

test('a one-slip yes counts only while a yes/no question is open, and never a near-"no"', () => {
  const open = (t) => parseRules(t, { ...data, expectYesNo: true });
  assert.equal(open('yesh').intent, 'confirm');
  assert.equal(open('sarri').intent, 'confirm');
  assert.equal(open('okai').intent, 'confirm');
  assert.equal(p('sarri').intent === 'confirm', false, 'not as a fresh command');
  assert.equal(open('nop').intent === 'confirm', false);
  assert.equal(open('Ravi').intent === 'confirm', false);
});

test('honorifics or particles alone are not a yes, and commands are still commands', () => {
  assert.notEqual(p('akka').intent, 'confirm');
  assert.notEqual(p('hai').intent, 'confirm');
  assert.equal(p('Lakshmi akka two kilo rice').intent, 'credit');
  assert.equal(p('Ravi 500 kuduthaan').intent, 'payment');
  assert.equal(p('no, milk two').intent, 'correction');
});
