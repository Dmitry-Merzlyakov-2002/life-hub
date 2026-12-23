import test from "node:test";
import assert from "node:assert/strict";

const pron = await import("../public/js/modules/pronunciation.js");
const data = await import("../public/js/modules/pronunciation_data.js");

test("v5.38: 44 phonemes and all L1 Russian traps stay linked to real sounds", () => {
  assert.equal(data.PRONUNCIATION_PHONEMES.length, 44);
  assert.equal(data.PRONUNCIATION_PHONEMES.filter(item => item.topRu).length, 14);
  assert.equal(pron.L1_RUSSIAN_TRAPS.length, 4);
  assert.deepEqual(pron.L1_RUSSIAN_TRAPS.map(item => item.id), [
    "final_devoicing", "vowel_length_voicing", "aspiration_ptk", "dental_labiodental"
  ]);
  for (const trap of pron.L1_RUSSIAN_TRAPS) {
    assert.ok(trap.titleRu.trim().length > 0, trap.id);
    assert.ok(trap.ruleRu.trim().length > 20, trap.id);
    assert.ok(trap.checkTipRu.trim().length > 10, trap.id);
    assert.equal(trap.pairs.length, 4, trap.id);
    assert.ok(trap.phonemeIds.length > 0, trap.id);
    for (const id of trap.phonemeIds) {
      assert.ok(pron.PRONUNCIATION_PHONEMES.some(item => item.id === id), trap.id + " " + id);
    }
    for (const pair of trap.pairs) {
      assert.ok(pair.a && pair.b && pair.ipaA && pair.ipaB && pair.noteRu, trap.id);
    }
  }
});

test("v5.38: original blind contrasts are intact and new contrasts are additive", () => {
  const byId = new Map(pron.BLIND_PAIR_CONTRASTS.map(item => [item.id, item]));
  assert.deepEqual(
    pron.BLIND_PAIR_CONTRASTS.slice(0, 5).map(item => item.id),
    ["th-s", "dh-z", "i-ii", "w-v", "ng-nk"]
  );
  assert.deepEqual(byId.get("th-s").pairs, [["think", "sink"], ["thick", "sick"], ["thank", "sank"], ["mouth", "mouse"]]);
  assert.deepEqual(byId.get("dh-z").pairs, [["breathe", "breeze"], ["clothe", "close"], ["teethe", "tease"], ["seethe", "seize"]]);
  assert.deepEqual(byId.get("i-ii").pairs, [["ship", "sheep"], ["sit", "seat"], ["live", "leave"], ["bit", "beat"]]);
  assert.deepEqual(byId.get("w-v").pairs, [["wine", "vine"], ["west", "vest"], ["wet", "vet"], ["worse", "verse"]]);
  assert.deepEqual(byId.get("ng-nk").pairs, [["sing", "sink"], ["rang", "rank"], ["wing", "wink"], ["bang", "bank"]]);
  assert.ok(byId.has("d-t-end"));
  assert.ok(byId.has("b-p-end"));
  for (const contrast of pron.BLIND_PAIR_CONTRASTS) {
    assert.ok(Array.isArray(contrast.phonemeIds) && contrast.phonemeIds.length > 0, contrast.id);
    assert.equal(typeof contrast.cueRu, "string", contrast.id);
    assert.ok(contrast.cueRu.trim().length > 6, contrast.id);
  }
});

test("v5.38: blind sessions support ten rounds, sprint length and a contrast filter", () => {
  const rng = () => 0.25;
  const ten = pron.buildBlindPairSession(rng, 10);
  assert.equal(ten.length, 10);
  assert.ok(ten.every(round => round.cueRu && round.phonemeIds.length && round.target && round.options.length === 2));
  const filtered = pron.buildBlindPairSession(rng, 8, { contrastId: "b-p-end" });
  assert.equal(filtered.length, 8);
  assert.ok(filtered.every(round => round.contrastId === "b-p-end"));
  const round = pron.buildBlindPairRound(rng, { contrastId: "d-t-end" });
  assert.equal(round.contrastId, "d-t-end");
  assert.equal(round.trapId, "final_devoicing");
  assert.equal(pron.checkBlindPair(round, round.target), true);
  assert.equal(pron.BLIND_PAIR_SECONDS, 60);
});

test("v5.38: voice comparison gives qualitative contours without fabricated percentages or bands", () => {
  const ref = [0, 0, 100, 140, 180, 160, 120, 90, 0, 0];
  const user = [0, 90, 130, 170, 150, 110, 80, 0];
  const normalized = pron.normalizeContourSeries(ref, 16);
  assert.equal(normalized.length, 16);
  assert.ok(normalized.every(value => value >= 0 && value <= 1));
  const analysis = pron.analyzeVoiceComparison(ref, user, { refDurationMs: 720, userDurationMs: 760 });
  assert.equal(analysis.alignedRef.length, 32);
  assert.equal(analysis.alignedUser.length, 32);
  assert.equal(analysis.hasSignal, true);
  assert.equal(typeof analysis.rhythmHintRu, "string");
  assert.equal(typeof analysis.intonationHintRu, "string");
  assert.equal(/band\s*[0-9]|балл|[0-9]+\s*%/i.test(analysis.rhythmHintRu + " " + analysis.intonationHintRu), false);
  assert.equal(pron.QUICK_RECORD_MAX_MS, 3000);
  assert.equal(pron.AB_COMPARE_PAUSE_MS, 350);
  assert.equal(pron.BLIND_PAIR_COMPARE_PAUSE_MS, 400);
});

test("v5.38: comparison SVG uses only created SVG nodes and the required contour classes", () => {
  const doc = {
    createElementNS(_ns, tag) {
      return {
        tagName: tag, attrs: {}, children: [],
        setAttribute(key, value) { this.attrs[key] = String(value); },
        append(...nodes) { this.children.push(...nodes); }
      };
    }
  };
  const root = pron.renderCompareContourSvg([0, 100, 160, 120, 0], [0, 90, 150, 110, 0], doc);
  assert.ok(root);
  assert.equal(root.tagName, "svg");
  assert.equal(root.attrs.viewBox, "0 0 280 84");
  assert.equal(root.attrs.class, "pron-compare-svg");
  assert.equal(root.attrs["aria-hidden"], "true");
  const classes = [];
  const walk = node => { if (node.attrs?.class) classes.push(node.attrs.class); for (const child of node.children || []) walk(child); };
  walk(root);
  assert.ok(classes.includes("pron-contour-ref"));
  assert.ok(classes.includes("pron-contour-user"));
});

test("v5.38: pronunciation prompt keeps JSON schema and adds the four L1 checkpoints", () => {
  const prompt = pron.buildPronunciationPrompt("Could you pass the water?", "rp");
  assert.ok(prompt.system.includes("British RP"));
  assert.ok(prompt.system.includes("JSON"));
  assert.ok(prompt.user.includes("Could you pass the water?"));
  assert.match(prompt.system, /оглушения/);
  assert.match(prompt.system, /длину гласных/);
  assert.match(prompt.system, /придыхание/);
  assert.match(prompt.system, /зубные/);
  assert.equal(/Band\s*[0-9]|IELTS\s*[0-9]/i.test(prompt.system), false);
});
