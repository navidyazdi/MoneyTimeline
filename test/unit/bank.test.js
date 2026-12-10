// Unit tests for sorting bank transactions into categories with rules.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');

const T = {
  ah: { id: '1', amount: -45.2, name: 'Albert Heijn 1234', desc: 'Betaalautomaat 12:03 pasnr. 001', account: '', type: 'Betaalautomaat' },
  rent: { id: '2', amount: -1450, name: 'Woonstichting', desc: 'Huur november', account: 'NL12RABO0123456789', type: 'Incasso' },
  salary: { id: '3', amount: 3750, name: 'Werkgever BV', desc: 'Salaris oktober', account: 'NL99INGB0001234567', type: 'Overschrijving' },
  ahBig: { id: '4', amount: -310, name: 'Albert Heijn 1234', desc: 'Betaalautomaat', type: 'Betaalautomaat' },
  refund: { id: '5', amount: 20, name: 'Albert Heijn 1234', desc: 'Retour', type: 'Betaalautomaat' },
  extra: { id: '6', amount: -12, name: 'Parking', desc: '', extra: { Notifications: 'Parkeren Utrecht centrum' } },
};

test('a word matches anywhere, or only in the field you pick', () => {
  assert.ok(E.ruleMatches({ word: 'albert heijn', cat: 'Groceries' }, T.ah));
  assert.ok(E.ruleMatches({ word: 'HUUR', cat: 'Housing' }, T.rent), 'capitals don’t matter');
  assert.ok(E.ruleMatches({ word: 'rabo', field: 'account', cat: 'Housing' }, T.rent));
  assert.ok(!E.ruleMatches({ word: 'rabo', field: 'name', cat: 'Housing' }, T.rent));
  assert.ok(E.ruleMatches({ word: 'incasso', field: 'type', cat: 'Bills' }, T.rent));
  assert.ok(E.ruleMatches({ word: 'parkeren', cat: 'Car & transport' }, T.extra), 'other columns are searched too');
  assert.ok(!E.ruleMatches({ word: 'parkeren', field: 'desc', cat: 'Car & transport' }, T.extra));
});

test('amount range and money in or out', () => {
  const small = { word: 'albert heijn', field: 'name', max: 100, cat: 'Groceries' };
  assert.ok(E.ruleMatches(small, T.ah));
  assert.ok(!E.ruleMatches(small, T.ahBig), 'over the maximum');
  assert.ok(E.ruleMatches({ word: 'albert heijn', min: 200, cat: 'Furniture & home' }, T.ahBig));
  assert.ok(E.ruleMatches({ min: 1000, max: 2000, dir: 'out', cat: 'Housing' }, T.rent), 'a rule on the amount alone');
  assert.ok(!E.ruleMatches({ word: 'albert heijn', dir: 'out', cat: 'Groceries' }, T.refund), 'a refund is money in');
  assert.ok(E.ruleMatches({ word: 'albert heijn', dir: 'in', cat: 'Groceries' }, T.refund));
  assert.ok(E.ruleMatches({ dir: 'in', min: 3000, cat: 'Income' }, T.salary));
  assert.ok(!E.ruleMatches({ cat: 'Anything' }, T.ah), 'a rule with no condition matches nothing');
  assert.ok(E.ruleMatches({ word: 'albert', min: '', max: '', dir: '', cat: 'Groceries' }, T.ah), 'empty fields are ignored');
});

test('the first matching rule wins, and a category picked by hand stays', () => {
  const rules = [
    { word: 'albert heijn', field: 'name', min: 200, cat: 'Furniture & home' },
    { word: 'albert heijn', field: 'name', cat: 'Groceries' },
  ];
  assert.equal(E.categorize(T.ahBig, rules), 'Furniture & home');
  assert.equal(E.categorize(T.ah, rules), 'Groceries');
  assert.equal(E.categorize(T.salary, rules), 'Income', 'money in without a rule is income');
  assert.equal(E.categorize(T.rent, rules), '', 'money out without a rule stays open');
  assert.equal(E.categorize(Object.assign({}, T.ah, { manual: true, cat: 'Gifts' }), rules), 'Gifts');
  // old rules (from before rules had fields) still work: a word anywhere
  assert.equal(E.categorize(T.rent, [{ word: 'huur', cat: 'Housing' }]), 'Housing');
});

test('rules are described in plain words', () => {
  assert.equal(E.describeRule({ word: 'jumbo', cat: 'Groceries' }), '“jumbo” → Groceries');
  assert.equal(E.describeRule({ word: 'albert heijn', field: 'name', dir: 'out', max: 100, cat: 'Groceries' }), '“albert heijn” in merchant or name, money out, up to 100 → Groceries');
  assert.equal(E.describeRule({ min: 1000, max: 2000, cat: 'Housing' }), '1000 to 2000 → Housing');
});

// Sample exports in each bank's format (made-up transactions). Each must be recognized and read correctly.
const read = text => { const p = E.prepareBankRows(E.parseCsv(text)); const m = E.guessMapping(p.rows, p.bank); return { bank: m.bank, txns: E.csvRowsToTxns(p.rows, m) }; };
const SAMPLES = {
  ing: ['"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"',
    '"20261003";"Albert Heijn 1234";"NL01INGB0000000001";"";"BA";"Af";"45,20";"Betaalautomaat";"Pasvolgnr: 001"',
    '"20261024";"Werkgever BV";"NL01INGB0000000001";"NL99INGB0001234567";"OV";"Bij";"3.750,00";"Overschrijving";"Salaris"'].join('\n'),
  rabobank: ['"IBAN/BBAN","Munt","BIC","Volgnr","Datum","Rentedatum","Bedrag","Saldo na trn","Tegenrekening IBAN/BBAN","Naam tegenpartij","Naam uiteindelijke partij","Naam initi\u00ebrende partij","BIC tegenpartij","Code","Batch ID","Transactiereferentie","Machtigingskenmerk","Incassant ID","Betalingskenmerk","Omschrijving-1","Omschrijving-2","Omschrijving-3"',
    '"NL01RABO0000000001","EUR","RABONL2U","000000000000000001","2026-10-03","2026-10-03","-45,20","+1.000,00","","Albert Heijn 1234","","","","bc","","","","","","Betaalautomaat","",""',
    '"NL01RABO0000000001","EUR","RABONL2U","000000000000000002","2026-10-24","2026-10-24","+3.750,00","+4.704,80","NL99INGB0001234567","Werkgever BV","","","","cb","","","","","","Salaris oktober","",""'].join('\n'),
  revolut: ['Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'CARD_PAYMENT,Current,2026-10-03 12:03:44,2026-10-04 09:00:00,Albert Heijn,-45.20,0.00,EUR,COMPLETED,954.80',
    'TOPUP,Current,2026-10-05 08:00:00,2026-10-05 08:00:01,Top-up by *1234,100.00,0.00,EUR,COMPLETED,1054.80',
    'EXCHANGE,Current,2026-10-06 10:00:00,2026-10-06 10:00:01,Exchanged to USD,-50.00,0.50,EUR,COMPLETED,1004.30',
    'CARD_PAYMENT,Current,2026-10-07 10:00:00,,Coffee,-3.20,0.00,EUR,DECLINED,1004.30'].join('\n'),
  bunq: ['"Date";"Interest Date";"Amount";"Account";"Counterparty";"Name";"Description"',
    '"2026-10-03";"2026-10-03";"-45,20";"NL01BUNQ0000000001";"";"Albert Heijn 1234";"Payment"',
    '"2026-10-24";"2026-10-24";"3750,00";"NL01BUNQ0000000001";"NL99INGB0001234567";"Werkgever BV";"Salaris"'].join('\n'),
  knab: ['"Rekeningnummer";"Transactiedatum";"Valutacode";"CreditDebet";"Bedrag";"Tegenrekeningnummer";"Tegenrekeninghouder";"Valutadatum";"Betaalwijze";"Omschrijving"',
    '"NL01KNAB0000000001";"03-10-2026";"EUR";"D";"45,20";"";"Albert Heijn 1234";"03-10-2026";"Betaalautomaat";"Pasvolgnr 001"',
    '"NL01KNAB0000000001";"24-10-2026";"EUR";"C";"3750,00";"NL99INGB0001234567";"Werkgever BV";"24-10-2026";"Overschrijving";"Salaris"'].join('\n'),
  abnamro: ['123456789\tEUR\t20261003\t1000,00\t954,80\t20261003\t-45,20\tBEA   NR:XXXX ALBERT HEIJN 1234,PAS123',
    '123456789\tEUR\t20261024\t954,80\t4704,80\t20261024\t3750,00\tSEPA Overboeking IBAN: NL99INGB0001234567 Naam: Werkgever BV Omschrijving: Salaris'].join('\n'),
  triodos: ['03-10-2026,NL01TRIO0000000001,"45,20",Debet,Albert Heijn 1234,,BA,Betaalautomaat,"954,80"',
    '24-10-2026,NL01TRIO0000000001,"3.750,00",Credit,Werkgever BV,NL99INGB0001234567,OV,Salaris,"4.704,80"'].join('\n'),
  volksbank: ['03-10-2026,NL01SNSB0000000001,,Albert Heijn 1234,,,,EUR,1000.00,EUR,-45.20,03-10-2026,03-10-2026,1234,BEA,1,,Betaalautomaat,1',
    '24-10-2026,NL01SNSB0000000001,NL99INGB0001234567,Werkgever BV,,,,EUR,954.80,EUR,3750.00,24-10-2026,24-10-2026,1235,OVB,2,,Salaris,1'].join('\n'),
};

for (const [bank, text] of Object.entries(SAMPLES)) {
  test(`reads an export from ${bank}`, () => {
    const r = read(text);
    assert.equal(r.bank, bank, 'recognized');
    const out = r.txns.find(t => t.amount < 0), inn = r.txns.find(t => t.amount > 0);
    assert.equal(out.date, '2026-10-03');
    assert.equal(inn.date, bank === 'revolut' ? '2026-10-05' : '2026-10-24');
    assert.equal(out.amount, -45.2);
    if (bank !== 'revolut') assert.equal(inn.amount, 3750);
    assert.match(E.txnText(out), /albert heijn/i, 'the merchant is somewhere in the transaction');
  });
}

test('Revolut: declined payments are skipped and fees are counted', () => {
  const r = read(SAMPLES.revolut);
  assert.equal(r.txns.length, 3);
  assert.ok(!r.txns.some(t => /coffee/i.test(t.desc)));
  assert.equal(r.txns.find(t => /exchanged/i.test(t.desc)).amount, -50.5);
});

test('names, accounts and types land in their own fields', () => {
  const ing = read(SAMPLES.ing).txns;
  assert.deepEqual(ing.map(t => [t.name, t.desc, t.type]), [['Albert Heijn 1234', 'Pasvolgnr: 001', 'Betaalautomaat'], ['Werkgever BV', 'Salaris', 'Overschrijving']]);
  assert.equal(ing[1].account, 'NL99INGB0001234567');
  assert.equal(read(SAMPLES.rabobank).txns[1].account, 'NL99INGB0001234567');
  assert.equal(read(SAMPLES.knab).txns[0].name, 'Albert Heijn 1234');
  assert.equal(read(SAMPLES.bunq).txns[1].name, 'Werkgever BV', 'bunq: Name, not the Counterparty account');
});

test('an unknown bank falls back to guessing from the column names', () => {
  const r = read('Date;Payee;Amount;Memo\n2026-10-03;Bakery;-4,50;Bread');
  assert.equal(r.bank, '');
  assert.deepEqual(r.txns.map(t => [t.date, t.name, t.amount, t.desc]), [['2026-10-03', 'Bakery', -4.5, 'Bread']]);
});

test('amounts in every common way of writing them', () => {
  assert.equal(E.csvAmount('1.234,56'), 1234.56);
  assert.equal(E.csvAmount('-45,20'), -45.2);
  assert.equal(E.csvAmount('+3.750,00'), 3750);
  assert.equal(E.csvAmount('1,234.56'), 1234.56);
  assert.equal(E.csvAmount('(12.50)'), -12.5);
  assert.ok(Number.isNaN(E.csvAmount('')));
});

// Bug (2026-10-21): two identical rows in one export (two coffees on the same day) became one transaction.
test('identical rows in one export stay separate, with the same ids when imported again', () => {
  const text = 'Date;Payee;Amount;Memo\n2026-10-03;Cafe;-3,50;Coffee\n2026-10-03;Cafe;-3,50;Coffee\n2026-10-03;Cafe;-3,50;Coffee';
  const a = read(text).txns, b = read(text).txns;
  assert.equal(a.length, 3);
  assert.equal(new Set(a.map(t => t.id)).size, 3);
  assert.deepEqual(a.map(t => t.id), b.map(t => t.id));
  assert.equal(a[0].id, E.txnId(a[0]), 'the first keeps the id earlier versions gave it');
});

test('amounts without decimals: groups of three digits are thousands, in either style', () => {
  // found in a review, 2026-11-05: "1.234" became 1.234
  assert.equal(E.csvAmount('1.234'), 1234);
  assert.equal(E.csvAmount('1,234'), 1234);
  assert.equal(E.csvAmount('-12.500'), -12500);
  assert.equal(E.csvAmount('1.234.567'), 1234567);
  assert.equal(E.csvAmount('1.234,56'), 1234.56);
  assert.equal(E.csvAmount('1,234.56'), 1234.56);
  assert.equal(E.csvAmount('12,5'), 12.5);
  assert.equal(E.csvAmount('12.50'), 12.5);
  assert.equal(E.csvAmount('0,99'), 0.99);
  assert.equal(E.csvAmount('1.23'), 1.23);
});
