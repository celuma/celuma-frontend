/**
 * Céluma 1.5 (#97): continuation-band formatting and report-level structure, in a real browser.
 *
 * Renders synthetic reports (harness `?composition=<json>`, src/test/fixtures/reports/
 * composition_scenarios.ts) through the real renderer and asserts on MEASURED geometry:
 *
 * - No formatting configured: the band is drawn at 8 pt with bold labels and regular values, and an
 *   empty `report_layout` gives exactly the same geometry (no-override parity).
 * - Mixed styles: template default + report override + default rows coexist in one band; long
 *   labels and values wrap inside the band without clipping; the body of every continuation page
 *   starts below the MEASURED band (pagination reserves its real height) and nothing overflows.
 * - Page 1 keeps its 10 pt general-data block whatever the band formatting.
 * - Added fields/sections print in the report's order.
 * - The official render route renders the same pages and `page.pdf()` carries the band text on
 *   pages 2+ (read with pdf.js).
 *
 * `CELUMA_97_OUT=<dir>` saves small element screenshots (synthetic data) for the handoff.
 */
import { expect, test, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import type { CompositionScenario } from "../src/test/fixtures/reports/composition_scenarios";

const OUT = process.env.CELUMA_97_OUT;
const PX_PER_PT = 96 / 72;
const PX_PER_MM = 96 / 25.4;

interface BandItem { key: string; fontPx: number; weight: string; italic: boolean; underline: boolean; lines: number; clipped: boolean; inside: boolean; top: number; bottom: number; left: number }
interface PageFacts {
    bandTop: number | null;
    bandBottom: number | null;
    bodyTop: number;
    bodyOverflow: number;
    items: BandItem[];
    bandText: string | null;
    generalFontPx: number[];
    generalLabels: string[];
    bodyText: string;
}

async function load(page: Page, scenario: CompositionScenario, name?: string): Promise<PageFacts[]> {
    await page.goto(`/?composition=${encodeURIComponent(JSON.stringify(scenario))}`);
    await page.waitForSelector('#pages-host[data-ready="true"]');
    await page.waitForTimeout(250);
    const facts = await page.evaluate(() => {
        const pages = Array.from(document.querySelectorAll<HTMLElement>("#pages-host div")).filter(
            (d) => d.style.width === "8.5in" && d.style.position === "relative",
        );
        const lines = (el: Element) => {
            const centres: number[] = [];
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            for (let n = walker.nextNode(); n; n = walker.nextNode()) {
                const range = document.createRange();
                range.selectNodeContents(n);
                Array.from(range.getClientRects()).filter((r) => r.width > 0).forEach((r) => centres.push(r.top + r.height / 2));
            }
            centres.sort((a, b) => a - b);
            return centres.reduce<number[]>((acc, c) => (acc.length && c - acc[acc.length - 1] <= 4 ? acc : [...acc, c]), []).length;
        };
        return pages.map((p) => {
            const band = p.querySelector<HTMLElement>('[data-page-band="repeated-fields"]');
            const body = p.querySelector<HTMLElement>('[data-page-region="body"]')!;
            const bandRect = band?.getBoundingClientRect() ?? null;
            const general = Array.from(body.querySelectorAll<HTMLElement>(":scope > div > p")).filter((x) => x.firstElementChild?.tagName === "B");
            return {
                bandTop: bandRect ? bandRect.top : null,
                bandBottom: bandRect ? bandRect.bottom : null,
                bodyTop: body.getBoundingClientRect().top,
                bodyOverflow: body.scrollHeight - body.clientHeight,
                items: band
                    ? Array.from(band.querySelectorAll<HTMLElement>("[data-repeated-field]")).map((i) => {
                        const cs = getComputedStyle(i);
                        const r = i.getBoundingClientRect();
                        return {
                            key: i.dataset.repeatedField ?? "",
                            fontPx: parseFloat(cs.fontSize),
                            weight: cs.fontWeight,
                            italic: cs.fontStyle === "italic",
                            underline: cs.textDecorationLine.includes("underline"),
                            lines: lines(i),
                            clipped: i.scrollWidth > i.clientWidth + 1 || i.scrollHeight > i.clientHeight + 1,
                            top: r.top,
                            bottom: r.bottom,
                            left: r.left - bandRect!.left,
                            inside: r.left >= bandRect!.left - 0.5 && r.right <= bandRect!.right + 0.5
                                && r.top >= bandRect!.top - 0.5 && r.bottom <= bandRect!.bottom + 0.5,
                        };
                    })
                    : [],
                bandText: band?.textContent ?? null,
                generalFontPx: general.map((g) => parseFloat(getComputedStyle(g).fontSize)),
                generalLabels: general.map((g) => g.firstElementChild!.textContent ?? ""),
                bodyText: body.textContent ?? "",
            };
        });
    });
    if (OUT && name) {
        mkdirSync(OUT, { recursive: true });
        const pageEls = page.locator('#pages-host div[style*="8.5in"][style*="relative"]');
        const second = pageEls.nth(1);
        await second.locator('[data-page-band="repeated-fields"]').screenshot({ path: path.join(OUT, `${name}-band-p2.png`) });
        await second.screenshot({ path: path.join(OUT, `${name}-page2.png`), clip: undefined });
    }
    return facts;
}

const LONG_LABEL = "Médicos solicitantes responsables del estudio y de la interpretación clínica sintética";
const base: CompositionScenario = {
    paragraphs: 16, paragraphRepeats: 5, longValues: true, signature: "unsigned",
    repeat: ["order_code", "patient", "requesting_physician"],
    labels: { requesting_physician: LONG_LABEL },
};
const mixed: CompositionScenario = {
    ...base,
    templateBandStyle: { patient: { size_pt: 10 }, order_code: { underline: true } },
    reportLayout: {
        version: 1,
        band_style: { patient: { size_pt: 14, bold: true }, requesting_physician: { italic: true }, order_code: { underline: false } },
    },
};

function expectCoherent(pages: PageFacts[]) {
    expect(pages.length).toBeGreaterThanOrEqual(3);
    expect(pages[0].bandTop).toBeNull();
    pages.forEach((p, i) => {
        expect(p.bodyOverflow, `page ${i + 1} body overflow`).toBeLessThanOrEqual(1);
        if (i === 0) return;
        expect(p.bandTop, `page ${i + 1} band`).not.toBeNull();
        // The body starts below the measured band plus its 2 mm gap: the band's real height is reserved.
        expect(p.bodyTop).toBeGreaterThanOrEqual(p.bandBottom! + 2 * PX_PER_MM - 1);
        p.items.forEach((it) => {
            expect(it.clipped, `${it.key} clipped on page ${i + 1}`).toBe(false);
            expect(it.inside, `${it.key} outside the band on page ${i + 1}`).toBe(true);
        });
    });
    // Every filler paragraph is printed exactly once, in order.
    const text = pages.map((p) => p.bodyText).join(" ");
    for (let n = 1; n <= 16; n += 1) expect(text.split(`Párrafo sintético ${n}.`).length - 1).toBe(1);
}

test.describe("#97 continuation band", () => {
    test("no formatting configured: the accepted 8 pt band, and an empty report_layout is identical", async ({ page }) => {
        const plain = await load(page, base, "default");
        expectCoherent(plain);
        const p2 = plain[1];
        expect(p2.items.map((i) => i.key)).toEqual(["order_code", "patient", "requesting_physician"]);
        p2.items.forEach((i) => {
            expect(i.fontPx).toBeCloseTo(8 * PX_PER_PT, 1);
            expect(i.italic).toBe(false);
            expect(i.underline).toBe(false);
        });
        // The long label and the long physician list wrap inside the band.
        expect(p2.items.find((i) => i.key === "requesting_physician")!.lines).toBeGreaterThan(1);

        const empty = await load(page, { ...base, reportLayout: { version: 1 } });
        expect(empty.length).toBe(plain.length);
        empty.forEach((p, i) => {
            expect(p.bandBottom).toBe(plain[i].bandBottom);
            expect(p.bodyTop).toBe(plain[i].bodyTop);
            expect(p.bodyText).toBe(plain[i].bodyText);
        });
    });

    test("mixed styles coexist, wrap without clipping and push the body down by the measured band", async ({ page }) => {
        const plain = await load(page, base);
        const styled = await load(page, mixed, "mixed");
        expectCoherent(styled);
        const items = Object.fromEntries(styled[1].items.map((i) => [i.key, i]));
        // Report override (14 pt, bold) over the template's 10 pt.
        expect(items.patient.fontPx).toBeCloseTo(14 * PX_PER_PT, 1);
        expect(Number(items.patient.weight)).toBeGreaterThanOrEqual(700);
        // Report italic on a field with no template default; size stays the renderer's 8 pt.
        expect(items.requesting_physician.italic).toBe(true);
        expect(items.requesting_physician.fontPx).toBeCloseTo(8 * PX_PER_PT, 1);
        // An explicit "no underline" over the template's underline: back to the default look.
        expect(items.order_code.underline).toBe(false);
        expect(items.order_code.fontPx).toBeCloseTo(8 * PX_PER_PT, 1);
        // A taller band leaves less body on continuation pages, never overlapping it.
        expect(styled[1].bandBottom! - styled[1].bandTop!).toBeGreaterThan(plain[1].bandBottom! - plain[1].bandTop!);
        expect(styled[1].bodyTop).toBeGreaterThan(plain[1].bodyTop);
        expect(styled.length).toBeGreaterThanOrEqual(plain.length);
        // Page 1 is unchanged: same 10 pt general-data block and labels, no band.
        expect(styled[0].generalLabels).toEqual(plain[0].generalLabels);
        styled[0].generalFontPx.forEach((px) => expect(px).toBeCloseTo(10 * PX_PER_PT, 1));
    });

    test("repetition can be switched per report, never for an empty value", async ({ page }) => {
        const pages = await load(page, {
            ...base,
            extraBase: { expediente: "   " },
            reportLayout: { version: 1, repeat: { order_code: false, expediente: true } },
        });
        expect(pages[1].items.map((i) => i.key)).toEqual(["patient", "requesting_physician"]);
    });

    test("the official render route draws the same pages and the PDF carries the band on pages 2+", async ({ page }) => {
        const live = await load(page, mixed);
        await page.goto(`/?internal_render=1&composition=${encodeURIComponent(JSON.stringify(mixed))}`);
        await page.waitForSelector('html[data-report-ready="true"], html[data-report-render-error]', { state: "attached" });
        expect(await page.getAttribute("html", "data-report-render-error")).toBeNull();
        const rendered = await page.evaluate(() => {
            const bands = Array.from(document.querySelectorAll<HTMLElement>('#report-render-host [data-page-band="repeated-fields"]'));
            const patient = bands[0]?.querySelector<HTMLElement>('[data-repeated-field="patient"]');
            return {
                pages: document.querySelectorAll('#report-render-host [data-page-region="body"]').length,
                bands: bands.length,
                patientPx: patient ? parseFloat(getComputedStyle(patient).fontSize) : null,
            };
        });
        expect(rendered.pages).toBe(live.length);
        expect(rendered.bands).toBe(live.length - 1);
        expect(rendered.patientPx).toBeCloseTo(14 * PX_PER_PT, 1);

        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise;
        expect(doc.numPages).toBe(live.length);
        const texts: string[] = [];
        for (let i = 1; i <= doc.numPages; i += 1) {
            const content = await (await doc.getPage(i)).getTextContent();
            texts.push(content.items.map((it) => ("str" in it ? it.str : "")).join(" ").replace(/\s+/g, " "));
        }
        await doc.cleanup();
        // The band (label + value) is on every page after the first, and the long label is whole.
        for (let i = 1; i < texts.length; i += 1) {
            expect(texts[i]).toContain("Paciente:");
            expect(texts[i].replace(/\s/g, "")).toContain(LONG_LABEL.replace(/\s/g, "") + ":");
        }
        expect(texts[0].split("Paciente:").length - 1).toBe(1); // page 1: the body row only
        if (OUT) {
            const { writeFileSync } = await import("node:fs");
            mkdirSync(OUT, { recursive: true });
            writeFileSync(path.join(OUT, "mixed-render-route.pdf"), pdf);
        }
    });

    test("«Por líneas»: one field per line in order, measured, paginated and the same in the render route and PDF", async ({ page }) => {
        const continuous = await load(page, base);
        const lines = await load(page, { ...base, templateBandLayout: "lines" }, "lines");
        expectCoherent(lines);
        const p2 = lines[1].items;
        expect(p2.map((i) => i.key)).toEqual(["order_code", "patient", "requesting_physician"]);
        // Each pair starts its own line at the band's left edge, below the previous one.
        p2.forEach((it, i) => {
            expect(it.left).toBeLessThanOrEqual(0.5);
            if (i > 0) expect(it.top).toBeGreaterThanOrEqual(p2[i - 1].bottom - 0.5);
            expect(it.fontPx).toBeCloseTo(8 * PX_PER_PT, 1);
        });
        // The long physician list still wraps inside its own line, unclipped.
        expect(p2.find((i) => i.key === "requesting_physician")!.lines).toBeGreaterThan(1);
        // With long values every continuous pair already fills a line, so both bands are as tall.
        expect(lines[1].bandBottom! - lines[1].bandTop!).toBeGreaterThanOrEqual(continuous[1].bandBottom! - continuous[1].bandTop! - 0.5);
        // With short values the continuous band packs pairs on one line; «Por líneas» is taller, measured
        // and reserved, so the body starts lower on every continuation page.
        const short: CompositionScenario = { ...base, longValues: false, labels: {} };
        const shortFlow = await load(page, short);
        const shortLines = await load(page, { ...short, templateBandLayout: "lines" }, "lines-short");
        expectCoherent(shortLines);
        expect(shortFlow[1].items.map((i) => Math.round(i.top))).toEqual(Array(3).fill(Math.round(shortFlow[1].items[0].top)));
        expect(shortLines[1].bandBottom! - shortLines[1].bandTop!).toBeGreaterThan(shortFlow[1].bandBottom! - shortFlow[1].bandTop! + 10);
        shortLines.slice(1).forEach((p, i) => expect(p.bodyTop).toBeGreaterThan(shortFlow[i + 1].bodyTop));
        expect(shortLines.length).toBeGreaterThanOrEqual(shortFlow.length);
        // Page 1 is unchanged.
        expect(lines[0].generalLabels).toEqual(continuous[0].generalLabels);
        expect(lines[0].generalFontPx).toEqual(continuous[0].generalFontPx);

        // A report resets the template's «Por líneas» to «Continuo»: identical to the default band.
        const reset = await load(page, { ...base, templateBandLayout: "lines", reportLayout: { version: 1, band_layout: "continuous" } });
        expect(reset.length).toBe(continuous.length);
        reset.forEach((p, i) => {
            expect(p.bandBottom).toBe(continuous[i].bandBottom);
            expect(p.bodyTop).toBe(continuous[i].bodyTop);
        });

        // Independent of per-field typography: «Igual que la primera página» on the patient, lines layout.
        const matched = await load(page, { ...base, reportLayout: { version: 1, band_layout: "lines", band_style: { patient: { match_first_page: true } } } });
        expectCoherent(matched);
        expect(matched[1].items.find((i) => i.key === "patient")!.fontPx).toBeCloseTo(10 * PX_PER_PT, 1);

        // Official render route and its PDF: same page count, a stacked band on every page after the first.
        const scenario = { ...base, templateBandLayout: "lines" as const };
        await page.goto(`/?internal_render=1&composition=${encodeURIComponent(JSON.stringify(scenario))}`);
        await page.waitForSelector('html[data-report-ready="true"], html[data-report-render-error]', { state: "attached" });
        expect(await page.getAttribute("html", "data-report-render-error")).toBeNull();
        const rendered = await page.evaluate(() => ({
            pages: document.querySelectorAll('#report-render-host [data-page-region="body"]').length,
            stacked: document.querySelectorAll('#report-render-host [data-page-band="repeated-fields"][data-band-layout="lines"]').length,
        }));
        expect(rendered.pages).toBe(lines.length);
        expect(rendered.stacked).toBe(lines.length - 1);
        const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true });
        const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
        const doc = await pdfjs.getDocument({ data: new Uint8Array(pdf), useSystemFonts: true }).promise;
        expect(doc.numPages).toBe(lines.length);
        await doc.cleanup();
    });
});
