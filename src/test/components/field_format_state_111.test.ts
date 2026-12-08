/**
 * Céluma 1.5 (#111): the state behind the simplified *Formato* dialog. Every control shows the
 * effective value; an untouched dialog returns the stored value itself; a control the user changes is
 * stored explicitly, even when equal to what the level inherits (ADR 0028 decision 3); an explicit
 * Compacta wins over an inherited «Igual que la primera página»; Restablecer goes back to inheriting.
 * Synthetic values only.
 */
import { describe, expect, it } from "vitest";
import {
    EMPTY_FIELD_FORMAT,
    fieldFormatFromState,
    formatSelectionFor,
    initialFormatState,
    selectFormat,
    type FieldFormatValue,
} from "../../components/report/field_format_state";

const TEMPLATE_MATCH: FieldFormatValue = { firstPage: { size_pt: 12 }, band: { match_first_page: true } };
const TEMPLATE_OWN: FieldFormatValue = { firstPage: {}, band: { size_pt: 9, italic: true } };

describe("#111 field format state", () => {
    it("shows effective values: built-in defaults, template values, stored values", () => {
        expect(formatSelectionFor(EMPTY_FIELD_FORMAT)).toEqual({
            firstSize: 10, mode: "compact", own: { size_pt: 8, bold: false, italic: false, underline: false },
        });
        expect(formatSelectionFor(EMPTY_FIELD_FORMAT, TEMPLATE_OWN).own).toEqual({ size_pt: 9, bold: false, italic: true, underline: false });
        expect(formatSelectionFor(EMPTY_FIELD_FORMAT, TEMPLATE_MATCH)).toMatchObject({ firstSize: 12, mode: "match" });
        expect(formatSelectionFor({ firstPage: {}, band: { match_first_page: false } }, TEMPLATE_MATCH).mode).toBe("compact");
    });

    it("an untouched dialog returns the stored value itself: overrides, inheritance, stray values", () => {
        for (const stored of [
            EMPTY_FIELD_FORMAT,
            { firstPage: { size_pt: 10 }, band: { size_pt: 8, match_first_page: false } },
            { firstPage: {}, band: { match_first_page: true, size_pt: 12 } },
        ] as FieldFormatValue[]) {
            expect(fieldFormatFromState(initialFormatState(stored, TEMPLATE_OWN))).toBe(stored);
        }
    });

    it("a changed control is stored explicitly, even when it equals the inherited value", () => {
        let state = initialFormatState(EMPTY_FIELD_FORMAT, TEMPLATE_OWN);
        state = selectFormat(state, { own: { size_pt: 11 }, firstSize: 14 });
        expect(fieldFormatFromState(state)).toEqual({ firstPage: { size_pt: 14 }, band: { size_pt: 11 } });
        // Back to what the template gives: still the user's explicit choice; untouched properties inherit.
        state = selectFormat(state, { own: { size_pt: 9 }, firstSize: 10 });
        expect(fieldFormatFromState(state)).toEqual({ firstPage: { size_pt: 10 }, band: { size_pt: 9 } });
    });

    it("untouched properties keep what was stored next to a changed one", () => {
        const stored: FieldFormatValue = { firstPage: { size_pt: 12 }, band: { bold: true } };
        const state = selectFormat(initialFormatState(stored, TEMPLATE_OWN), { own: { italic: false } });
        expect(fieldFormatFromState(state)).toEqual({ firstPage: { size_pt: 12 }, band: { bold: true, italic: false } });
    });

    it("an explicit Compacta over an inherited match is stored as match_first_page: false", () => {
        const state = selectFormat(initialFormatState(EMPTY_FIELD_FORMAT, TEMPLATE_MATCH), { mode: "compact" });
        expect(fieldFormatFromState(state)).toEqual({ firstPage: {}, band: { match_first_page: false } });
    });

    it("choosing «Igual que la primera página» stores it explicitly and drops the band's own values", () => {
        const stored: FieldFormatValue = { firstPage: {}, band: { size_pt: 11, bold: true } };
        expect(fieldFormatFromState(selectFormat(initialFormatState(stored), { mode: "match" })))
            .toEqual({ firstPage: {}, band: { match_first_page: true } });
        // Equal to the template's choice, still explicit.
        const explicitCompact: FieldFormatValue = { firstPage: {}, band: { match_first_page: false, size_pt: 9 } };
        expect(fieldFormatFromState(selectFormat(initialFormatState(explicitCompact, TEMPLATE_MATCH), { mode: "match" })))
            .toEqual({ firstPage: {}, band: { match_first_page: true } });
    });

    it("Compacta and back to the built-in default in a template stores explicit equal values", () => {
        let state = initialFormatState(EMPTY_FIELD_FORMAT);
        state = selectFormat(state, { mode: "match" });
        state = selectFormat(state, { mode: "compact", own: { size_pt: 8 } });
        expect(fieldFormatFromState(state)).toEqual({ firstPage: {}, band: { size_pt: 8, match_first_page: false } });
    });

    it("reset (an empty baseline) resolves to the inherited selection and stores nothing", () => {
        const reset = initialFormatState(EMPTY_FIELD_FORMAT, TEMPLATE_MATCH);
        expect(reset.current).toMatchObject({ firstSize: 12, mode: "match" });
        expect(fieldFormatFromState(reset)).toEqual(EMPTY_FIELD_FORMAT);
    });
});
