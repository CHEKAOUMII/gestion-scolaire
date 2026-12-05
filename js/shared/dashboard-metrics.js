/**
 * dashboard-metrics.js — pure metric helpers for the dashboard (index.html).
 *
 * Keeps the arithmetic that drives the Student Journey cards out of `app.js` so it
 * can be unit-tested in plain Node (dual-export: CommonJS + browser global
 * `DashboardMetrics`, same pattern as js/shared/errors/*.js).
 *
 * Conventions:
 *  - A school year is `YYYY/YYYY+1` (e.g. `2025/2026`).
 *  - Ages are measured on 30 September of the season's start year (the start of the
 *    Moroccan school year), never "today", so a past season keeps its own ages.
 *  - "Over-age" = at least `threshold` (default 2) years above the level's norm.
 */
(function (root, factory) {
    const api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (root) root.DashboardMetrics = api;
})(typeof window !== 'undefined' ? window : typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const SCHOOL_YEAR_PATTERN = /^(\d{4})\/(\d{4})$/;
    const SEASON_CUTOFF_MONTH = 8; // September (0-based)
    const SEASON_CUTOFF_DAY = 30;
    const DEFAULT_OVER_AGE_THRESHOLD = 2;

    /**
     * Parse `YYYY/YYYY+1`. Returns null for anything else, including non-consecutive
     * ranges such as `1999/2050`.
     * @param {string} value
     * @returns {{startYear:number, endYear:number, label:string}|null}
     */
    function parseSchoolYear(value) {
        const match = SCHOOL_YEAR_PATTERN.exec(String(value == null ? '' : value).trim());
        if (!match) return null;
        const startYear = Number(match[1]);
        const endYear = Number(match[2]);
        if (endYear !== startYear + 1) return null;
        return { startYear, endYear, label: `${startYear}/${endYear}` };
    }

    /**
     * Previous season label, or null when the year is unparseable.
     * @param {string} value
     * @returns {string|null}
     */
    function previousSchoolYear(value) {
        const parsed = parseSchoolYear(value);
        return parsed ? `${parsed.startYear - 1}/${parsed.startYear}` : null;
    }

    /**
     * Reference date used for ages: 30 September of the season start year.
     * Falls back to the current calendar year when the season is unparseable.
     * @param {string} schoolYear
     * @param {Date} [now]
     * @returns {Date}
     */
    function seasonCutoff(schoolYear, now) {
        const parsed = parseSchoolYear(schoolYear);
        const current =
            now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
        const startYear = parsed ? parsed.startYear : current.getFullYear();
        return new Date(startYear, SEASON_CUTOFF_MONTH, SEASON_CUTOFF_DAY);
    }

    /**
     * Parse the birth-date shapes stored by the app/imports (`YYYY-MM-DD` or `DD/MM/YYYY`).
     * @param {string} value
     * @returns {{year:number, month:number, day:number}|null}
     */
    function parseBirthDate(value) {
        const raw = String(value == null ? '' : value).trim();
        if (!raw) return null;
        let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
        let year;
        let month;
        let day;
        if (match) {
            year = Number(match[1]);
            month = Number(match[2]);
            day = Number(match[3]);
        } else {
            match = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/.exec(raw);
            if (!match) return null;
            day = Number(match[1]);
            month = Number(match[2]);
            year = Number(match[3]);
        }
        if (month < 1 || month > 12 || day < 1 || day > 31) return null;
        return { year, month, day };
    }

    /**
     * Age on the season cutoff. A student born on 30 September counts the year;
     * a student born on 1 October does not.
     * @param {string} birthDate
     * @param {string} schoolYear
     * @param {Date} [now]
     * @returns {number|null} null when the date is missing, invalid or in the future
     */
    function ageAtSeasonStart(birthDate, schoolYear, now) {
        const birth = parseBirthDate(birthDate);
        if (!birth) return null;
        const cutoff = seasonCutoff(schoolYear, now);
        if (birth.year > cutoff.getFullYear()) return null;
        if (birth.year === cutoff.getFullYear()) {
            const cutoffMonth = cutoff.getMonth() + 1;
            if (birth.month > cutoffMonth || (birth.month === cutoffMonth && birth.day > cutoff.getDate())) {
                return null;
            }
        }
        let age = cutoff.getFullYear() - birth.year;
        const cutoffMonth = cutoff.getMonth() + 1;
        if (cutoffMonth < birth.month || (cutoffMonth === birth.month && cutoff.getDate() < birth.day)) {
            age -= 1;
        }
        return age >= 0 ? age : null;
    }

    /**
     * Norm age (at 30 September) for a section code.
     * Covers primary (`1AP`–`6AP`), collegial (`1APIC`–`3APIC`), common core (`TC*`)
     * and both baccalaureate years. Unknown/Arabic-only section names return null.
     * @param {string} section
     * @returns {number|null}
     */
    function expectedAgeForSection(section) {
        const normalized = String(section == null ? '' : section)
            .toUpperCase()
            .trim()
            .replace(/[-_\s]*\d+$/, '');
        if (!normalized) return null;
        let match = /^([1-3])APIC/.exec(normalized);
        if (match) return 11 + Number(match[1]);
        match = /^([1-6])AP(?![A-Z])/.exec(normalized);
        if (match) return 5 + Number(match[1]);
        if (/^TC/.test(normalized)) return 15;
        if (/^1BAC/.test(normalized)) return 16;
        if (/^2BAC/.test(normalized)) return 17;
        return null;
    }

    /**
     * Count students at least `threshold` years above their level's norm.
     * @param {Array<object>} students
     * @param {string} schoolYear
     * @param {{threshold?:number, now?:Date}} [options]
     * @returns {{count:number, computable:number, ratio:number, threshold:number}}
     *          `computable` = students whose age and norm could both be resolved.
     */
    function countOverAge(students, schoolYear, options) {
        const opts = options || {};
        const threshold =
            Number.isFinite(opts.threshold) && opts.threshold > 0 ? opts.threshold : DEFAULT_OVER_AGE_THRESHOLD;
        const list = Array.isArray(students) ? students : [];
        let count = 0;
        let computable = 0;
        list.forEach((student) => {
            if (!student) return;
            const expected = expectedAgeForSection(student.section);
            if (expected == null) return;
            const age = ageAtSeasonStart(student.birthDate || student.birth_date, schoolYear, opts.now);
            if (age == null) return;
            computable += 1;
            if (age - expected >= threshold) count += 1;
        });
        return {
            count,
            computable,
            ratio: computable > 0 ? count / computable : 0,
            threshold
        };
    }

    /**
     * Students actually in school: total minus every exit status, clamped to [0, total].
     * @param {number} total
     * @param {number} dropouts
     * @param {number} notEnrolled
     * @param {number} expelled
     * @returns {number}
     */
    function computeActive(total, dropouts, notEnrolled, expelled) {
        const base = Number(total) || 0;
        const removed = [dropouts, notEnrolled, expelled].reduce((sum, value) => {
            const n = Number(value);
            return sum + (Number.isFinite(n) && n > 0 ? n : 0);
        }, 0);
        return Math.min(Math.max(base - removed, 0), Math.max(base, 0));
    }

    /**
     * Season-over-season change.
     * @param {number} current
     * @param {number} previous
     * @returns {{direction:'up'|'down'|'flat'|'new', pct:number|null, absolute:number}|null}
     *          `new` = no previous base to compare against; null = non-numeric input
     */
    function pctChange(current, previous) {
        const now = Number(current);
        const before = Number(previous);
        if (!Number.isFinite(now) || !Number.isFinite(before)) return null;
        const absolute = now - before;
        if (before === 0) {
            if (now === 0) return { direction: 'flat', pct: 0, absolute: 0 };
            return { direction: 'new', pct: null, absolute };
        }
        const pct = Math.round((absolute / before) * 1000) / 10;
        return {
            direction: absolute > 0 ? 'up' : absolute < 0 ? 'down' : 'flat',
            pct,
            absolute
        };
    }

    return {
        parseSchoolYear,
        previousSchoolYear,
        seasonCutoff,
        parseBirthDate,
        ageAtSeasonStart,
        expectedAgeForSection,
        countOverAge,
        computeActive,
        pctChange,
        DEFAULT_OVER_AGE_THRESHOLD
    };
});
