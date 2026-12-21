/**
 * Block-level pagination for `VersionedReportRendererV2` (Céluma 1.4, #19).
 *
 * Content flows as in a word processor (#135): it fills the page it is on and whatever does not fit
 * continues on the next one. A section is never moved whole just because it does not fit the rest of
 * a page.
 *
 *   1. a block is placed whole when it fits the current page;
 *   2. otherwise it is split, beginning on that same page: its container is recreated (an empty clone,
 *      the "shell") on each page and the same rules apply to its children, recursively, down to the
 *      smallest unit that is never split (a table row, or anything marked `data-page-atomic`, such as
 *      a row of figure cards so a figure and its caption always travel together);
 *   3. a text unit (a paragraph, list item, heading or any block holding only inline content) that does
 *      not fit is split between words, so it fills the lines left and continues on the next page,
 *      keeping its inline formatting (bold, links...) and its order; the continuation keeps the same
 *      element, and every fragment but the last is marked `data-text-continues` (its last line is not
 *      the paragraph's last line);
 *      As in a word processor, a paragraph never leaves a single line at the bottom or at the top of a
 *      page: it takes a second line along, or moves to the next page when it is too short for both;
 *   4. a heading, a table head and anything marked `data-keep-with-next` (a section rule and title) are
 *      placed together with the first content that follows them, so a title is never stranded at the
 *      bottom of a page, and a decorative separator (`data-page-separator`) that would head a
 *      continuation page is left out;
 *   5. a unit that cannot be divided and does not fit even alone on an empty page (an oversize figure
 *      row, a table row, an image) is still placed (never dropped) and counted in `overflowedUnits`;
 *      the caller MUST treat that as a layout failure (the renderer marks the page host and the official
 *      render route refuses to signal readiness) instead of letting the content be silently clipped.
 *
 * Measuring is delegated (`fits`) so the algorithm has no layout dependency and can be unit tested with
 * a height model in jsdom; the renderer passes the real `scrollHeight <= clientHeight`.
 */

export interface PaginationHooks {
    /** Starts a page (`pageIndex` is zero-based) and returns the element its content goes into. */
    newPage: (pageIndex: number) => HTMLElement;
    /** `true` while everything placed in `body` still fits the page. */
    fits: (body: HTMLElement) => boolean;
    /** Lines `unit` takes as laid out; 0 when unknown, which turns the lone-line control off. */
    lineCount?: (unit: HTMLElement) => number;
}

export interface PaginationResult {
    pageCount: number;
    /** Units that did not fit even alone on an empty page (placed anyway, never dropped). */
    overflowedUnits: number;
}

/** Containers the engine may split between children. Everything else is a unit. */
const CONTAINER_TAGS = new Set([
    "DIV", "SECTION", "ARTICLE", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TFOOT", "BLOCKQUOTE",
]);
/** A container is only worth descending into when at least one child is block-level. */
const BLOCK_TAGS = new Set([
    "DIV", "SECTION", "ARTICLE", "P", "UL", "OL", "LI", "TABLE", "THEAD", "TBODY", "TFOOT", "TR",
    "H1", "H2", "H3", "H4", "H5", "H6", "HR", "BLOCKQUOTE", "PRE",
]);

export const ATOMIC_ATTR = "data-page-atomic";
export const KEEP_WITH_NEXT_ATTR = "data-keep-with-next";
/** A purely decorative rule: omitted when it would be the first thing on a continuation page. */
export const SEPARATOR_ATTR = "data-page-separator";
/**
 * Set on every fragment of a text unit split by rule 5 except its last (Céluma 1.5, #62): the
 * fragment's last line continues on the next page, so it is not the end of the paragraph.
 */
export const TEXT_CONTINUES_ATTR = "data-text-continues";

/** Fewest lines of a paragraph that may stand alone at the bottom or the top of a page. */
const MIN_LINES = 2;

const ATOMIC_INLINE_TAGS = new Set(["BR", "IMG", "SVG", "CANVAS", "INPUT", "HR"]);

/** A block whose content is only inline (text and inline markup): can be divided between words. */
function isTextSplittable(el: HTMLElement): boolean {
    if (el.hasAttribute(ATOMIC_ATTR) || isSplittable(el)) return false;
    if (el.tagName === "TABLE" || el.tagName === "TR" || ATOMIC_INLINE_TAGS.has(el.tagName)) return false;
    return (el.textContent ?? "").trim().length > 0;
}

interface TextToken {
    /** Words (with their trailing whitespace) or an indivisible inline element (`atom`). */
    text?: string;
    atom?: HTMLElement;
    /** Source inline elements the token sits inside, outermost first. */
    chain: HTMLElement[];
}

function tokenize(node: Node, chain: HTMLElement[], out: TextToken[]): void {
    node.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            (child.textContent ?? "").match(/\s*\S+\s*|\s+/g)?.forEach((text) => out.push({ text, chain }));
        } else if (child instanceof HTMLElement) {
            // Céluma 1.5 (#95): an inline element marked atomic (a rendered formula) is one token,
            // never divided between pages.
            if (ATOMIC_INLINE_TAGS.has(child.tagName) || child.hasAttribute(ATOMIC_ATTR) || !(child.textContent ?? "").trim()) {
                out.push({ atom: child, chain });
            } else {
                tokenize(child, [...chain, child], out);
            }
        }
    });
}

/** Rebuilds `shell` (an empty clone of the unit) holding `tokens`, re-creating the inline wrappers. */
function fillShell(shell: HTMLElement, tokens: TextToken[]): void {
    const stack: Array<{ src: HTMLElement; el: HTMLElement }> = [];
    tokens.forEach((token) => {
        let common = 0;
        while (common < stack.length && common < token.chain.length && stack[common].src === token.chain[common]) common += 1;
        stack.length = common;
        for (let i = common; i < token.chain.length; i += 1) {
            const el = token.chain[i].cloneNode(false) as HTMLElement;
            (stack.length ? stack[stack.length - 1].el : shell).appendChild(el);
            stack.push({ src: token.chain[i], el });
        }
        const target = stack.length ? stack[stack.length - 1].el : shell;
        target.appendChild(token.atom ? (token.atom.cloneNode(true) as HTMLElement) : document.createTextNode(token.text ?? ""));
    });
}

function isSplittable(el: HTMLElement): boolean {
    if (el.hasAttribute(ATOMIC_ATTR)) return false;
    if (!CONTAINER_TAGS.has(el.tagName)) return false;
    return Array.from(el.children).some((child) => BLOCK_TAGS.has(child.tagName));
}

/**
 * A copy of `block` without its leading decorative separator, or `null` when it does not open with one
 * (rule 4: such a rule never heads a continuation page).
 */
function withoutLeadingSeparator(block: HTMLElement): HTMLElement | null {
    const first = block.firstElementChild;
    if (!first?.hasAttribute(SEPARATOR_ATTR) || block.hasAttribute(ATOMIC_ATTR)) return null;
    const nodes = Array.from(block.childNodes);
    if (nodes.slice(0, nodes.indexOf(first)).some((n) => (n.textContent ?? "").trim() !== "")) return null;
    const trimmed = block.cloneNode(true) as HTMLElement;
    trimmed.firstElementChild!.remove();
    return trimmed;
}

/** Rule 4: what must not be the last thing on a page. */
function keepsWithNext(el: HTMLElement): boolean {
    return el.hasAttribute(KEEP_WITH_NEXT_ATTR) || /^(H[1-6]|THEAD)$/.test(el.tagName);
}

/** The nodes of `parent` as placeable elements: loose text becomes a span, layout whitespace is dropped. */
function childUnits(parent: HTMLElement, nested: boolean): HTMLElement[] {
    const out: HTMLElement[] = [];
    parent.childNodes.forEach((child) => {
        if (child.nodeType === Node.TEXT_NODE) {
            const text = child.textContent ?? "";
            if (nested && text.trim() === "") return;
            const span = document.createElement("span");
            span.textContent = text;
            out.push(span);
        } else if (child instanceof HTMLElement) {
            out.push(child);
        }
    });
    return out;
}

class Page {
    readonly body: HTMLElement;
    /** Shell clones created on THIS page, by the source container they stand for. */
    readonly shells = new Map<HTMLElement, HTMLElement>();
    constructor(body: HTMLElement) {
        this.body = body;
    }
    get isEmpty(): boolean {
        return this.body.childElementCount === 0;
    }
}

interface Placement {
    nodes: HTMLElement[];
    createdShells: HTMLElement[];
    createdFor: HTMLElement[];
}

const emptyPlacement = (): Placement => ({ nodes: [], createdShells: [], createdFor: [] });

export function paginateSource(root: HTMLElement, hooks: PaginationHooks): PaginationResult {
    let pageIndex = 0;
    let page = new Page(hooks.newPage(pageIndex));
    let overflowedUnits = 0;

    const startPage = () => {
        pageIndex += 1;
        page = new Page(hooks.newPage(pageIndex));
    };

    /** Appends clones of `nodes` under the shells of `chain`, creating any shell this page lacks. */
    const attach = (
        nodes: HTMLElement[], chain: HTMLElement[], placement: Placement, deep = true,
        /** The source element a rebuilt fragment stands for. */
        origin: HTMLElement = nodes[0],
    ) => {
        let parent: HTMLElement = page.body;
        chain.forEach((source, depth) => {
            let shell = page.shells.get(source);
            if (!shell) {
                shell = source.cloneNode(false) as HTMLElement;
                // A list continued on a new page keeps counting from where it left off.
                const next = chain[depth + 1] ?? origin;
                if (source.tagName === "OL" && next.tagName === "LI") {
                    const index = Array.from(source.children).indexOf(next);
                    if (index > 0) {
                        shell.setAttribute("start", String((Number(source.getAttribute("start")) || 1) + index));
                    }
                }
                // A list item continued on a new page does not print a second bullet.
                if (source.tagName === "LI" && shelled.has(source)) shell.style.listStyleType = "none";
                parent.appendChild(shell);
                page.shells.set(source, shell);
                placement.createdShells.push(shell);
                placement.createdFor.push(source);
            }
            parent = shell;
        });
        nodes.forEach((node) => {
            const clone = deep ? (node.cloneNode(true) as HTMLElement) : node;
            parent.appendChild(clone);
            placement.nodes.push(clone);
        });
    };

    /** Containers that already hold placed content on some page. */
    const shelled = new Set<HTMLElement>();
    const keep = (placement: Placement) => placement.createdFor.forEach((source) => shelled.add(source));

    const rollback = (placement: Placement) => {
        placement.nodes.forEach((node) => node.remove());
        placement.createdShells.forEach((shell) => shell.remove());
        placement.createdFor.forEach((source) => page.shells.delete(source));
    };

    /** Headings waiting for the first content after them (rule 4): placed together with it. */
    let pending: Array<{ node: HTMLElement; chain: HTMLElement[] }> = [];

    const headsContinuation = () => pageIndex > 0 && page.isEmpty;

    const attachPending = (placement: Placement) => {
        pending.forEach(({ node, chain }) => {
            if (headsContinuation() && node.hasAttribute(SEPARATOR_ATTR)) return;
            attach([node], chain, placement);
        });
    };

    const flushPending = () => {
        const placement = emptyPlacement();
        attachPending(placement);
        keep(placement);
        pending = [];
    };

    /** Places `node` (after the pending headings) if it all fits the current page. */
    const tryPlace = (node: HTMLElement, chain: HTMLElement[], deep = true): boolean => {
        const placement = emptyPlacement();
        attachPending(placement);
        const trimmed = headsContinuation() ? withoutLeadingSeparator(node) : null;
        attach([trimmed ?? node], chain, placement, deep);
        if (hooks.fits(page.body)) {
            keep(placement);
            return true;
        }
        rollback(placement);
        return false;
    };

    const placeBlock = (node: HTMLElement, chain: HTMLElement[]) => {
        if (headsContinuation() && !pending.length && node.hasAttribute(SEPARATOR_ATTR)) return;
        if (tryPlace(node, chain)) {
            pending = [];
            return;
        }
        // Rules 2-3: continue from here.
        if (isSplittable(node)) {
            placeSequence(childUnits(node, true), [...chain, node]);
            return;
        }
        if (isTextSplittable(node)) {
            splitText(node, chain);
            return;
        }
        // Indivisible: it moves whole.
        if (!page.isEmpty) {
            startPage();
            if (tryPlace(node, chain)) {
                pending = [];
                return;
            }
        }
        if (pending.length) {
            // The headings and this unit cannot share a page: nothing left to keep together.
            flushPending();
            placeBlock(node, chain);
            return;
        }
        attach([node], chain, emptyPlacement());
        overflowedUnits += 1;
    };

    /** Rule 3: fills the lines left on the page and carries the rest over. */
    const splitText = (node: HTMLElement, chain: HTMLElement[]) => {
        const tokens: TextToken[] = [];
        tokenize(node, [], tokens);
        let from = 0;
        let continuation = false;
        const build = (count: number, start = from): HTMLElement => {
            const shell = node.cloneNode(false) as HTMLElement;
            if (continuation && node.tagName === "LI") shell.style.listStyleType = "none";
            fillShell(shell, tokens.slice(start, start + count));
            return shell;
        };
        const fitsCount = (count: number): boolean => {
            const placement = emptyPlacement();
            attachPending(placement);
            attach([build(count)], chain, placement, false, node);
            const ok = hooks.fits(page.body);
            rollback(placement);
            return ok;
        };
        const linesOf = (start: number, count: number): number => {
            if (!hooks.lineCount) return 0;
            const placement = emptyPlacement();
            attach([build(count, start)], chain, placement, false, node);
            const lines = hooks.lineCount(placement.nodes[0]);
            rollback(placement);
            return lines;
        };
        /**
         * How many of the `count` tokens that fit to keep here so that no line is left alone on either
         * page; 0 moves the text to the next page. On an empty page there is nowhere better to go.
         */
        const withoutLoneLines = (count: number): number => {
            const here = linesOf(from, count);
            if (!here) return count;
            let keep = count;
            let kept = here;
            if (linesOf(from + count, tokens.length - from - count) < MIN_LINES) {
                // Take the last line along: the longest start that is one line shorter.
                let lo = 0;
                let hi = count - 1;
                while (lo < hi) {
                    const mid = Math.ceil((lo + hi) / 2);
                    if (linesOf(from, mid) < here) lo = mid; else hi = mid - 1;
                }
                keep = lo;
                kept = here - 1;
            }
            if (keep > 0 && kept >= MIN_LINES) return keep;
            return page.isEmpty ? count : 0;
        };
        /** Puts the next `count` tokens on this page, after the pending headings. */
        const commit = (count: number) => {
            const piece = build(count);
            // Céluma 1.5 (#62): a fragment that the unit continues after is not the unit's end, so
            // its last line is not a paragraph's last line (a justified paragraph justifies it too).
            if (from + count < tokens.length) piece.setAttribute(TEXT_CONTINUES_ATTR, "true");
            flushPending();
            const placement = emptyPlacement();
            attach([piece], chain, placement, false, node);
            keep(placement);
            from += count;
            continuation = true;
        };
        while (from < tokens.length) {
            let lo = 0;
            let hi = tokens.length - from;
            while (lo < hi) {
                const mid = Math.ceil((lo + hi) / 2);
                if (fitsCount(mid)) lo = mid; else hi = mid - 1;
            }
            if (lo === 0) {
                if (!page.isEmpty) {
                    startPage();
                } else if (pending.length) {
                    flushPending();
                } else {
                    // Not even one word/element fits an empty page: indivisible, report it.
                    commit(1);
                    overflowedUnits += 1;
                }
                continue;
            }
            if (lo < tokens.length - from) {
                lo = withoutLoneLines(lo);
                if (lo === 0) {
                    startPage();
                    continue;
                }
            }
            commit(lo);
            if (from < tokens.length) startPage();
        }
    };

    const placeSequence = (units: HTMLElement[], chain: HTMLElement[]) => {
        units.forEach((unit, i) => {
            if (keepsWithNext(unit) && i + 1 < units.length) pending.push({ node: unit, chain });
            else placeBlock(unit, chain);
        });
    };

    placeSequence(childUnits(root, false), []);
    return { pageCount: pageIndex + 1, overflowedUnits };
}
