const SVG_NS = "http://www.w3.org/2000/svg";

const el = (tag, className = "", text) => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
};

const svgEl = (tag, attrs = {}) => {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  return node;
};

const formatMoney = (v) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? "Unavailable"
    : new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));

const formatNumber = (v) =>
  v === null || v === undefined || !Number.isFinite(Number(v))
    ? "0"
    : new Intl.NumberFormat("en-US").format(Number(v));

function buildSmoothPath(points, width, height, padX = 6, padY = 8) {
  if (!points.length) return "";
  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0;

  const coords = points.map((val, i) => ({
    x: padX + i * stepX,
    y: height - padY - ((val - min) / range) * (height - padY * 2),
  }));

  if (coords.length === 1) {
    return `M ${coords[0].x} ${coords[0].y}`;
  }

  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i];
    const p1 = coords[i + 1];
    const cx = ((p0.x + p1.x) / 2).toFixed(1);
    d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

/**
 * Image 10: KPI Card with inline SVG sparkline & trend indicator
 */
export function renderSparklineKpiCard({
  label,
  value,
  trend = "",
  trendPositive = true,
  points = [12, 18, 15, 24, 21, 29, 26, 34],
  note = "",
  unavailable = false,
  onClick = null,
}) {
  const card = el(
    "article",
    `kpi-spark-card${unavailable ? " is-unavailable" : ""}${onClick ? " is-clickable" : ""}`
  );
  if (onClick) {
    card.tabIndex = 0;
    card.setAttribute("role", "button");
    card.addEventListener("click", onClick);
    card.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onClick();
      }
    });
  }

  const top = el("div", "kpi-spark-top");
  top.append(el("span", "kpi-spark-label", label));

  const body = el("div", "kpi-spark-body");
  const left = el("div", "kpi-spark-numbers");
  left.append(el("strong", "kpi-spark-value", value));

  if (trend) {
    left.append(
      el(
        "span",
        `kpi-trend-pill ${trendPositive ? "is-up" : "is-down"}`,
        trend
      )
    );
  }

  const spark = svgEl("svg", {
    class: "kpi-spark-svg",
    viewBox: "0 0 96 34",
    "aria-hidden": "true",
  });
  const pathD = buildSmoothPath(points, 96, 34, 4, 5);
  spark.append(
    svgEl("path", {
      d: pathD,
      fill: "none",
      stroke: unavailable ? "#94a3b8" : trendPositive ? "#0ea5e9" : "#e11d48",
      "stroke-width": "2.2",
      "stroke-linecap": "round",
    })
  );

  body.append(left, spark);
  card.append(top, body);

  if (note) {
    card.append(el("span", "kpi-spark-note", note));
  }

  return card;
}

/**
 * Images 4 & 10: Dual-line smooth SVG chart with hover crosshair tooltip
 */
export function renderSalesLineChart({
  title = "Total sales over time",
  headlineValue = "$0.00",
  badgeText = "",
  currentSeries = [],
  previousSeries = [],
  labels = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");

  const header = el("div", "viz-card-head");
  const titleGroup = el("div", "viz-title-group");
  titleGroup.append(el("h3", "viz-card-title", title));
  if (isPreview) {
    titleGroup.append(el("span", "viz-preview-pill", "Sample telemetry"));
  }
  header.append(titleGroup);

  const statRow = el("div", "viz-headline-row");
  statRow.append(el("strong", "viz-headline-value", headlineValue));
  if (badgeText) {
    statRow.append(el("span", "kpi-trend-pill is-up", badgeText));
  }
  card.append(header, statRow);

  const W = 620;
  const H = 210;
  const padL = 46;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = [...currentSeries, ...previousSeries].filter((n) => Number.isFinite(n));
  const maxVal = allVals.length ? Math.max(...allVals, 10) : 100;
  const minVal = 0;
  const range = maxVal - minVal || 1;

  const chartWrap = el("div", "viz-svg-wrap");
  const svg = svgEl("svg", {
    class: "viz-line-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": title,
  });

  // Gridlines & Y-axis labels
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const ratio = i / ticks;
    const y = padT + plotH - ratio * plotH;
    const val = minVal + ratio * range;

    svg.append(
      svgEl("line", {
        x1: padL,
        y1: y,
        x2: W - padR,
        y2: y,
        stroke: "#eef2f6",
        "stroke-width": "1",
      })
    );

    const labelText = val >= 1000 ? `$${(val / 1000).toFixed(1)}K` : `$${Math.round(val)}`;
    const txt = svgEl("text", {
      x: padL - 8,
      y: y + 4,
      "text-anchor": "end",
      class: "viz-axis-text",
    });
    txt.textContent = labelText;
    svg.append(txt);
  }

  const toCoords = (series) => {
    const stepX = series.length > 1 ? plotW / (series.length - 1) : 0;
    return series.map((v, i) => ({
      x: padL + i * stepX,
      y: padT + plotH - ((v - minVal) / range) * plotH,
      v,
    }));
  };

  const smoothD = (coords) => {
    if (!coords.length) return "";
    if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`;
    let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[i];
      const p1 = coords[i + 1];
      const cx = ((p0.x + p1.x) / 2).toFixed(1);
      d += ` C ${cx} ${p0.y.toFixed(1)}, ${cx} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
    }
    return d;
  };

  const prevCoords = toCoords(previousSeries);
  const currCoords = toCoords(currentSeries);

  if (prevCoords.length) {
    svg.append(
      svgEl("path", {
        d: smoothD(prevCoords),
        fill: "none",
        stroke: "#cbd5e1",
        "stroke-width": "2",
        "stroke-dasharray": "4 4",
      })
    );
  }

  if (currCoords.length) {
    const areaD = `${smoothD(currCoords)} L ${currCoords[currCoords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${currCoords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
    const defs = svgEl("defs");
    const grad = svgEl("linearGradient", { id: "salesAreaGrad", x1: "0", y1: "0", x2: "0", y2: "1" });
    grad.append(
      svgEl("stop", { offset: "0%", "stop-color": "#0ea5e9", "stop-opacity": "0.18" }),
      svgEl("stop", { offset: "100%", "stop-color": "#0ea5e9", "stop-opacity": "0.0" })
    );
    defs.append(grad);
    svg.append(defs);

    svg.append(svgEl("path", { d: areaD, fill: "url(#salesAreaGrad)" }));
    svg.append(
      svgEl("path", {
        d: smoothD(currCoords),
        fill: "none",
        stroke: "#0ea5e9",
        "stroke-width": "2.6",
        "stroke-linecap": "round",
      })
    );
  }

  // X-axis labels
  const stepLabel = Math.max(1, Math.floor(labels.length / 6));
  labels.forEach((lbl, idx) => {
    if (idx % stepLabel !== 0 && idx !== labels.length - 1) return;
    const x = padL + (labels.length > 1 ? (idx * plotW) / (labels.length - 1) : 0);
    const txt = svgEl("text", {
      x,
      y: H - 6,
      "text-anchor": "middle",
      class: "viz-axis-text",
    });
    txt.textContent = lbl;
    svg.append(txt);
  });

  // Interactive hover crosshair
  const hoverLine = svgEl("line", {
    x1: 0,
    y1: padT,
    x2: 0,
    y2: padT + plotH,
    stroke: "#94a3b8",
    "stroke-width": "1",
    "stroke-dasharray": "3 3",
    opacity: "0",
  });
  const hoverDot = svgEl("circle", {
    r: "4.5",
    fill: "#0ea5e9",
    stroke: "#ffffff",
    "stroke-width": "2",
    opacity: "0",
  });
  svg.append(hoverLine, hoverDot);

  const tooltip = el("div", "viz-tooltip");
  tooltip.hidden = true;

  if (currCoords.length) {
    const overlay = svgEl("rect", {
      x: padL,
      y: padT,
      width: plotW,
      height: plotH,
      fill: "transparent",
      class: "viz-hover-zone",
    });
    overlay.addEventListener("mousemove", (e) => {
      const rect = svg.getBoundingClientRect();
      const relX = ((e.clientX - rect.left) / rect.width) * W;
      let nearestIdx = 0;
      let minDist = Infinity;
      currCoords.forEach((pt, i) => {
        const d = Math.abs(pt.x - relX);
        if (d < minDist) {
          minDist = d;
          nearestIdx = i;
        }
      });
      const pt = currCoords[nearestIdx];
      hoverLine.setAttribute("x1", pt.x);
      hoverLine.setAttribute("x2", pt.x);
      hoverLine.setAttribute("opacity", "1");
      hoverDot.setAttribute("cx", pt.x);
      hoverDot.setAttribute("cy", pt.y);
      hoverDot.setAttribute("opacity", "1");

      const lbl = labels[nearestIdx] || `Point ${nearestIdx + 1}`;
      const prevVal = previousSeries[nearestIdx];
      tooltip.hidden = false;
      tooltip.textContent = prevVal != null
        ? `${lbl}: ${formatMoney(pt.v)} (prev: ${formatMoney(prevVal)})`
        : `${lbl}: ${formatMoney(pt.v)}`;
    });
    overlay.addEventListener("mouseleave", () => {
      hoverLine.setAttribute("opacity", "0");
      hoverDot.setAttribute("opacity", "0");
      tooltip.hidden = true;
    });
    svg.append(overlay);
  }

  chartWrap.append(svg, tooltip);
  card.append(chartWrap);

  const legend = el("div", "viz-legend");
  legend.append(
    el("span", "viz-legend-item is-current", "Current period"),
    el("span", "viz-legend-item is-previous", "Comparison period")
  );
  card.append(legend);

  return card;
}

/**
 * Image 2: Customer behavior conversion funnel with drop-off badges
 */
export function renderFunnelChart({
  title = "Customer behavior",
  steps = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const metricsRow = el("div", "funnel-metrics-row");
  const barsRow = el("div", "funnel-bars-row");
  const maxCount = Math.max(...steps.map((s) => Number(s.count) || 0), 1);

  steps.forEach((step, idx) => {
    const m = el("div", "funnel-metric-col");
    m.append(
      el("span", "funnel-step-label", step.label),
      el("strong", "funnel-step-value", new Intl.NumberFormat("en-US").format(step.count || 0))
    );
    metricsRow.append(m);

    const col = el("div", "funnel-bar-col");
    if (idx > 0 && step.dropBadge) {
      col.append(el("span", "funnel-drop-pill", step.dropBadge));
    }

    const heightPct = Math.max(16, Math.round(((Number(step.count) || 0) / maxCount) * 100));
    const barWrap = el("div", "funnel-bar-track");
    const bar = el("div", `funnel-bar-fill funnel-h-${Math.round(heightPct / 10) * 10}`);
    bar.setAttribute("data-pct", String(heightPct));
    bar.title = `${step.label}: ${step.count}`;
    barWrap.append(bar);
    col.append(barWrap);
    barsRow.append(col);
  });

  card.append(metricsRow, barsRow);
  return card;
}

/**
 * Image 3: Semi-circular segmented gauge chart for User Sessions
 */
export function renderSessionsGauge({
  title = "User sessions",
  total = "10,120",
  subtitle = "weekly",
  segments = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const W = 260;
  const H = 148;
  const cx = 130;
  const cy = 128;
  const r = 94;
  const strokeW = 24;

  const svg = svgEl("svg", {
    class: "viz-gauge-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": title,
  });

  const sum = segments.reduce((acc, s) => acc + (Number(s.value) || 0), 0) || 1;
  let currentAngle = Math.PI; // 180deg (left) to 0deg (right)
  const gapRad = 0.05;

  segments.forEach((seg) => {
    const frac = (Number(seg.value) || 0) / sum;
    const sweep = Math.max(0.06, frac * Math.PI - gapRad);
    const startA = currentAngle;
    const endA = Math.max(0, startA - sweep);

    const x1 = cx + r * Math.cos(startA);
    const y1 = cy - r * Math.sin(startA);
    const x2 = cx + r * Math.cos(endA);
    const y2 = cy - r * Math.sin(endA);

    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    svg.append(
      svgEl("path", {
        d,
        fill: "none",
        stroke: seg.color,
        "stroke-width": strokeW,
        "stroke-linecap": "butt",
      })
    );
    currentAngle = endA - gapRad;
  });

  const totalTxt = svgEl("text", {
    x: cx,
    y: cy - 22,
    "text-anchor": "middle",
    class: "viz-gauge-total",
  });
  totalTxt.textContent = total;
  const subTxt = svgEl("text", {
    x: cx,
    y: cy - 2,
    "text-anchor": "middle",
    class: "viz-gauge-sub",
  });
  subTxt.textContent = subtitle;
  svg.append(totalTxt, subTxt);

  const legend = el("div", "viz-gauge-legend");
  segments.forEach((seg) => {
    const item = el("div", "viz-gauge-legend-item");
    const dot = el("span", `viz-dot viz-dot-${seg.dotClass || "blue"}`);
    item.append(dot, el("span", "", `${seg.label} `), el("strong", "", String(seg.value)));
    legend.append(item);
  });

  card.append(svg, legend);
  return card;
}

/**
 * Image 6: Sales by channel horizontal rounded bars
 */
export function renderChannelBars({
  title = "Sales by channel",
  channels = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const list = el("div", "channel-bars-list");
  const maxVal = Math.max(...channels.map((c) => Number(c.value) || 0), 1);

  channels.forEach((ch) => {
    const row = el("div", "channel-bar-row");
    const pct = Math.max(24, Math.round(((Number(ch.value) || 0) / maxVal) * 100));
    const pill = el("div", `channel-bar-pill channel-w-${Math.round(pct / 10) * 10}`);
    const badge = el("span", `channel-icon-badge channel-badge-${ch.key || "direct"}`, ch.badge || "•");
    pill.append(badge, el("span", "channel-name", ch.label));

    const right = el("div", "channel-bar-stats");
    right.append(el("strong", "channel-count", new Intl.NumberFormat("en-US").format(ch.value || 0)));
    if (ch.delta) {
      right.append(el("span", "channel-delta", ch.delta));
    }

    row.append(pill, right);
    list.append(row);
  });

  card.append(list);
  return card;
}

/**
 * Image 5: Top visitor locations vertical pill bars with country flags
 */
export function renderLocationBars({
  title = "Top visitor locations",
  locations = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const chart = el("div", "location-bars-chart");
  const maxVal = Math.max(...locations.map((l) => Number(l.value) || 0), 1);

  locations.forEach((loc) => {
    const col = el("div", "location-bar-col");
    const pct = Math.max(20, Math.round(((Number(loc.value) || 0) / maxVal) * 100));
    col.append(el("span", "location-flag", loc.flag || "🌐"));
    const pill = el("div", `location-bar-pill funnel-h-${Math.round(pct / 10) * 10}`);
    pill.title = `${loc.country}: ${loc.value}`;
    col.append(pill, el("span", "location-label", loc.label));
    chart.append(col);
  });

  card.append(chart);
  return card;
}

/**
 * Image 10: Total sales breakdown financial ledger card
 */
export function renderSalesBreakdownCard({
  title = "Total sales breakdown",
  rows = [],
}) {
  const card = el("section", "viz-card");
  card.append(el("h3", "viz-card-title", title));

  const list = el("div", "breakdown-ledger");
  rows.forEach((r) => {
    const row = el("div", `breakdown-row${r.isTotal ? " is-total" : ""}`);
    row.append(
      el("span", "breakdown-label", r.label),
      el("div", "breakdown-right", "")
    );
    const right = row.lastElementChild;
    right.append(el("strong", "breakdown-val", r.value));
    if (r.delta) {
      right.append(el("span", `breakdown-delta ${r.deltaUp === false ? "is-down" : "is-up"}`, r.delta));
    }
    list.append(row);
  });

  card.append(list);
  return card;
}

/**
 * Candlestick / OHLC Range Bar Chart (Bullish emerald / Bearish rose)
 */
export function renderCandlestickChart({
  title = "Daily revenue & order range (Candles)",
  subtitle = "Open · High · Low · Close",
  candles = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg, el("span", "record-meta", subtitle));
  card.append(head);

  const W = 620;
  const H = 220;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const allVals = candles.flatMap((c) => [c.high, c.low]).filter(Number.isFinite);
  const maxVal = allVals.length ? Math.max(...allVals) * 1.06 : 100;
  const minVal = allVals.length ? Math.max(0, Math.min(...allVals) * 0.9) : 0;
  const range = maxVal - minVal || 1;
  const yOf = (v) => padT + plotH - ((v - minVal) / range) * plotH;

  const wrap = el("div", "viz-svg-wrap");
  const svg = svgEl("svg", {
    class: "viz-line-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": title,
  });

  // Gridlines
  for (let i = 0; i <= 4; i++) {
    const ratio = i / 4;
    const y = padT + plotH - ratio * plotH;
    const val = minVal + ratio * range;
    svg.append(
      svgEl("line", {
        x1: padL,
        y1: y,
        x2: W - padR,
        y2: y,
        stroke: "#eef2f6",
        "stroke-width": "1",
      })
    );
    const txt = svgEl("text", {
      x: padL - 8,
      y: y + 4,
      "text-anchor": "end",
      class: "viz-axis-text",
    });
    txt.textContent = val >= 1000 ? `$${(val / 1000).toFixed(1)}K` : `$${Math.round(val)}`;
    svg.append(txt);
  }

  const tooltip = el("div", "viz-tooltip");
  tooltip.hidden = true;

  const slotW = candles.length ? plotW / candles.length : plotW;
  const bodyW = Math.min(20, Math.max(8, slotW * 0.48));

  candles.forEach((c, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const isUp = c.close >= c.open;
    const color = isUp ? "#10b981" : "#f43f5e";

    const yHigh = yOf(c.high);
    const yLow = yOf(c.low);
    const yOpen = yOf(c.open);
    const yClose = yOf(c.close);
    const bodyTop = Math.min(yOpen, yClose);
    const bodyH = Math.max(4, Math.abs(yClose - yOpen));

    // High-low wick
    svg.append(
      svgEl("line", {
        x1: cx,
        y1: yHigh,
        x2: cx,
        y2: yLow,
        stroke: color,
        "stroke-width": "2",
        "stroke-linecap": "round",
      })
    );

    // Open-close body
    const rect = svgEl("rect", {
      x: cx - bodyW / 2,
      y: bodyTop,
      width: bodyW,
      height: bodyH,
      rx: "3",
      fill: color,
      class: "viz-candle-body",
    });
    svg.append(rect);

    // Hover hit zone
    const hit = svgEl("rect", {
      x: padL + idx * slotW,
      y: padT,
      width: slotW,
      height: plotH,
      fill: "transparent",
      class: "viz-hover-zone",
    });
    hit.addEventListener("mouseenter", () => {
      tooltip.hidden = false;
      tooltip.textContent = `${c.label}: O ${formatMoney(c.open)} · H ${formatMoney(c.high)} · L ${formatMoney(c.low)} · C ${formatMoney(c.close)}`;
    });
    hit.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });
    svg.append(hit);

    if (idx % Math.max(1, Math.floor(candles.length / 6)) === 0 || idx === candles.length - 1) {
      const lbl = svgEl("text", {
        x: cx,
        y: H - 6,
        "text-anchor": "middle",
        class: "viz-axis-text",
      });
      lbl.textContent = c.label;
      svg.append(lbl);
    }
  });

  wrap.append(svg, tooltip);
  card.append(wrap);

  const legend = el("div", "viz-legend");
  legend.append(
    el("span", "viz-legend-item is-bull", "Bullish close (≥ open)"),
    el("span", "viz-legend-item is-bear", "Bearish close (< open)")
  );
  card.append(legend);

  return card;
}

/**
 * Grouped Vertical Bar Chart (e.g. Revenue vs Target / Orders)
 */
export function renderGroupedBarChart({
  title = "Orders & fulfillment volume",
  labels = [],
  seriesA = [],
  seriesB = [],
  labelA = "Orders",
  labelB = "Fulfilled",
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const W = 540;
  const H = 200;
  const padL = 36;
  const padR = 12;
  const padT = 14;
  const padB = 26;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(...seriesA, ...seriesB, 10);

  const wrap = el("div", "viz-svg-wrap");
  const svg = svgEl("svg", {
    class: "viz-line-svg",
    viewBox: `0 0 ${W} ${H}`,
    role: "img",
    "aria-label": title,
  });

  for (let i = 0; i <= 3; i++) {
    const ratio = i / 3;
    const y = padT + plotH - ratio * plotH;
    svg.append(
      svgEl("line", {
        x1: padL,
        y1: y,
        x2: W - padR,
        y2: y,
        stroke: "#eef2f6",
        "stroke-width": "1",
      })
    );
    const txt = svgEl("text", {
      x: padL - 6,
      y: y + 4,
      "text-anchor": "end",
      class: "viz-axis-text",
    });
    txt.textContent = String(Math.round(ratio * maxVal));
    svg.append(txt);
  }

  const tooltip = el("div", "viz-tooltip");
  tooltip.hidden = true;

  const slotW = labels.length ? plotW / labels.length : plotW;
  const barW = Math.min(16, Math.max(6, slotW * 0.28));

  labels.forEach((lbl, idx) => {
    const cx = padL + idx * slotW + slotW / 2;
    const vA = Number(seriesA[idx]) || 0;
    const vB = Number(seriesB[idx]) || 0;
    const hA = Math.max(4, (vA / maxVal) * plotH);
    const hB = Math.max(4, (vB / maxVal) * plotH);

    svg.append(
      svgEl("rect", {
        x: cx - barW - 2,
        y: padT + plotH - hA,
        width: barW,
        height: hA,
        rx: "4",
        fill: "#0095ff",
      }),
      svgEl("rect", {
        x: cx + 2,
        y: padT + plotH - hB,
        width: barW,
        height: hB,
        rx: "4",
        fill: "#a5d8ff",
      })
    );

    const hit = svgEl("rect", {
      x: padL + idx * slotW,
      y: padT,
      width: slotW,
      height: plotH,
      fill: "transparent",
      class: "viz-hover-zone",
    });
    hit.addEventListener("mouseenter", () => {
      tooltip.hidden = false;
      tooltip.textContent = `${lbl}: ${labelA} ${vA} · ${labelB} ${vB}`;
    });
    hit.addEventListener("mouseleave", () => {
      tooltip.hidden = true;
    });
    svg.append(hit);

    const xTxt = svgEl("text", {
      x: cx,
      y: H - 6,
      "text-anchor": "middle",
      class: "viz-axis-text",
    });
    xTxt.textContent = lbl;
    svg.append(xTxt);
  });

  wrap.append(svg, tooltip);
  card.append(wrap);

  const legend = el("div", "viz-legend");
  legend.append(
    el("span", "viz-legend-item is-current", labelA),
    el("span", "viz-legend-item is-sky", labelB)
  );
  card.append(legend);
  return card;
}

/**
 * Image 10: Total sales by sales channel Donut Chart
 */
export function renderDonutChart({
  title = "Total sales by sales channel",
  centerValue = "$10.3K",
  centerSub = "+31%",
  segments = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const size = 176;
  const cx = size / 2;
  const cy = size / 2;
  const r = 64;
  const strokeW = 18;
  const circ = 2 * Math.PI * r;
  const total = segments.reduce((s, seg) => s + (Number(seg.value) || 0), 0) || 1;

  const svg = svgEl("svg", {
    class: "viz-donut-svg",
    viewBox: `0 0 ${size} ${size}`,
    role: "img",
    "aria-label": title,
  });

  let offset = 0;
  segments.forEach((seg) => {
    const frac = (Number(seg.value) || 0) / total;
    const dashLen = Math.max(2, frac * circ - 3);
    svg.append(
      svgEl("circle", {
        cx,
        cy,
        r,
        fill: "none",
        stroke: seg.color,
        "stroke-width": strokeW,
        "stroke-dasharray": `${dashLen.toFixed(2)} ${circ.toFixed(2)}`,
        "stroke-dashoffset": (-offset).toFixed(2),
        transform: `rotate(-90 ${cx} ${cy})`,
      })
    );
    offset += frac * circ;
  });

  const valTxt = svgEl("text", {
    x: cx,
    y: cy + 2,
    "text-anchor": "middle",
    class: "viz-donut-total",
  });
  valTxt.textContent = centerValue;
  const subTxt = svgEl("text", {
    x: cx,
    y: cy + 20,
    "text-anchor": "middle",
    class: "viz-donut-sub",
  });
  subTxt.textContent = centerSub;
  svg.append(valTxt, subTxt);

  const legend = el("div", "viz-gauge-legend");
  segments.forEach((seg) => {
    const item = el("div", "viz-gauge-legend-item");
    item.append(
      el("span", `viz-dot viz-dot-${seg.dotClass || "blue"}`),
      el("span", "", `${seg.label} `),
      el("strong", "", seg.display || String(seg.value))
    );
    legend.append(item);
  });

  card.append(svg, legend);
  return card;
}

/**
 * Image 10: Total sales by product horizontal bars
 */
export function renderHorizontalProductBars({
  title = "Total sales by product",
  items = [],
  isPreview = false,
}) {
  const card = el("section", "viz-card");
  const head = el("div", "viz-card-head");
  const tg = el("div", "viz-title-group");
  tg.append(el("h3", "viz-card-title", title));
  if (isPreview) tg.append(el("span", "viz-preview-pill", "Sample telemetry"));
  head.append(tg);
  card.append(head);

  const list = el("div", "product-bars-list");
  const maxVal = Math.max(...items.map((i) => Number(i.value) || 0), 1);

  items.forEach((item, idx) => {
    const pct = Math.max(22, Math.round(((Number(item.value) || 0) / maxVal) * 100));
    const row = el("div", "product-bar-row");
    row.append(el("div", "product-bar-name", item.label));

    const track = el("div", "product-bar-track");
    const bar = el("div", `product-bar-fill ${idx === 0 ? "is-primary" : "is-secondary"} channel-w-${Math.round(pct / 10) * 10}`);
    track.append(bar);

    const stats = el("div", "product-bar-stats");
    stats.append(el("strong", "", item.display || formatMoney(item.value)));
    if (item.delta) {
      stats.append(el("span", "channel-delta", item.delta));
    }

    const barLine = el("div", "product-bar-line");
    barLine.append(track, stats);
    row.append(barLine);
    list.append(row);
  });

  card.append(list);
  return card;
}


export function renderLiveTickerBar({ sessions = 0, pageViews = 0, revenue = "$0.00", activeSkus = 0, freeShipping = "$75+" } = {}) {
  const bar = el("div", "live-ticker-bar");
  bar.setAttribute("role", "status");
  for (const [label, val] of [
    ["Live Sessions (7d)", formatNumber(sessions)],
    ["Page Views", formatNumber(pageViews)],
    ["Verified Revenue", String(revenue)],
    ["Active SKUs", formatNumber(activeSkus)],
    ["Free US Shipping", String(freeShipping)],
  ]) {
    const item = el("div", "live-ticker-item");
    item.append(el("span", "live-ticker-label", label), el("strong", "live-ticker-val", val));
    bar.append(item);
  }
  return bar;
}

export function renderRotatingGlobeCard({ title = "Worldwide Live Reach", geoRegions = [] } = {}) {
  const card = el("article", "viz-card globe-viz-card");
  card.append(el("h3", "viz-card-title", title));

  const wrap = el("div", "globe-layout");
  const canvas = document.createElement("canvas");
  canvas.id = "globeCanvas";
  canvas.width = 220;
  canvas.height = 220;
  canvas.className = "globe-canvas";
  canvas.setAttribute("aria-label", "3D rotating worldwide visitor globe");

  const list = el("div", "globe-regions-list");
  const regions = Array.isArray(geoRegions) && geoRegions.length
    ? geoRegions
    : [
        { country: "United States", count: 0 },
        { country: "Canada", count: 0 },
        { country: "United Kingdom", count: 0 },
      ];
  for (const r of regions.slice(0, 6)) {
    const row = el("div", "globe-region-row");
    row.append(el("span", "", r.country || "Unknown"), el("strong", "", `${formatNumber(r.count || 0)} visits`));
    list.append(row);
  }

  wrap.append(canvas, list);
  card.append(wrap);

  const ctx = canvas.getContext("2d");
  if (ctx) {
    let angle = 0;
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const dots = [
      { lat: 0.65, lon: -1.7 }, // US
      { lat: 0.9, lon: -1.8 },  // CA
      { lat: 0.9, lon: 0.0 },   // UK
      { lat: 0.85, lon: 0.2 },  // EU
      { lat: -0.45, lon: 2.3 }, // AU
    ];
    const draw = () => {
      const w = canvas.width;
      const h = canvas.height;
      const cx = w / 2;
      const cy = h / 2;
      const r = 84;
      ctx.clearRect(0, 0, w, h);

      const grad = ctx.createRadialGradient(cx - 24, cy - 24, 12, cx, cy, r);
      grad.addColorStop(0, "#fff8f5");
      grad.addColorStop(1, "#f1dfd9");
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = "#d98e87";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      // Latitude rings
      ctx.strokeStyle = "rgba(185,109,104,0.28)";
      ctx.lineWidth = 1;
      for (const latOff of [-0.55, 0, 0.55]) {
        ctx.beginPath();
        ctx.ellipse(cx, cy + latOff * r * 0.85, r * Math.cos(latOff), r * 0.22 * Math.cos(latOff), 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Rotating meridians
      for (let i = 0; i < 4; i++) {
        const a = angle + (i * Math.PI) / 4;
        ctx.beginPath();
        ctx.ellipse(cx, cy, Math.abs(Math.cos(a)) * r, r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      // Active region markers
      for (const d of dots) {
        const lon = d.lon + angle;
        const z = Math.cos(d.lat) * Math.cos(lon);
        if (z > 0) {
          const x = cx + r * Math.cos(d.lat) * Math.sin(lon);
          const y = cy - r * Math.sin(d.lat);
          ctx.beginPath();
          ctx.arc(x, y, 4.2, 0, Math.PI * 2);
          ctx.fillStyle = "#b96d68";
          ctx.fill();
        }
      }
      if (!reduced && document.body.contains(canvas)) {
        angle += 0.012;
        window.requestAnimationFrame(draw);
      }
    };
    draw();
  }

  return card;
}
