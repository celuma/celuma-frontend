/**
 * #135: a preview inside an inactive tab (`display: none`) must not be paginated there. Without layout
 * every block "fits", so the report was crammed into one page and no longer matched the official PDF.
 * jsdom has no layout; this covers WHEN pagination runs. Real page counts are covered by
 * tests-visual/report_preview_tabs.visual.spec.ts.
 */
import { act, cleanup, render } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ReportRendererResolver, { type ReportRendererRef } from "../../components/report/report_renderer_resolver";
import { isNotRendered } from "../../components/report/when_rendered";
import { allReportFixtures } from "../fixtures/reports";
import { allVersionedV2Fixtures } from "../fixtures/reports/versioned_v2";

const observers = new Set<() => void>();
class FakeResizeObserver {
    private readonly notify: () => void;
    constructor(callback: ResizeObserverCallback) {
        this.notify = () => callback([], this as unknown as ResizeObserver);
    }
    observe() {
        observers.add(this.notify);
    }
    unobserve() {}
    disconnect() {
        observers.delete(this.notify);
    }
}
const resize = () => act(() => [...observers].forEach((notify) => notify()));

beforeEach(() => vi.stubGlobal("ResizeObserver", FakeResizeObserver));
afterEach(() => {
    cleanup();
    observers.clear();
    vi.unstubAllGlobals();
});

describe.each([
    ["legacy V1", allReportFixtures.draftSingleSampleNoImages],
    ["versioned V2", allVersionedV2Fixtures.v2CompleteBranding],
])("hidden preview (%s)", (_name, report) => {
    const view = (hidden: boolean, ref: React.Ref<ReportRendererRef>, signerLookup: never[]) => (
        <div style={{ display: hidden ? "none" : "block" }}>
            <ReportRendererResolver ref={ref} report={report} signerLookup={signerLookup} />
        </div>
    );

    it("waits until it is shown before paginating", () => {
        const ref = createRef<ReportRendererRef>();
        const { rerender } = render(view(true, ref, []));
        expect(ref.current!.getPages()).toHaveLength(0);

        resize(); // still hidden: nothing happens
        expect(ref.current!.getPages()).toHaveLength(0);

        rerender(view(false, ref, []));
        resize();
        expect(ref.current!.getPages().length).toBeGreaterThan(0);
        expect(observers.size).toBe(0);
    });

    it("does not repaginate without layout when the parent re-renders while hidden", () => {
        const ref = createRef<ReportRendererRef>();
        const { rerender } = render(view(false, ref, []));
        expect(ref.current!.getPages().length).toBeGreaterThan(0);

        rerender(view(true, ref, [])); // new signerLookup, as the order screen passes on every render
        expect(ref.current!.getPages()).toHaveLength(0);

        rerender(view(false, ref, []));
        resize();
        expect(ref.current!.getPages().length).toBeGreaterThan(0);
    });
});

describe("isNotRendered", () => {
    it("looks at every ancestor", () => {
        const { container } = render(<div style={{ display: "none" }}><div><span /></div></div>);
        expect(isNotRendered(container.querySelector("span")!)).toBe(true);
    });
});
