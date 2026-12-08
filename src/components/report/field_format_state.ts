/**
 * Céluma 1.5 (#111): the state behind the shared *Formato* dialog of a base field — what each control
 * shows (the effective value) and which explicit values that selection stores at the dialog's level
 * (template defaults or report overrides). See `band_style_dialog.tsx` for the rules.
 */
import {
    BAND_STYLE_PROPERTIES,
    resolveBandStyle,
    resolveFirstPageStyle,
    type BandStyle,
    type BandStyleProperty,
    type FirstPageStyle,
    type ResolvedBandStyle,
} from "./report_layout";

export const MODE_COMPACT = "compact";
export const MODE_MATCH = "match";
export type TypographyMode = typeof MODE_COMPACT | typeof MODE_MATCH;

export const TYPOGRAPHY_MODE_LABELS: Record<TypographyMode, string> = {
    compact: "Compacta (predeterminada)",
    match: "Igual que la primera página",
};

export interface FieldFormatValue {
    firstPage: FirstPageStyle;
    band: BandStyle;
}

export const EMPTY_FIELD_FORMAT: FieldFormatValue = { firstPage: {}, band: {} };

/** What the controls show: the effective choice of each. */
export interface FormatSelection {
    firstSize: number;
    mode: TypographyMode;
    /** The compact band's own values (used while `mode` is compact). */
    own: ResolvedBandStyle;
}

/** A control of the dialog: the page-1 size, the typography mode or one compact band property. */
export type FormatControl = "firstSize" | "mode" | BandStyleProperty;

export interface FormatDialogState {
    /** The explicit values the dialog started from (the stored value, or nothing after Restablecer). */
    baseline: FieldFormatValue;
    /** What the controls show. */
    current: FormatSelection;
    /** The controls the user changed since the dialog opened (or since Restablecer). */
    touched: Partial<Record<FormatControl, true>>;
}

function withoutMatch(style: BandStyle | null | undefined): BandStyle {
    const { match_first_page: _m, ...rest } = style ?? {};
    void _m;
    return rest;
}

/** The effective selection of a stored level over what it inherits. */
export function formatSelectionFor(stored: FieldFormatValue, inherited: FieldFormatValue = EMPTY_FIELD_FORMAT): FormatSelection {
    const firstSize = resolveFirstPageStyle(stored.firstPage, inherited.firstPage).size_pt;
    const matches = resolveBandStyle(stored.band, inherited.band, firstSize).matchFirstPage;
    return {
        firstSize,
        mode: matches ? MODE_MATCH : MODE_COMPACT,
        own: resolveBandStyle(withoutMatch(stored.band), withoutMatch(inherited.band)).style,
    };
}

/** The dialog as it opens on `stored` (or, with an empty `stored`, right after Restablecer). */
export function initialFormatState(stored: FieldFormatValue, inherited: FieldFormatValue = EMPTY_FIELD_FORMAT): FormatDialogState {
    return { baseline: stored, current: formatSelectionFor(stored, inherited), touched: {} };
}

/** The user chose a value in one or more controls: they show it and it will be stored explicitly. */
export function selectFormat(
    state: FormatDialogState,
    patch: { firstSize?: number; mode?: TypographyMode; own?: Partial<ResolvedBandStyle> },
): FormatDialogState {
    const touched = { ...state.touched };
    const current: FormatSelection = { ...state.current, own: { ...state.current.own } };
    if (patch.firstSize !== undefined) { current.firstSize = patch.firstSize; touched.firstSize = true; }
    if (patch.mode !== undefined) { current.mode = patch.mode; touched.mode = true; }
    for (const prop of BAND_STYLE_PROPERTIES) {
        const v = patch.own?.[prop];
        if (v !== undefined) { (current.own as Record<string, unknown>)[prop] = v; touched[prop] = true; }
    }
    return { ...state, current, touched };
}

/**
 * The explicit values the dialog stores at its level (ADR 0028 decision 3):
 * - a control the user did not change keeps exactly what was stored (explicit or inherited), so an
 *   untouched dialog returns the stored value itself;
 * - a control the user changed stores the chosen value explicitly, even when it equals what the level
 *   inherits (only Restablecer goes back to inheriting);
 * - choosing «Igual que la primera página» stores `match_first_page: true` and drops the band's own
 *   values (unused); choosing «Compacta» stores `match_first_page: false`, which wins over a template
 *   that follows page 1.
 */
export function fieldFormatFromState(state: FormatDialogState): FieldFormatValue {
    const { baseline, current, touched } = state;
    if (Object.keys(touched).length === 0) return baseline;

    const firstSize = touched.firstSize ? current.firstSize : baseline.firstPage.size_pt;
    const firstPage: FirstPageStyle = firstSize === undefined ? {} : { size_pt: firstSize };

    const band: BandStyle = {};
    const matchChosen = touched.mode && current.mode === MODE_MATCH;
    if (!matchChosen) {
        for (const prop of BAND_STYLE_PROPERTIES) {
            const v = touched[prop] ? current.own[prop] : baseline.band[prop];
            if (v !== undefined) (band as Record<string, unknown>)[prop] = v;
        }
    }
    const match = touched.mode ? current.mode === MODE_MATCH : baseline.band.match_first_page;
    if (match !== undefined) band.match_first_page = match;
    return { firstPage, band };
}
