import { useState } from "react";
import { Tabs } from "antd";
import ReportPreview from "../../src/components/report/report_preview";
import type { ReportEnvelope } from "../../src/models/report";

/** The order screen's arrangement: the preview inside a tab, with a `signerLookup` rebuilt on every render. */
export function PreviewTabsHarness({ report }: { report: ReportEnvelope }) {
    const [tab, setTab] = useState("timeline");
    const [, setTick] = useState(0);
    return (
        <>
            <button onClick={() => setTick((t) => t + 1)}>rerender</button>
            <Tabs
                activeKey={tab}
                onChange={setTab}
                items={[
                    { key: "timeline", label: "Historial", children: <p>Historial</p> },
                    { key: "report", label: "Reporte", children: <ReportPreview report={report} signerLookup={[]} /> },
                ]}
            />
        </>
    );
}
