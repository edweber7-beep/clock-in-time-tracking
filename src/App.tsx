import { useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from "react";
import skuDataJson from "./data/sku-data.json";
import vendorsJson from "./data/vendors.json";
import leaderboardFallback from "./data/leaderboard.json";
import { int, num1, pct, usd, usd2 } from "./format";
import type { LeaderboardData, Sku, SkuData, Vendor } from "./types";

const SKU_DATA = skuDataJson as SkuData;
const VENDORS = vendorsJson as Vendor[];

const TIERS = [
  { mult: 6, label: "6x", name: "6x: NLV items", short: "Items marked NLV in SubDescription1, full sellable stock" },
  { mult: 4, label: "4x", name: "4x: No sales in 24+ months", short: "Zero customer sales for 24+ months" },
  { mult: 3, label: "3x", name: "3x: No sales in 12-24 months", short: "Zero customer sales for 12-24 months" },
  { mult: 2, label: "2x", name: "2x: No sales in 6-12 months", short: "Zero customer sales for 6-12 months" },
  { mult: 1, label: "1x", name: "1x: $1M Sellable Excess Plan", short: "Active overstock above a 90-day buffer" },
];

const PRIZES = [
  { place: "1st place", prize: "$2,500 cash + 7-night Cabo San Lucas trip for two (airfare + all-inclusive resort)", kind: "Cash + Trip", value: 7000, how: "Most points on the leaderboard" },
  { place: "2nd place", prize: "$2,000 cash", kind: "Cash", value: 2000, how: "2nd most points" },
  { place: "3rd place", prize: "$1,250 cash", kind: "Cash", value: 1250, how: "3rd most points" },
  { place: "4th place", prize: "$750 cash", kind: "Cash", value: 750, how: "4th most points" },
  { place: "5th place", prize: "PlayStation 5 Pro", kind: "Gear", value: 900, how: "5th most points" },
  { place: "6th place", prize: "Traeger Pro 575 Wi-Fi pellet grill", kind: "Gear", value: 800, how: "6th most points" },
  { place: "7th place", prize: "Milwaukee M18 FUEL 2-tool combo kit (hammer drill + impact driver)", kind: "Gear", value: 400, how: "7th most points" },
  { place: "8th place", prize: "Blackstone 36 in. propane griddle", kind: "Gear", value: 400, how: "8th most points" },
  { place: "9th place", prize: "YETI Tundra 65 hard cooler", kind: "Gear", value: 400, how: "9th most points" },
  { place: "Points drawing", prize: "$500 cash", kind: "Cash", value: 500, how: "Drawn from raffle tickets: 1 ticket per 1,000 points" },
  { place: "Points drawing", prize: "Bushnell golf laser rangefinder", kind: "Gear", value: 350, how: "Drawn from raffle tickets: 1 ticket per 1,000 points" },
  { place: "Points drawing", prize: "Solo Stove Bonfire 2.0 fire pit", kind: "Gear", value: 250, how: "Drawn from raffle tickets: 1 ticket per 1,000 points" },
];

const TIER2 = [
  { place: "1st place", prize: "+$1,500 cash (total becomes $4,000 cash + Cabo trip, $8,500 value)", kind: "Cash", value: 1500 },
  { place: "2nd place", prize: "Second 7-night Cabo San Lucas trip for two (total becomes $2,000 cash + Cabo trip, $6,500 value)", kind: "Trip", value: 4500 },
  { place: "3rd place", prize: "+$1,000 cash (total becomes $2,250 cash)", kind: "Cash", value: 1000 },
  { place: "4th place", prize: "+$750 cash (total becomes $1,500 cash)", kind: "Cash", value: 750 },
  { place: "5th place", prize: "+$350 cash bonus (total becomes PS5 Pro + $350 cash, $1,250 value)", kind: "Cash", value: 350 },
  { place: "6th place", prize: "+$250 cash bonus (total becomes Traeger Pro 575 + $250 cash, $1,050 value)", kind: "Cash", value: 250 },
  { place: "7th place", prize: "+$350 cash bonus (total becomes Milwaukee M18 FUEL kit + $350 cash, $750 value)", kind: "Cash", value: 350 },
  { place: "8th place", prize: "+$250 cash bonus (total becomes Blackstone 36 in. griddle + $250 cash, $650 value)", kind: "Cash", value: 250 },
  { place: "9th place", prize: "+$150 cash bonus (total becomes YETI Tundra 65 + $150 cash, $550 value)", kind: "Cash", value: 150 },
  { place: "10th place", prize: "YETI Roadie 48 wheeled cooler", kind: "Gear", value: 400 },
  { place: "Points drawing", prize: "+$500 cash", kind: "Cash", value: 500 },
];

const PAGE_TITLE = "Crusty Inventory Closeout Contest $25,000 Prize Plan";
const PAGE_SUMMARY =
  "A closeout contest with up to $25,000 in cash and prizes: $15,000 unlocks once closeout sales of eligible crusty inventory reach $250,000, and another $10,000 unlocks at $500,000. Every dollar sold earns points, multiplied by how long the item has sat: 1x for $1M sellable excess, 2x for 6-12 months with no sales, 3x for 12-24 months, 4x for 24+ months, and 6x for items marked NLV in SubDescription1. SKUs that sold 50 or more units in the last 12 months are excluded.";

function ProgressBar({ value, max, marks }: { value: number; max: number; marks?: { at: number; label: string }[] }) {
  const w = Math.max(0, Math.min(1, value / max));
  return (
    <div className={"progress" + (marks ? " has-marks" : "")}>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: (w * 100).toFixed(2) + "%" }} />
      </div>
      {marks
        ? marks.map((m, i) => (
            <div key={i} className="progress-mark" style={{ left: ((m.at / max) * 100).toFixed(2) + "%" }}>
              <span>{m.label}</span>
            </div>
          ))
        : null}
    </div>
  );
}

function Segmented({
  value,
  onChange,
  options,
  boxed,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  boxed?: boolean;
}) {
  return (
    <div className={"segmented" + (boxed ? " boxed" : "")} role="tablist">
      {options.map((opt) => (
        <button
          key={opt.value}
          type="button"
          className={opt.value === value ? "active" : ""}
          aria-pressed={opt.value === value}
          onClick={() => onChange(opt.value)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

type Cell = ReactNode | { text: string; tone?: "success" };

function DataTable({
  columns,
  align,
  rows,
  emphasis,
  wrapCols,
}: {
  columns: string[];
  align: Array<"start" | "end">;
  rows: Cell[][];
  emphasis?: number | number[];
  wrapCols?: number[];
}) {
  const emph = new Set(Array.isArray(emphasis) ? emphasis : emphasis === undefined ? [] : [emphasis]);
  const wrap = new Set(wrapCols ?? []);
  return (
    <div className="table-wrap">
      <table className="data">
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th key={col + i} className={(align[i] === "end" ? "end" : "") + (wrap.has(i) ? " wrap" : "")}>
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, ri) => (
            <tr key={ri} className={emph.has(ri) ? "emphasis" : ""}>
              {row.map((cell, ci) => {
                const tone = cell && typeof cell === "object" && "text" in cell ? cell : null;
                return (
                  <td
                    key={ci}
                    className={
                      (align[ci] === "end" ? "end" : "") +
                      (wrap.has(ci) ? " wrap" : "") +
                      (tone?.tone === "success" ? " success" : "")
                    }
                  >
                    {tone ? tone.text : (cell as ReactNode)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bars({
  bars,
}: {
  bars: { label: string; value: number; display: string; meta?: string }[];
}) {
  const max = Math.max(...bars.map((b) => b.value), 1);
  return (
    <div className="bars">
      {bars.map((bar) => (
        <div className="bar-row" key={bar.label}>
          <div className="bar-label">{bar.label}</div>
          <div className="bar-track">
            <div className="bar-fill" style={{ width: ((bar.value / max) * 100).toFixed(2) + "%" }} />
          </div>
          <div className="bar-meta">
            {bar.display}
            {bar.meta ? " · " + bar.meta : ""}
          </div>
        </div>
      ))}
    </div>
  );
}

function Donut({
  parts,
  total,
  label,
}: {
  parts: { label: string; value: number; display: string; color: string }[];
  total: string;
  label: string;
}) {
  const sum = parts.reduce((a, p) => a + p.value, 0) || 1;
  const r = 68;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <div className="card">
      <div className="donut-wrap">
        <div className="donut">
          <svg viewBox="0 0 180 180" aria-hidden="true">
            <circle cx="90" cy="90" r={r} fill="none" stroke="#f3f4f6" strokeWidth="22" />
            {parts.map((part) => {
              const len = (part.value / sum) * c;
              const el = (
                <circle
                  key={part.label}
                  cx="90"
                  cy="90"
                  r={r}
                  fill="none"
                  stroke={part.color}
                  strokeWidth="22"
                  strokeDasharray={`${len} ${c - len}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += len;
              return el;
            })}
          </svg>
          <div className="donut-center">
            <strong>{total}</strong>
            <span>{label}</span>
          </div>
        </div>
        <div className="legend">
          {parts.map((part) => (
            <div className="legend-item" key={part.label}>
              <span className="swatch" style={{ background: part.color }} />
              <span>
                {part.display} {part.label} {Math.round((part.value / sum) * 100)}%
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function vendorLabel(name: string) {
  return name === "(No Supplier)" ? "No supplier listed" : name;
}

export default function App() {
  const [leaderboard, setLeaderboard] = useState<LeaderboardData>(leaderboardFallback as LeaderboardData);

  useEffect(() => {
    fetch("/leaderboard.json")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("leaderboard"))))
      .then((data: LeaderboardData) => {
        if (data && Array.isArray(data.rows)) setLeaderboard(data);
      })
      .catch(() => {
        /* keep bundled fallback */
      });
  }, []);

  const skus: Sku[] = useMemo(
    () =>
      SKU_DATA.rows.map((r) => {
        const mult = Number(r[4]);
        const retail = Number(r[7]);
        const retVal = Number(r[9]);
        return {
          sku: String(r[0]),
          desc: String(r[1]),
          dept: SKU_DATA.depts[Number(r[2])],
          vendor: SKU_DATA.vendors[Number(r[3])],
          mult,
          qty: Number(r[5]),
          uc: Number(r[6]),
          retail,
          cost: Number(r[8]),
          retVal,
          ppu: retail * mult,
          maxPts: retVal * mult,
          last: String(r[10]),
          net12: Number(r[11] ?? 0),
        };
      }),
    [],
  );

  const tierStats = useMemo(
    () =>
      TIERS.map((t) => {
        const rows = skus.filter((s) => s.mult === t.mult);
        return {
          ...t,
          skus: rows.length,
          units: rows.reduce((a, s) => a + s.qty, 0),
          cost: rows.reduce((a, s) => a + s.cost, 0),
          retail: rows.reduce((a, s) => a + s.retVal, 0),
          pts: rows.reduce((a, s) => a + s.maxPts, 0),
        };
      }),
    [skus],
  );
  const totals = useMemo(
    () => ({
      skus: skus.length,
      units: skus.reduce((a, s) => a + s.qty, 0),
      cost: skus.reduce((a, s) => a + s.cost, 0),
      retail: skus.reduce((a, s) => a + s.retVal, 0),
      pts: skus.reduce((a, s) => a + s.maxPts, 0),
    }),
    [skus],
  );
  const costRatio = totals.cost / totals.retail;
  const ptsPerDollar = totals.pts / totals.retail;

  const [sales, setSales] = useState<number>(250000);
  const [realization, setRealization] = useState<string>("100");
  const real = Number(realization) / 100;
  const costCleared = (sales * costRatio) / real;
  const margin = sales - costCleared;
  const points = sales * ptsPerDollar;
  const unlocked = sales >= 250000;
  const unlocked2 = sales >= 500000;
  const prizeUnlocked = unlocked2 ? 25000 : unlocked ? 15000 : 0;

  const [alloc, setAlloc] = useState<string>("cost");
  const [pool, setPool] = useState<string>("15000");
  const vendorRows = VENDORS.map((v) => ({
    ...v,
    share: alloc === "cost" ? v.cshare : v.bshare,
    amount: pool === "25000" ? (alloc === "cost" ? v.allocCost25 : v.allocBlend25) : alloc === "cost" ? v.allocCost : v.allocBlend,
  }));
  const vendorTotal = vendorRows.reduce((a, v) => a + v.amount, 0);

  const [tierF, setTierF] = useState<string>("all");
  const [vendorF, setVendorF] = useState<string>("all");
  const [deptF, setDeptF] = useState<string>("all");
  const [q, setQ] = useState<string>("");
  const [sortKey, setSortKey] = useState<string>("maxPts");
  const [page, setPage] = useState<number>(0);
  const [exportMsg, setExportMsg] = useState<string>("");
  const PAGE = 50;

  const vendorOptions = useMemo(
    () => [{ value: "all", label: "All vendors" }, ...SKU_DATA.vendors.slice().sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }))],
    [],
  );
  const deptOptions = useMemo(
    () => [{ value: "all", label: "All departments" }, ...SKU_DATA.depts.slice().sort((a, b) => a.localeCompare(b)).map((v) => ({ value: v, label: v }))],
    [],
  );

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows = skus.filter(
      (s) =>
        (tierF === "all" || String(s.mult) === tierF) &&
        (vendorF === "all" || s.vendor === vendorF) &&
        (deptF === "all" || s.dept === deptF) &&
        (needle === "" || s.sku.toLowerCase().includes(needle) || s.desc.toLowerCase().includes(needle) || s.vendor.toLowerCase().includes(needle)),
    );
    const key = sortKey as keyof Sku;
    return rows.slice().sort((a, b) => {
      const x = a[key];
      const y = b[key];
      if (typeof x === "number" && typeof y === "number") return y - x;
      return String(x).localeCompare(String(y));
    });
  }, [skus, tierF, vendorF, deptF, q, sortKey]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE));
  const cur = Math.min(page, pages - 1);
  const shown = filtered.slice(cur * PAGE, cur * PAGE + PAGE);
  const fTotals = {
    units: filtered.reduce((a, s) => a + s.qty, 0),
    cost: filtered.reduce((a, s) => a + s.cost, 0),
    retail: filtered.reduce((a, s) => a + s.retVal, 0),
    pts: filtered.reduce((a, s) => a + s.maxPts, 0),
  };

  const exportCsv = () => {
    try {
      const esc = (v: string | number) => {
        const s = String(v);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      };
      const head = [
        "Tier",
        "Multiplier",
        "Item Lookup Code",
        "Description",
        "Department",
        "Vendor",
        "Eligible Closeout Qty",
        "Unit Cost",
        "Retail Price",
        "Points per Unit",
        "Eligible Cost",
        "Eligible Retail Value",
        "Max Potential Points",
        "Last Customer Sale",
        "Net Units Sold Last 12 Months",
      ];
      const lines = [head.join(",")];
      for (const s of filtered) {
        const t = TIERS.find((x) => x.mult === s.mult);
        lines.push(
          [t ? t.name : "", s.mult + "x", s.sku, s.desc, s.dept, s.vendor, s.qty, s.uc.toFixed(2), s.retail.toFixed(2), s.ppu.toFixed(2), s.cost.toFixed(2), s.retVal.toFixed(2), s.maxPts.toFixed(2), s.last, s.net12]
            .map(esc)
            .join(","),
        );
      }
      const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "closeout_contest_points_view.csv";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setExportMsg("Exported " + filtered.length.toLocaleString("en-US") + " rows.");
    } catch {
      setExportMsg("Export isn't available in this view. The full sheet is saved as closeout_contest_points_2026-12-21.csv.");
    }
  };

  const cashTotal = PRIZES.filter((p) => p.kind === "Cash").reduce((a, p) => a + p.value, 0) + 2500;
  const tripTotal = 4500;
  const gearTotal = PRIZES.filter((p) => p.kind === "Gear").reduce((a, p) => a + p.value, 0);
  const prizeTotal = PRIZES.reduce((a, p) => a + p.value, 0);
  const tier2Total = TIER2.reduce((a, p) => a + p.value, 0);
  const cashAll = cashTotal + TIER2.filter((p) => p.kind === "Cash").reduce((a, p) => a + p.value, 0);
  const tripAll = tripTotal + TIER2.filter((p) => p.kind === "Trip").reduce((a, p) => a + p.value, 0);
  const gearAll = gearTotal + TIER2.filter((p) => p.kind === "Gear").reduce((a, p) => a + p.value, 0);

  const pieColors = ["#2563eb", "#f59e0b", "#14b8a6"];

  return (
    <div className="page">
      <h1 className="page-title">{PAGE_TITLE}</h1>
      <p className="page-summary">{PAGE_SUMMARY}</p>

      <section className="section" id="leaderboard">
        <div className="section-head">
          <h2 className="section-title">Daily salesperson leaderboard</h2>
          <span className={leaderboard.status.startsWith("Live") ? "status-pill is-live" : "status-pill"}>{leaderboard.status}</span>
        </div>
        <div className="stack">
          <p className="body-text">{leaderboard.note}</p>
          <div className="grid-2">
            <div className="stack" style={{ gap: 8 }}>
              <div className="label">
                Tier 1: {usd(leaderboard.tier1Sales)} of {usd(leaderboard.tier1Target)} closeout sales ($15,000 prize pool)
              </div>
              <ProgressBar value={leaderboard.tier1Sales} max={leaderboard.tier1Target} />
            </div>
            <div className="stack" style={{ gap: 8 }}>
              <div className="label">
                Tier 2: {usd(leaderboard.tier2Sales)} of {usd(leaderboard.tier2Target)} closeout sales (+$10,000, $25,000 total)
              </div>
              <ProgressBar value={leaderboard.tier2Sales} max={leaderboard.tier2Target} />
            </div>
          </div>
          <DataTable
            columns={["Rank", "Salesperson", "Store", "Closeout sales $", "CL6 pts", "CL4 pts", "CL3 pts", "CL2 pts", "CL1 pts", "Total points", "Raffle tickets", "Current prize slot"]}
            align={["end", "start", "start", "end", "end", "end", "end", "end", "end", "end", "end", "start"]}
            rows={leaderboard.rows.map((row) => [
              String(row.rank ?? ""),
              row.salesperson,
              row.store,
              usd(row.closeoutSales),
              int(row.cl6Pts),
              int(row.cl4Pts),
              int(row.cl3Pts),
              int(row.cl2Pts),
              int(row.cl1Pts),
              int(row.totalPoints),
              int(row.raffleTickets),
              row.prizeSlot,
            ])}
          />
          <p className="body-text">
            Points come from the salesperson on each sale line (TransactionEntry.SalesRepID, matched to SalesRep within the same store), not the cashier who rang it up. CL6 earns 6 points per dollar, CL4 earns 4, CL3 earns 3, CL2 earns 2, and CL1 earns 1. Returns subtract points, and internal store transfers are excluded. Raffle tickets are 1 per 1,000 points. Current prize slot shows the leaderboard place or drawing eligibility a salesperson would hold at that moment.
          </p>
        </div>
      </section>

      <section className="section" id="overview">
        <div className="section-head">
          <h2 className="section-title">Contest overview and unlock tracker</h2>
        </div>
        <div className="stack">
          <p className="body-text">
            Tier 1: the $15,000 prize pool unlocks once closeout sales of eligible items reach $250,000, a 6% reward on that threshold. Tier 2: another $10,000 unlocks at $500,000, bringing the pool to $25,000. Salespeople earn points equal to the dollars they ring up, times the item's multiplier, so a discounted sale still earns points in proportion to what it sold for. The eligible catalog holds {int(totals.skus)} SKUs and {num1(totals.units)} units worth {usd(totals.cost)} at cost and {usd(totals.retail)} at retail, carrying up to {int(totals.pts)} points if everything sold at current retail. Eligibility rule: excludes SKUs with 50+ units sold in the last 12 months (Dec 21, 2025 to Dec 21, 2026). That removed 200 fast-moving SKUs, 9,583 units and $370,411 at cost: 196 from the 1x tier and 4 NLV items from the 6x tier. REMOTE START LEVEL 3, a $0-cost package line, was also removed.
          </p>
          <div className="grid-2">
            <div className="card">
              <div className="stack" style={{ gap: 12 }}>
                <div className="label">What-if: closeout sales so far</div>
                <div className="metric">{usd(sales)}</div>
                <input
                  className="range"
                  type="range"
                  min={0}
                  max={650000}
                  step={5000}
                  value={sales}
                  aria-label="Closeout sales so far"
                  onChange={(e: ChangeEvent<HTMLInputElement>) => setSales(Number(e.target.value))}
                />
                <ProgressBar value={sales} max={650000} marks={[{ at: 250000, label: "$250K: $15K" }, { at: 500000, label: "$500K: $25K" }]} />
                <Segmented
                  value={String(sales)}
                  onChange={(v: string) => setSales(Number(v))}
                  options={[
                    { value: "0", label: "Start" },
                    { value: "125000", label: "$125K" },
                    { value: "250000", label: "$250K" },
                    { value: "375000", label: "$375K" },
                    { value: "500000", label: "$500K" },
                    { value: "600000", label: "$600K" },
                  ]}
                />
                <Segmented
                  value={realization}
                  onChange={(v: string) => setRealization(v)}
                  options={[
                    { value: "100", label: "Sold at full retail" },
                    { value: "80", label: "20% off" },
                    { value: "70", label: "30% off" },
                    { value: "50", label: "50% off" },
                  ]}
                />
              </div>
            </div>
            <DataTable
              columns={["At this sales level", "Value"]}
              align={["start", "end"]}
              rows={[
                ["Tier 1 progress ($250,000)", pct(Math.min(1, sales / 250000))],
                ["Tier 2 progress ($500,000)", pct(Math.min(1, sales / 500000))],
                [
                  "Prize pool unlocked",
                  prizeUnlocked === 25000
                    ? { text: "$25,000 (Tier 1 + Tier 2)", tone: "success" }
                    : prizeUnlocked === 15000
                      ? { text: "$15,000 (Tier 1)", tone: "success" }
                      : "Nothing yet: " + usd(250000 - sales) + " more to Tier 1",
                ],
                ["Next unlock", unlocked2 ? "Both tiers unlocked" : unlocked ? usd(500000 - sales) + " more to unlock the extra $10,000" : usd(250000 - sales) + " more to unlock $15,000"],
                ["Estimated inventory cost cleared", usd(costCleared)],
                ["Estimated gross margin on these sales", usd(margin)],
                ["Estimated points generated (catalog mix)", int(points)],
                ["Share of eligible retail sold", pct(sales / real / totals.retail)],
              ]}
            />
          </div>
          <p className="body-text">
            Cost cleared and margin are estimates from the catalog's average cost-to-retail ratio of {pct(costRatio)}. Deeper discounts move more units per sales dollar, so they clear more cost but leave less margin. Points follow actual sale dollars, so discounting lowers points per unit but not points per dollar.
          </p>
        </div>
      </section>

      <section className="section" id="ladder">
        <div className="section-head">
          <h2 className="section-title">Points multiplier ladder</h2>
        </div>
        <div className="stack">
          <Bars bars={tierStats.map((t) => ({ label: t.name, value: t.pts, display: int(t.pts) + " pts", meta: int(t.skus) + " SKUs" }))} />
          <DataTable
            columns={["Tier", "Points per $1 sold", "SKUs", "Eligible units", "Eligible cost", "Eligible retail", "Max potential points"]}
            align={["start", "end", "end", "end", "end", "end", "end"]}
            rows={[
              ...tierStats.map((t) => [t.name, t.mult + " pts", int(t.skus), num1(t.units), usd(t.cost), usd(t.retail), int(t.pts)]),
              ["All eligible items", "", int(totals.skus), num1(totals.units), usd(totals.cost), usd(totals.retail), int(totals.pts)],
            ]}
            emphasis={5}
          />
          <p className="body-text">
            Each SKU sits in one tier only, the highest multiplier it qualifies for. NLV items use their full sellable stock because the plan is to clear them out; 1x items count only the excess above the 90-day buffer. Window Tint and RA Warehouse (Store 9) stock are excluded everywhere. Items marked NLV in SubDescription1 earn 6 points per dollar sold. SKUs with 50+ net customer units sold in the last 12 months are excluded from every tier. Points per unit = current retail price x multiplier; actual points = actual sale dollars x multiplier.
          </p>
        </div>
      </section>

      <section className="section" id="prizes">
        <div className="section-head">
          <h2 className="section-title">Prize breakdown: $15,000 at Tier 1, $25,000 with Tier 2</h2>
        </div>
        <div className="stack">
          <div className="grid-2">
            <Donut
              parts={[
                { label: "Cash", value: cashTotal, display: usd(cashTotal), color: pieColors[0] },
                { label: "Cabo trip for two", value: tripTotal, display: usd(tripTotal), color: pieColors[1] },
                { label: "Gear prizes", value: gearTotal, display: usd(gearTotal), color: pieColors[2] },
              ]}
              total={usd(prizeTotal)}
              label="Prize pool"
            />
            <DataTable
              columns={["Cabo trip for two, 7 nights", "From SEA", "From DEN"]}
              align={["start", "end", "end"]}
              rows={[
                ["Round-trip airfare for 2", usd(1200), usd(1310)],
                ["7 nights, 4-star all-inclusive for 2", usd(2996), usd(2996)],
                ["Private round-trip airport transfers", usd(195), usd(195)],
                ["Estimated cash value", usd(4391), usd(4501)],
              ]}
              emphasis={3}
            />
          </div>
          <p className="body-text">
            A week in Cabo for two is worth about $4,400 to $4,500 including airfare, a 4-star all-inclusive resort, and airport transfers. The contest budgets the trip at $4,500. Airfare uses average round-trip fares (about $601 from Seattle, about $655 from Denver); the resort uses the $428 median nightly rate for two across Los Cabos all-inclusives.
          </p>
          <p className="body-text">Tier 1 prizes, unlocked at $250,000 in closeout sales.</p>
          <DataTable
            columns={["Award", "Prize", "Type", "Cash value", "How it's won"]}
            align={["start", "start", "start", "end", "start"]}
            wrapCols={[1, 4]}
            rows={[...PRIZES.map((p) => [p.place, p.prize, p.kind, usd(p.value), p.how]), ["Tier 1 total", "", "", usd(prizeTotal), ""]]}
            emphasis={PRIZES.length}
          />
          <p className="body-text">
            The bigger prizes are cash: the top four places take $6,500 in cash plus the Cabo trip. Places 5 through 9 win gear, and three drawings give everyone who sells closeout stock a shot, since every 1,000 points earns one raffle ticket no matter where someone ranks. Gear values are typical current retail prices.
          </p>
          <p className="body-text">Tier 2 bonus prizes, unlocked at $500,000 in closeout sales: another {usd(tier2Total)} on top of Tier 1.</p>
          <DataTable
            columns={["Award", "Tier 2 bonus prize", "Type", "Cash value"]}
            align={["start", "start", "start", "end"]}
            wrapCols={[1]}
            rows={[...TIER2.map((p) => [p.place, p.prize, p.kind, usd(p.value)]), ["Tier 2 total", "", "", usd(tier2Total)], ["Tier 1 + Tier 2", "", "", usd(prizeTotal + tier2Total)]]}
            emphasis={TIER2.length + 1}
          />
          <Donut
            parts={[
              { label: "Cash", value: cashAll, display: usd(cashAll), color: pieColors[0] },
              { label: "Cabo trips for two", value: tripAll, display: usd(tripAll), color: pieColors[1] },
              { label: "Gear prizes", value: gearAll, display: usd(gearAll), color: pieColors[2] },
            ]}
            total={usd(prizeTotal + tier2Total)}
            label="Combined $25,000 pool"
          />
          <p className="body-text">
            With both tiers unlocked, 1st place becomes $4,000 cash plus the Cabo trip ($8,500 value), 2nd place wins a Cabo trip for two of their own ($6,500 value), 3rd and 4th cash rise to $2,250 and $1,500, places 5 through 9 add cash bonuses on top of their Tier 1 gear, and 10th place wins a YETI Roadie 48 wheeled cooler. If Tier 1 is reached but Tier 2 is not, only the $15,000 Tier 1 prizes are awarded. If neither is reached, no prizes are awarded.
          </p>
        </div>
      </section>

      <section className="section" id="vendors">
        <div className="section-head">
          <h2 className="section-title">Vendor share of the prize pool</h2>
          <div className="vendor-actions">
            <Segmented
              boxed
              value={pool}
              onChange={(v: string) => setPool(v)}
              options={[
                { value: "15000", label: "$15,000 (Tier 1)" },
                { value: "25000", label: "$25,000 (Tier 1 + Tier 2)" },
              ]}
            />
            <Segmented
              boxed
              value={alloc}
              onChange={(v: string) => setAlloc(v)}
              options={[
                { value: "cost", label: "Cost-weighted" },
                { value: "blend", label: "50/50 cost + units" },
              ]}
            />
          </div>
        </div>
        <div className="stack">
          <Bars
            bars={vendorRows
              .filter((v) => !v.name.startsWith("All Other"))
              .map((v) => ({ label: vendorLabel(v.name), value: v.amount, display: usd(v.amount), meta: pct(v.share) }))}
          />
          <DataTable
            columns={["Vendor", "SKUs", "6x NLV SKUs", "Eligible units", "Eligible cost", "Share of cost", "Share of units", "Pool share", "Prize allocation"]}
            align={["start", "end", "end", "end", "end", "end", "end", "end", "end"]}
            rows={[
              ...vendorRows.map((v) => [vendorLabel(v.name), int(v.skus), int(v.s6), num1(v.units), usd(v.cost), pct(v.cshare), pct(v.ushare), pct(v.share), usd(v.amount)]),
              [
                "Total",
                int(VENDORS.reduce((a, v) => a + v.skus, 0)),
                int(VENDORS.reduce((a, v) => a + v.s6, 0)),
                num1(VENDORS.reduce((a, v) => a + v.units, 0)),
                usd(VENDORS.reduce((a, v) => a + v.cost, 0)),
                "100.0%",
                "100.0%",
                "100.0%",
                usd(vendorTotal),
              ],
            ]}
            emphasis={vendorRows.length}
          />
          <p className="body-text">
            {alloc === "cost"
              ? "Cost-weighted splits the " + usd(Number(pool)) + " pool by each vendor's share of eligible closeout cost."
              : "The blended view splits the " + usd(Number(pool)) + " pool half by share of eligible cost and half by share of eligible units, which favors vendors with many low-cost units."}{" "}
            The top 15 vendors are listed and the other 113 are grouped as All Other Vendors. Each vendor's allocation is also the natural amount to ask that vendor to co-fund, or to set aside as a vendor-specific spiff.
          </p>
        </div>
      </section>

      <section className="section" id="sheet">
        <div className="section-head">
          <h2 className="section-title">Full eligible product point sheet</h2>
          <button className="btn" type="button" onClick={exportCsv}>
            Export CSV
          </button>
        </div>
        <div className="stack">
          <div className="filters">
            <Segmented
              value={tierF}
              onChange={(v: string) => {
                setTierF(v);
                setPage(0);
              }}
              options={[
                { value: "all", label: "All tiers" },
                { value: "6", label: "6x NLV" },
                { value: "4", label: "4x" },
                { value: "3", label: "3x" },
                { value: "2", label: "2x" },
                { value: "1", label: "1x" },
              ]}
            />
            <label className="field">
              <span className="label">Vendor</span>
              <select
                value={vendorF}
                onChange={(e) => {
                  setVendorF(e.target.value);
                  setPage(0);
                }}
              >
                {vendorOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Department</span>
              <select
                value={deptF}
                onChange={(e) => {
                  setDeptF(e.target.value);
                  setPage(0);
                }}
              >
                {deptOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="label">Sort by</span>
              <select
                value={sortKey}
                onChange={(e) => {
                  setSortKey(e.target.value);
                  setPage(0);
                }}
              >
                <option value="maxPts">Max potential points</option>
                <option value="cost">Eligible cost</option>
                <option value="retVal">Eligible retail</option>
                <option value="qty">Eligible qty</option>
                <option value="ppu">Points per unit</option>
                <option value="net12">Units sold last 12 months</option>
                <option value="sku">SKU</option>
              </select>
            </label>
            <label className="field">
              <span className="label">Search</span>
              <input
                value={q}
                placeholder="SKU, description, or vendor"
                onChange={(e) => {
                  setQ(e.target.value);
                  setPage(0);
                }}
              />
            </label>
          </div>
          <p className="body-text">
            {int(filtered.length)} SKUs, {num1(fTotals.units)} units, {usd(fTotals.cost)} at cost, {usd(fTotals.retail)} at retail, {int(fTotals.pts)} max potential points.
            {exportMsg ? " " + exportMsg : ""}
          </p>
          <DataTable
            columns={["Tier", "SKU", "Description", "Vendor", "Department", "Retail", "Points / unit", "Eligible qty", "Eligible cost", "Eligible retail", "Max points", "Sold 12 mo", "Last sale"]}
            align={["start", "start", "start", "start", "start", "end", "end", "end", "end", "end", "end", "end", "start"]}
            rows={shown.map((s) => [
              s.mult + "x",
              s.sku,
              s.desc,
              vendorLabel(s.vendor),
              s.dept,
              usd2(s.retail),
              num1(s.ppu),
              num1(s.qty),
              usd2(s.cost),
              usd2(s.retVal),
              int(s.maxPts),
              num1(s.net12),
              s.last,
            ])}
          />
          <div className="pager">
            <button className="btn" type="button" onClick={() => setPage(Math.max(0, cur - 1))} disabled={cur === 0}>
              Previous
            </button>
            <span className="label">
              Page {cur + 1} of {pages}
            </span>
            <button className="btn" type="button" onClick={() => setPage(Math.min(pages - 1, cur + 1))} disabled={cur >= pages - 1}>
              Next
            </button>
          </div>
        </div>
      </section>

      <section className="section" id="notes">
        <details className="notes">
          <summary>Notes on the data</summary>
          <p className="body-text">
            Sources: the $1M Sellable Excess Plan (default 90-day buffer tranche, 784 SKUs) and the 6, 12, and 24-month zero-sale lists pulled from HQ on Dec 21, 2026, with SKUs selling 50+ net customer units in the last 12 months removed, plus a read-only pull of Item.SubDescription1 from FCTHQData the same day. Sellable stock counts stores 1, 2, 4, 5, 6 (Warehouse Main), 10, 11-25, and 27. 28 SKUs have no retail price, so they show zero points until priced. Cost and retail values are HQ figures as of the pull.
          </p>
        </details>
      </section>
    </div>
  );
}
