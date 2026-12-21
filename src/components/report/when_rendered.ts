/**
 * Pagination measures the live DOM, and nothing inside a `display: none` subtree has a size: every
 * block then "fits" and the whole report is placed on a single page whose body clips what does not
 * fit (#135, the preview in an inactive tab showed fewer pages than the official PDF).
 */
export function isNotRendered(element: Element): boolean {
    for (let node: Element | null = element; node; node = node.parentElement) {
        if (getComputedStyle(node).display === "none") return true;
    }
    return false;
}

/** Calls `onRendered` once `element` is laid out again; returns the cleanup. */
export function whenRendered(element: Element, onRendered: () => void): () => void {
    if (typeof ResizeObserver === "undefined") return () => undefined;
    const observer = new ResizeObserver(() => {
        if (isNotRendered(element)) return;
        observer.disconnect();
        onRendered();
    });
    observer.observe(element);
    return () => observer.disconnect();
}
