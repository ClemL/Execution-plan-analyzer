import { flattenNodes, fmtInt, objectLabel, type Finding, type PlanNode, type Statement } from "@epa/engine";
import { useEffect, useMemo, useRef, useState } from "react";
import { estimateRatio, fmtCompact, maxSeverity, rowsLabel, rowsOf, shareLabel } from "../util";
import { useGlossary } from "./Glossary";

const W = 196;
const H = 92;
const GAP_X = 60;
const GAP_Y = 20;
const PAD = 16;

interface Placed {
  node: PlanNode;
  x: number;
  y: number;
}

/** SSMS-style layout: root on the left, children to the right, first child on the parent's row. */
function layout(root: PlanNode): { placed: Placed[]; width: number; height: number } {
  const placed: Placed[] = [];
  let row = 0;
  let maxDepth = 0;
  const visit = (n: PlanNode, depth: number) => {
    maxDepth = Math.max(maxDepth, depth);
    placed.push({ node: n, x: PAD + depth * (W + GAP_X), y: PAD + row * (H + GAP_Y) });
    if (n.children.length === 0) {
      row++;
      return;
    }
    n.children.forEach((c) => visit(c, depth + 1));
  };
  visit(root, 0);
  return { placed, width: PAD * 2 + (maxDepth + 1) * (W + GAP_X) - GAP_X, height: PAD * 2 + row * (H + GAP_Y) - GAP_Y };
}

interface Props {
  stmt: Statement;
  findings: Finding[];
  selectedNode: number | null;
  onSelect(nodeId: number): void;
}

export function PlanTree({ stmt, findings, selectedNode, onSelect }: Props) {
  const g = useGlossary();
  const scroller = useRef<HTMLDivElement>(null);
  const { placed, width, height } = useMemo(() => layout(stmt.root!), [stmt]);
  const pos = useMemo(() => new Map(placed.map((p) => [p.node.nodeId, p])), [placed]);
  const [zoom, setZoom] = useState(1);
  const byNode = useMemo(() => {
    const m = new Map<number, Finding[]>();
    for (const f of findings) m.set(f.nodeId, [...(m.get(f.nodeId) ?? []), f]);
    return m;
  }, [findings]);
  const nodeCount = useMemo(() => flattenNodes(stmt.root).length, [stmt]);

  // Viewport culling: only operators and edges near the visible area are rendered,
  // so plans with thousands of operators stay responsive.
  const [view, setView] = useState({ left: 0, top: 0, width: 1600, height: 1200 });
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setView({ left: el.scrollLeft, top: el.scrollTop, width: el.clientWidth, height: el.clientHeight });
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    el.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  const margin = 600;
  const vx0 = view.left / zoom - margin;
  const vy0 = view.top / zoom - margin;
  const vx1 = (view.left + view.width) / zoom + margin;
  const vy1 = (view.top + view.height) / zoom + margin;
  const visible = (x0: number, y0: number, x1: number, y1: number) => x1 >= vx0 && x0 <= vx1 && y1 >= vy0 && y0 <= vy1;

  // Fit wide plans on first render.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const fit = Math.min(1, (el.clientWidth - 8) / width);
    setZoom(Math.max(0.35, Math.round(fit * 20) / 20));
  }, [width, stmt]);

  // Bring the selected operator into view.
  useEffect(() => {
    const el = scroller.current;
    const p = selectedNode !== null ? pos.get(selectedNode) : undefined;
    if (!el || !p) return;
    el.scrollTo({
      left: Math.max(0, (p.x + W / 2) * zoom - el.clientWidth / 2),
      top: Math.max(0, (p.y + H / 2) * zoom - el.clientHeight / 2),
      behavior: "smooth",
    });
  }, [selectedNode, pos, zoom]);

  return (
    <div className="tree-wrap">
      <div className="tree-toolbar">
        <span className="muted">
          {nodeCount} operators · data flows right to left · arrow width = {stmt.isActual ? "actual" : "estimated"} rows
        </span>
        <div className="zoom">
          <button className="btn small" onClick={() => setZoom((z) => Math.max(0.25, +(z - 0.1).toFixed(2)))} aria-label="Zoom out">−</button>
          <span className="mono">{Math.round(zoom * 100)}%</span>
          <button className="btn small" onClick={() => setZoom((z) => Math.min(2, +(z + 0.1).toFixed(2)))} aria-label="Zoom in">+</button>
          <button
            className="btn small"
            onClick={() => {
              const el = scroller.current;
              if (el) setZoom(Math.max(0.25, Math.min(1, (el.clientWidth - 8) / width)));
            }}
          >
            Fit
          </button>
        </div>
      </div>
      <div className="tree-scroll" ref={scroller}>
        <svg width={width * zoom} height={height * zoom} viewBox={`0 0 ${width} ${height}`} role="tree" aria-label="Plan operators">
          {placed.map(({ node, x, y }) =>
            node.children.map((c) => {
              const cp = pos.get(c.nodeId)!;
              if (!visible(x + W, Math.min(y, cp.y), cp.x, Math.max(y, cp.y) + H)) return null;
              const rows = rowsOf(c);
              const sw = Math.min(14, 1 + Math.log10(rows + 1) * 1.7);
              const mid = x + W + GAP_X / 2;
              const tipX = x + W + 2;
              const headLen = 9 + sw * 0.6;
              const headHalf = Math.max(5, sw * 0.9);
              const py = y + H / 2;
              return (
                <g key={`${node.nodeId}-${c.nodeId}`} className="edge-group">
                  <title>{`${fmtInt(rows)} ${c.runtime ? "actual" : "estimated"} rows from #${c.nodeId}`}</title>
                  <path className="edge" d={`M ${cp.x} ${cp.y + H / 2} H ${mid} V ${py} H ${tipX + headLen - 1}`} strokeWidth={sw} />
                  <path className="arrow-head" d={`M ${tipX} ${py} L ${tipX + headLen} ${py - headHalf} L ${tipX + headLen} ${py + headHalf} Z`} />
                </g>
              );
            }),
          )}
          {placed.map(({ node, x, y }) => {
            if (!visible(x, y, x + W, y + H) && node.nodeId !== selectedNode) return null;
            const nf = byNode.get(node.nodeId) ?? [];
            const sev = maxSeverity(nf);
            const ratio = estimateRatio(node);
            const skewed = ratio !== undefined && (ratio >= 10 || ratio <= 0.1) && Math.max(rowsOf(node), node.estimateRows) >= 1000;
            const obj = objectLabel(node.object);
            const op = node.logicalOp && node.logicalOp !== node.physicalOp ? `${node.physicalOp}` : node.physicalOp;
            const sub = node.logicalOp && node.logicalOp !== node.physicalOp ? node.logicalOp : obj;
            const hasRawWarning = node.warnings.names.length > 0;
            return (
              <g
                key={node.nodeId}
                transform={`translate(${x},${y})`}
                className={`op${selectedNode === node.nodeId ? " selected" : ""}${sev ? ` sev-${sev}` : ""}`}
                onClick={() => onSelect(node.nodeId)}
                onMouseEnter={(e) => g.show(node.physicalOp, e, `${node.physicalOp}${node.logicalOp && node.logicalOp !== node.physicalOp ? ` (${node.logicalOp})` : ""}`)}
                onMouseMove={(e) => g.show(node.physicalOp, e, `${node.physicalOp}${node.logicalOp && node.logicalOp !== node.physicalOp ? ` (${node.logicalOp})` : ""}`)}
                onMouseLeave={g.hide}
                role="treeitem"
                aria-selected={selectedNode === node.nodeId}
                tabIndex={0}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onSelect(node.nodeId)}
              >
                <rect className="op-box" width={W} height={H} rx={8} />
                {sev && <rect className={`op-bar ${sev}`} width={5} height={H} rx={2} />}
                <text x={12} y={20} className="op-name">
                  {truncate(op, 22)}
                  {node.parallel ? " ⇉" : ""}
                </text>
                <text x={12} y={37} className="op-sub">
                  {truncate(sub || " ", 30)}
                </text>
                {sub !== obj && obj && (
                  <text x={12} y={52} className="op-sub">
                    {truncate(obj, 30)}
                  </text>
                )}
                <text x={12} y={sub !== obj && obj ? 68 : 58} className="op-metric">
                  {shareLabel(stmt, node)}
                </text>
                <text x={12} y={sub !== obj && obj ? 84 : 76} className={`op-rows${skewed ? " skewed" : ""}`}>
                  {rowsLabel(node)}
                  {skewed && ratio !== undefined ? ` (${ratio >= 1 ? fmtCompact(ratio) + "x" : "1/" + fmtCompact(1 / ratio)})` : ""}
                </text>
                <text x={W - 8} y={H - 8} textAnchor="end" className="op-id">
                  #{node.nodeId}
                </text>
                {nf.length > 0 ? (
                  <g transform={`translate(${W - 26},${6})`}>
                    <circle cx={9} cy={9} r={10} className={`badge ${sev}`} />
                    <text x={9} y={13} textAnchor="middle" className="badge-text">
                      {nf.length}
                    </text>
                    <title>{nf.map((f) => f.title).join("\n")}</title>
                  </g>
                ) : hasRawWarning ? (
                  <g transform={`translate(${W - 24},${7})`}>
                    <path d="M8 1 L15 14 L1 14 Z" className="warn-tri" />
                    <title>{node.warnings.names.join(", ")}</title>
                  </g>
                ) : null}
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

const truncate = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
