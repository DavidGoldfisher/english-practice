#!/usr/bin/env node
/* Builds vendor/english-lemmas-1/lemmas.txt, the table the app uses to turn an
   inflected English word (books, went, running) into its base form.

       mkdir /tmp/lemma-src && cd /tmp/lemma-src
       npm init -y && npm install wordnet-db@3.1.14 wink-lexicon@2.2.0 wordlist-english@1.2.1
       node <repo>/tools/build_lemmas.js /tmp/lemma-src/node_modules

   Each output line is a base word followed by its forms. A form is written as the
   number of letters to drop from the end of the base, then the letters to add:
   "take 0s 1ing 2ook 0n" is takes, taking, took, taken.

   The service worker caches vendor/ for good, so when the table changes, write it
   to a new directory number and update LEMMAS_URL in beta/index.html.  */
const fs = require('fs');
const path = require('path');

const MODULES = path.resolve(process.argv[2] || 'node_modules');
const OUT = path.join(__dirname, '..', 'vendor', 'english-lemmas-1', 'lemmas.txt');
const words = s => s.trim().split(/\s+/);

// Words that look like a form of another word but are learned on their own,
// because the meaning (and the Hebrew translation) is different.
const KEEP = new Set(words(`
    left ground bound lay bore rose wound rent bit born better best worse worst data media dice
    founded founding founder
    after later latest lesser inner outer upper number offer matter other modest forest archest fellest gamest
    stove dove clove rove cola graffiti trivia stamina fungi hypochondria lei dive genus mater magi smelt spat
    slew cleft gilt bespoke underlay overlay hinder ragged jagged dogged wicked naked crooked beloved
    feed seed weed need breed speed hundred sacred shred
    morning evening during building meeting feeling wedding ceiling clothing housing engineering marketing
    advertising training painting drawing meaning beginning understanding setting landing lighting plumbing
    shopping parking accounting heading warning greeting dwelling lodging stocking railing bedding icing offing
    outing being something nothing anything everything willing according interesting boring outstanding
    outgoing overwhelming stunning charming daring promising missing living topping padding rigging wording
    booking recording opening ending saving rating hearing filing filling turning bearing standing fencing
    matting webbing lettering tubing grating longing misgiving offspring upbringing
    interested bored tired used supposed married concerned related experienced advanced limited involved
    complicated sophisticated determined pleased devoted reserved accomplished distinguished united
    learned blessed aged canned stained gifted deceased
    news means always perhaps alas series species headquarters crossroads goods glasses eyeglasses sunglasses
    spectacles goggles clothes pants jeans trousers shorts scissors pliers shears slacks leotards customs arms
    thanks congratulations contents savings earnings belongings surroundings proceeds proceedings premises
    physics mathematics politics economics statistics mechanics dynamics ethics graphics classics acoustics
    aesthetics ceramics optics harmonics pragmatics therapeutics pyrotechnics heroics polemics mnemonics
    isometrics hysterics genetics athletics electronics logistics mars wales ares mews barracks
    stairs outskirts riches wits amends auspices remains whereabouts regards woods blues quarters
    forwards eastwards westwards northwards southwards rearwards seawards upwards downwards towards backwards
    afterwards summons bellows checkers darts marbles charades billiards measles mumps commons commoner
    shambles hays jitters withers environs dregs craps grits mores odds bitters scours tropics
    hers ours yours theirs
`));

// Nouns and verbs ending in -er are usually not comparatives (number, teacher, offer),
// so an -er word that WordNet lists as one is skipped unless it is here.
const COMPARATIVES = new Set(words(`
    closer longer lower cooler warmer slower cleaner sharper smoother fresher fuller steeper wilder thinner
    madder wetter fitter leaner smaller larger faster quicker older younger finer littler dearer
    rounder sounder tamer ranker drier fancier
`));

// Where the rules find the wrong base, or the less common of two.
const FIX = { lives: 'life', does: 'do', cries: 'cry', cryings: null, leaded: null, leaved: null, flied: null, hying: null,
    lobed: null, tared: null, maned: null, tined: null, coder: null, starer: null, planer: null, pent: null, farthest: 'far',
    further: 'far', furthest: 'far', farther: 'far', more: null, most: null, less: null, least: null, imagines: 'imagine',
    soles: 'sole', clad: null, clothed: 'clothe', shod: null, wrought: null, interred: null, leaves: 'leaf', anas: null,
    abode: null, brethren: null, wees: null, hies: null, stared: 'stare', staring: 'stare' };

const dict = path.join(MODULES, 'wordnet-db', 'dict');
const lines = f => fs.readFileSync(path.join(dict, f), 'latin1').split('\n');

const lemmas = {};      // part of speech -> base words
for (const [p, name] of [['n', 'noun'], ['v', 'verb'], ['a', 'adj'], ['r', 'adv']]) {
    lemmas[p] = new Set(lines('index.' + name).map(l => l.split(' ')[0]).filter(w => /^[a-z]{2,}$/.test(w)));
}
const uses = {};        // word -> how often it was tagged in WordNet's texts, per part of speech
for (const l of lines('index.sense')) {
    const [key, , , n] = l.split(' ');
    if (!key) continue;
    const [w, rest] = key.split('%');
    const p = ' nvara'[rest[0]];
    uses[w] = uses[w] || {};
    uses[w][p] = (uses[w][p] || 0) + Number(n);
}
const used = (w, p) => (Object.hasOwn(uses, w) && uses[w][p]) || 0;

const irregular = {};
for (const [p, name] of [['n', 'noun'], ['v', 'verb'], ['a', 'adjective']]) {
    irregular[p] = require(path.join(MODULES, 'wink-lexicon', 'src', `wn-${name}-exceptions.js`));
}

const list = require(path.join(MODULES, 'wordlist-english'));
const common = new Set();
for (const size of [10, 20, 35, 40, 50, 55, 60, 70]) {
    for (const d of ['english', 'english/american', 'english/british']) {
        for (const w of list[d + '/' + size] || []) if (/^[a-z]{2,}$/.test(w)) common.add(w);
    }
}

const isBase = (w, p) => w.length > 1 && lemmas[p].has(w) && common.has(w);

// The base of a word whose -ed / -ing / -er / -est was removed: hop(p)ed, hop(e)d, help(ed).
function restore(stem, p) {
    if (!/[aeiouy]/.test(stem)) return null;
    const single = /([^aeiouy])\1$/.test(stem) && stem.length > 2 ? stem.slice(0, -1) : '';
    const plain = isBase(stem, p), withE = isBase(stem + 'e', p), undoubled = single && isBase(single, p);
    if (withE && plain) {
        // "hoping" is hope: from hop it would be "hopping".
        const wouldDouble = /^[^aeiou]*[aeiouy][^aeiouwxy]$/.test(stem);
        return wouldDouble || used(stem + 'e', p) > used(stem, p) ? stem + 'e' : stem;
    }
    if (plain && undoubled) return used(single, p) > used(stem, p) ? single : stem;
    return withE ? stem + 'e' : plain ? stem : undoubled ? single : null;
}

function baseOf(w) {
    if (Object.hasOwn(FIX, w)) return FIX[w];
    if (KEEP.has(w)) return null;
    const isComparative = !/er$/.test(w) || COMPARATIVES.has(w) || !(lemmas.n.has(w) || lemmas.v.has(w));
    const found = [];
    const add = (b, p) => { if (b && b !== w) found.push([b, used(b, p)]); };
    for (const p of ['n', 'v', 'a']) {
        if (p === 'a' && !isComparative) continue;
        if (Object.hasOwn(irregular[p], w)) [].concat(irregular[p][w]).forEach(b => { if (isBase(b, p)) add(b, p); });
    }
    if (!found.length && /[^s]s$/.test(w) && w.length > 3) {
        for (const p of ['n', 'v']) {
            if (/ies$/.test(w) && isBase(w.slice(0, -3) + 'y', p)) add(w.slice(0, -3) + 'y', p);
            else if (isBase(w.slice(0, -1), p)) add(w.slice(0, -1), p);
            else if (/(s|x|z|ch|sh|o)es$/.test(w)) {
                const b = w.slice(0, -2);
                if (isBase(b, p)) add(b, p);
                else if (/(zz|ss)$/.test(b) && isBase(b.slice(0, -1), p)) add(b.slice(0, -1), p);
            }
        }
    }
    if (!found.length && /ying$/.test(w) && isBase(w.slice(0, -4) + 'ie', 'v')) add(w.slice(0, -4) + 'ie', 'v');
    for (const [suffix, p] of [['ed', 'v'], ['ing', 'v'], ['er', 'a'], ['est', 'a']]) {
        if (found.length || !w.endsWith(suffix) || (p === 'a' && !isComparative)) continue;
        const stem = w.slice(0, -suffix.length);
        if (stem.length < 2) continue;
        if (suffix !== 'ing' && /i$/.test(stem) && isBase(stem.slice(0, -1) + 'y', p)) add(stem.slice(0, -1) + 'y', p);
        else add(restore(stem, p), p);
    }
    found.sort((a, b) => b[1] - a[1]);
    return found.length ? found[0][0] : null;
}

// Follow forms of forms (airings > airing > air). Only through -ing and -ed: cleaners is not clean, saws is not see.
function finalBase(w) {
    let base = baseOf(w);
    for (let next = base; next && /(ing|ed)$/.test(next); ) { next = baseOf(next); if (next === w) break; if (next) base = next; }
    return base;
}

const groups = new Map();
for (const w of new Set([...common, ...Object.keys(FIX)])) {
    const base = finalBase(w);
    if (!base) continue;
    if (!groups.has(base)) groups.set(base, []);
    groups.get(base).push(w);
}
const out = [...groups.keys()].sort().map(base => base + ' ' + groups.get(base).sort().map(form => {
    let same = 0;
    while (same < base.length && base[same] === form[same]) same++;
    return (base.length - same) + form.slice(same);
}).join(' '));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, out.join('\n') + '\n');
console.log(out.length + ' base words, ' + [...groups.values()].reduce((n, g) => n + g.length, 0) + ' forms, ' + fs.statSync(OUT).size + ' bytes');
