import { test, expect, type Page } from "@playwright/test";

/**
 * #135: the order screen keeps the preview in a tab and re-renders it while that tab is hidden. It must
 * show the same pages afterwards, with nothing clipped, or it stops matching the official PDF.
 */
const pages = (page: Page) =>
    page.locator('[data-report-pages] [data-page-region="body"]').evaluateAll((bodies) =>
        bodies.map((body) => ({ text: body.textContent, clipped: body.scrollHeight > body.clientHeight })),
    );

test("preview keeps its pages after its tab was hidden", async ({ page }) => {
    const scenario = encodeURIComponent(JSON.stringify({ paragraphs: 8 }));
    await page.goto(`/?preview_tabs=1&composition=${scenario}`);
    await page.getByRole("tab", { name: "Reporte" }).click();
    await expect.poll(async () => (await pages(page)).length).toBeGreaterThan(1);
    const first = await pages(page);
    expect(first.filter((p) => p.clipped)).toEqual([]);

    await page.getByRole("tab", { name: "Historial" }).click();
    await page.getByRole("button", { name: "rerender" }).click();
    await page.getByRole("tab", { name: "Reporte" }).click();

    await expect.poll(async () => pages(page)).toEqual(first);
});
