'use strict';

// Unit tests for js/shared/dashboard-metrics.js (dashboard P1 metrics).
//
//   node tests/dashboard-metrics.test.js

const assert = require('assert');

const metrics = require('../js/shared/dashboard-metrics.js');

// ── Exports ────────────────────────────────────────────────────────────────
[
    'parseSchoolYear',
    'previousSchoolYear',
    'seasonCutoff',
    'parseBirthDate',
    'ageAtSeasonStart',
    'expectedAgeForSection',
    'countOverAge',
    'computeActive',
    'pctChange'
].forEach((name) => assert.strictEqual(typeof metrics[name], 'function', `${name} exported`));

// ── School year parsing ────────────────────────────────────────────────────
assert.deepStrictEqual(metrics.parseSchoolYear('2025/2026'), {
    startYear: 2025,
    endYear: 2026,
    label: '2025/2026'
});
assert.strictEqual(metrics.parseSchoolYear('1999/2050'), null, 'non-consecutive year rejected');
assert.strictEqual(metrics.parseSchoolYear('2025-2026'), null, 'dash separator rejected');
assert.strictEqual(metrics.parseSchoolYear(''), null);
assert.strictEqual(metrics.parseSchoolYear(null), null);
assert.deepStrictEqual(metrics.parseSchoolYear(' 2024/2025 '), {
    startYear: 2024,
    endYear: 2025,
    label: '2024/2025'
});

assert.strictEqual(metrics.previousSchoolYear('2025/2026'), '2024/2025');
assert.strictEqual(metrics.previousSchoolYear('2024/2025'), '2023/2024');
assert.strictEqual(metrics.previousSchoolYear('nope'), null);

// ── Season cutoff ──────────────────────────────────────────────────────────
const cutoff = metrics.seasonCutoff('2025/2026', new Date(2026, 11, 5));
assert.strictEqual(cutoff.getFullYear(), 2025);
assert.strictEqual(cutoff.getMonth(), 8, 'September');
assert.strictEqual(cutoff.getDate(), 30);
// Unparseable season falls back to the current calendar year, never throws.
const fallback = metrics.seasonCutoff('bad', new Date(2026, 11, 5));
assert.strictEqual(fallback.getFullYear(), 2026);

// ── Birth date parsing ─────────────────────────────────────────────────────
assert.deepStrictEqual(metrics.parseBirthDate('2010-09-30'), { year: 2010, month: 9, day: 30 });
assert.deepStrictEqual(metrics.parseBirthDate('30/09/2010'), { year: 2010, month: 9, day: 30 });
assert.strictEqual(metrics.parseBirthDate('2010-13-01'), null);
assert.strictEqual(metrics.parseBirthDate(''), null);

// ── Age at season start ────────────────────────────────────────────────────
const now = new Date(2026, 11, 5); // "today" must not matter for past seasons
assert.strictEqual(metrics.ageAtSeasonStart('2010-09-30', '2025/2026', now), 15, 'born on cutoff counts');
assert.strictEqual(metrics.ageAtSeasonStart('2010-10-01', '2025/2026', now), 14, 'born after cutoff is younger');
assert.strictEqual(metrics.ageAtSeasonStart('2010-09-29', '2025/2026', now), 15);
// Same student one season later is exactly one year older.
assert.strictEqual(metrics.ageAtSeasonStart('2010-10-01', '2026/2027', now), 15);
assert.strictEqual(metrics.ageAtSeasonStart('', '2025/2026', now), null);
assert.strictEqual(metrics.ageAtSeasonStart('2027-01-01', '2025/2026', now), null, 'future birth date');

// ── Expected age per level ─────────────────────────────────────────────────
const expected = [
    ['1AP-1', 6],
    ['6AP-2', 11],
    ['1APIC-1', 12],
    ['3APIC-2', 14],
    ['TCSF-1', 15],
    ['TCL/2', 15],
    ['1BACSE-1', 16],
    ['2BACSMA-3', 17],
    ['2BAC', 17]
];
expected.forEach(([section, age]) => {
    assert.strictEqual(metrics.expectedAgeForSection(section), age, `expected age for ${section}`);
});
assert.strictEqual(metrics.expectedAgeForSection('الأولى باكالوريا'), null, 'Arabic section name');
assert.strictEqual(metrics.expectedAgeForSection(''), null);
assert.strictEqual(metrics.expectedAgeForSection('1API-1'), null, 'typo section is not primary');

// ── Over-age counting ──────────────────────────────────────────────────────
const students = [
    { section: '1BACSE-1', birthDate: '2008-05-10' }, // 17 at Sept 2025 → 1 year late? no: 17-16 = 1
    { section: '1BACSE-1', birthDate: '2007-03-02' }, // 18 → 2 years late → over-age
    { section: 'TCSF-1', birthDate: '2010-09-30' }, // 15 → on track
    { section: '3APIC-2', birthDate: '2009-01-01' }, // 16 → 2 years late → over-age
    { section: 'قسم عربي', birthDate: '2007-01-01' }, // norm unknown → not computable
    { section: '2BACSE-1', birthDate: '' } // missing birth date → not computable
];
const overAge = metrics.countOverAge(students, '2025/2026', { now });
assert.strictEqual(overAge.count, 2);
assert.strictEqual(overAge.computable, 4);
assert.strictEqual(overAge.threshold, 2);
assert.ok(Math.abs(overAge.ratio - 0.5) < 1e-9);
// Custom threshold shifts the boundary; empty input is safe.
assert.strictEqual(metrics.countOverAge(students, '2025/2026', { now, threshold: 1 }).count, 3);
assert.deepStrictEqual(metrics.countOverAge([], '2025/2026'), {
    count: 0,
    computable: 0,
    ratio: 0,
    threshold: 2
});

// ── Active students ────────────────────────────────────────────────────────
assert.strictEqual(metrics.computeActive(100, 5, 3, 2), 90);
assert.strictEqual(metrics.computeActive(10, 5, 5, 5), 0, 'never negative');
assert.strictEqual(metrics.computeActive(10, -5, 0, 0), 10, 'negative inputs ignored');
assert.strictEqual(metrics.computeActive(10, 999, 0, 0), 0, 'clamped to zero');
assert.strictEqual(metrics.computeActive(0, 0, 0, 0), 0);

// ── Season deltas ──────────────────────────────────────────────────────────
assert.deepStrictEqual(metrics.pctChange(120, 100), { direction: 'up', pct: 20, absolute: 20 });
assert.deepStrictEqual(metrics.pctChange(80, 100), { direction: 'down', pct: -20, absolute: -20 });
assert.deepStrictEqual(metrics.pctChange(100, 100), { direction: 'flat', pct: 0, absolute: 0 });
assert.deepStrictEqual(metrics.pctChange(5, 0), { direction: 'new', pct: null, absolute: 5 });
assert.deepStrictEqual(metrics.pctChange(0, 0), { direction: 'flat', pct: 0, absolute: 0 });
assert.deepStrictEqual(metrics.pctChange(12, 7), { direction: 'up', pct: 71.4, absolute: 5 });
assert.strictEqual(metrics.pctChange('x', 10), null);

// ── Dashboard markup contract ──────────────────────────────────────────────
// app.js drives these ids directly; a rename in index.html must fail here.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const dashboardHtml = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const requiredDashboardIds = [
    'header-search',
    'header-search-results',
    'sj-last-updated',
    'sj-refresh-btn',
    'sj-print-btn',
    'sj-retry-btn',
    'sj-skeleton',
    'sj-error',
    'sj-error-text',
    'sj-bento',
    'sj-risk-grid',
    'sj-age-bars',
    'sj-age-legend',
    'sj-ratio-bars',
    'sj-ratio-legend',
    'sj-timeline',
    'sj-summary-total-value',
    'sj-summary-active-value',
    'sj-summary-sections-value',
    'sj-summary-overage-value',
    'sj-summary-total-delta',
    'sj-summary-active-delta',
    'sj-summary-sections-delta',
    'sj-summary-total-foot',
    'sj-summary-active-foot',
    'sj-summary-sections-foot',
    'sj-summary-overage-foot',
    'dashboard-backup-strip',
    'dashboard-backup-last',
    'dashboard-backup-create',
    'dashboard-backup-open'
];
requiredDashboardIds.forEach((id) => {
    assert.ok(dashboardHtml.includes(`id="${id}"`), `index.html keeps #${id}`);
});

// The journey section must no longer re-announce the whole dashboard.
assert.ok(!/id="student-journey-section"[^>]*aria-live/.test(dashboardHtml), 'section aria-live removed');
assert.ok(!dashboardHtml.includes('sj-loading-note'), 'legacy loading note removed');

// Module + print-system must load before app.js (defer preserves order).
const metricsScript = dashboardHtml.indexOf('js/shared/dashboard-metrics.js');
const printSystemScript = dashboardHtml.indexOf('js/print-system.js');
const appScript = dashboardHtml.indexOf('src="app.js"');
assert.ok(metricsScript > 0, 'dashboard-metrics.js script tag present');
assert.ok(printSystemScript > 0, 'print-system.js script tag present');
assert.ok(appScript > metricsScript && appScript > printSystemScript, 'app.js loads after the shared modules');

// Deep-link contract: every ?status= used by the risk cards exists as a tab.
const statusHtml = fs.readFileSync(path.join(ROOT, 'students-status.html'), 'utf8');
['dropout', 'not_enrolled', 'transferred_in'].forEach((status) => {
    assert.ok(statusHtml.includes(`data-status="${status}"`), `students-status.html has the ${status} tab`);
});

console.log('✅ dashboard-metrics: all assertions passed');
