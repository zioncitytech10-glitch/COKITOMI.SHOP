const make = (tag, className = "", text) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text !== undefined && text !== null) el.textContent = String(text);
  return el;
};

const money = (v) => {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return "Unavailable";
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(Number(v));
};

const num = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : new Intl.NumberFormat("en-US").format(Number(v)));
const pct = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : `${Number(v).toFixed(2)}%`);
const roasFmt = (v) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? "Unavailable" : `${Number(v).toFixed(2)}x`);

export async function renderMarketingView(host, api) {
  host.replaceChildren(
    make("h2", "section-title", "Marketing Centre — Meta & TikTok"),
    make(
      "p",
      "section-copy",
      "Read-only OAuth account connection and unified campaign reporting across Meta Business (Facebook & Instagram) and TikTok Business. Zero credentials are stored in the browser.",
    ),
  );

  const controls = make("div", "admin-toolbar");
  const startInput = make("input"); startInput.type = "date"; startInput.setAttribute("aria-label", "Start date");
  const endInput = make("input"); endInput.type = "date"; endInput.setAttribute("aria-label", "End date");
  const providerSelect = make("select"); providerSelect.setAttribute("aria-label", "Filter by platform");
  for (const [val, label] of [["", "All platforms (Meta + TikTok)"], ["meta", "Meta Ads only"], ["tiktok", "TikTok Ads only"]]) {
    const o = make("option", "", label); o.value = val; providerSelect.append(o);
  }
  const campaignSearch = make("input"); campaignSearch.type = "search"; campaignSearch.placeholder = "Filter campaign name…"; campaignSearch.setAttribute("aria-label", "Filter campaign name");
  const applyBtn = make("button", "quiet-button", "Apply filters"); applyBtn.type = "button";
  const refreshBtn = make("button", "quiet-button", "Refresh"); refreshBtn.type = "button";
  controls.append(startInput, endInput, providerSelect, campaignSearch, applyBtn, refreshBtn);
  host.append(controls);

  const notice = make("p", "admin-notice", "Loading marketing status & campaign metrics…");
  host.append(notice);

  const feedCard = make("section", "admin-record");
  feedCard.append(
    make("h3", "", "Live Product Catalog Feed API (TikTok Shop, Meta Commerce & Google)"),
    make("p", "record-meta", "Paste these live feed URLs into TikTok Seller Center or Meta Commerce Manager to sync all active COKITOMI.SHOP products automatically.")
  );
  const feedGrid = make("div", "admin-product-list");
  for (const [label, feedUrl] of [
    ["Catalog Feed (CSV — TikTok / Meta / Google)", "https://cokitomi-api.onrender.com/api/catalog/feed.csv"],
    ["Catalog Feed (XML — Google Shopping / Meta)", "https://cokitomi-api.onrender.com/api/catalog/feed.xml"],
    ["Catalog API (JSON — Live Storefront Feed)", "https://cokitomi-api.onrender.com/api/catalog/products.json"],
  ]) {
    const row = make("div", "supplier-variant");
    const info = make("div", "");
    info.append(make("strong", "", label), make("p", "record-meta", feedUrl));
    const copyBtn = make("button", "quiet-button", "Copy API Link");
    copyBtn.type = "button";
    copyBtn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(feedUrl);
        copyBtn.textContent = "Copied ✓";
        window.setTimeout(() => { copyBtn.textContent = "Copy API Link"; }, 1800);
      } catch {
        window.prompt("Copy this Catalog Feed API URL:", feedUrl);
      }
    });
    row.append(info, copyBtn);
    feedGrid.append(row);
  }
  feedCard.append(feedGrid);
  host.append(feedCard);

  const body = make("div", "admin-product-list");
  host.append(body);

  function renderConnectionCard(title, status, provider) {
    const card = make("article", "admin-record");
    const head = make("div", "admin-record-head");
    const summary = make("div", "admin-record-summary");

    const badgeText = status.connected ? "Connected (Read-only)" : status.configured ? "Ready to connect" : "Awaiting App credentials";
    const badgeClass = status.connected ? "status-badge status-paid" : status.configured ? "status-badge status-pending" : "status-badge";
    summary.append(make("h3", "", title), make("span", badgeClass, badgeText));

    const meta = make("div", "record-metrics");
    if (provider === "meta") {
      const assets = status.connection?.assets || {};
      meta.append(
        make("span", "", `Business: ${status.connection?.business_name || "Not linked"}`),
        make("span", "", `Ad Accounts: ${(assets.ad_accounts || []).length}`),
        make("span", "", `Facebook Pages: ${(assets.pages || []).length}`),
        make("span", "", `Instagram Accounts: ${(assets.instagram_accounts || []).length}`),
        make("span", "", `Meta Pixel: ${status.pixelId || "Not configured"}`),
        make("span", "", `Conversions API: ${status.capiConfigured ? "Configured" : "Not configured"}`),
      );
    } else {
      const assets = status.connection?.assets || {};
      meta.append(
        make("span", "", `Advertiser: ${status.connection?.account_name || status.connection?.account_id || "Not linked"}`),
        make("span", "", `Ad Accounts: ${(assets.advertisers || []).length}`),
        make("span", "", `TikTok Pixel: ${status.pixelId || "Not configured"}`),
        make("span", "", `Events API: ${status.eventsApiConfigured ? "Configured" : "Not configured"}`),
      );
    }

    head.append(summary);
    card.append(head, meta);

    const actions = make("div", "admin-record-actions");
    if (status.configured) {
      const connectBtn = make("button", "primary-button", status.connected ? `Reconnect ${title}` : `Connect ${title}`);
      connectBtn.type = "button";
      connectBtn.addEventListener("click", async () => {
        connectBtn.disabled = true;
        notice.textContent = `Starting ${title} OAuth…`;
        try {
          const res = await api(`/api/admin/marketing/${provider}/oauth/start`, { method: "POST" });
          window.open(res.authorizeUrl, "_blank", "noopener,noreferrer");
          notice.textContent = `Authorize ${title} in the newly opened tab, then click Refresh.`;
        } catch (err) {
          notice.textContent = err.message;
        } finally {
          connectBtn.disabled = false;
        }
      });
      actions.append(connectBtn);
    } else {
      actions.append(make("p", "record-meta", `Configure ${provider === "meta" ? "META_APP_ID & META_APP_SECRET" : "TIKTOK_APP_ID & TIKTOK_APP_SECRET"} on Render to enable OAuth.`));
    }

    if (status.connected) {
      const syncBtn = make("button", "quiet-button", "Sync campaigns now");
      syncBtn.type = "button";
      syncBtn.addEventListener("click", async () => {
        syncBtn.disabled = true;
        notice.textContent = `Syncing live ${title} campaign insights…`;
        try {
          const res = await api(`/api/admin/marketing/${provider}/sync`, {
            method: "POST",
            body: JSON.stringify({ start_date: startInput.value || undefined, end_date: endInput.value || undefined }),
          });
          notice.textContent = `Synced ${res.synced ?? 0} ${title} campaign daily row(s).`;
          await load();
        } catch (err) {
          notice.textContent = err.message;
        } finally {
          syncBtn.disabled = false;
        }
      });

      const discBtn = make("button", "danger-button", "Disconnect");
      discBtn.type = "button";
      discBtn.addEventListener("click", async () => {
        if (!window.confirm(`Disconnect ${title}? Stored encrypted tokens will be removed.`)) return;
        discBtn.disabled = true;
        try {
          await api(`/api/admin/marketing/${provider}/disconnect`, { method: "POST" });
          await load();
        } catch (err) {
          notice.textContent = err.message;
          discBtn.disabled = false;
        }
      });
      actions.append(syncBtn, discBtn);
    }

    card.append(actions);
    return card;
  }

  async function load() {
    body.replaceChildren();
    notice.textContent = "Loading verified marketing connections & analytics…";
    try {
      const qs = new URLSearchParams();
      if (startInput.value) qs.set("start_date", startInput.value);
      if (endInput.value) qs.set("end_date", endInput.value);
      if (providerSelect.value) qs.set("provider", providerSelect.value);
      if (campaignSearch.value.trim()) qs.set("campaign", campaignSearch.value.trim());

      const res = await api(`/api/admin/marketing/overview?${qs.toString()}`);
      const m = res?.marketing || {};
      notice.textContent = m.hasData
        ? "Showing verified synced campaign performance from Meta & TikTok."
        : "No campaign insight snapshots synced yet. Connect an ad account and click Sync campaigns now.";

      const connGrid = make("div", "two-col-grid");
      connGrid.append(
        renderConnectionCard("Meta Business & Ads", m.connections?.meta || {}, "meta"),
        renderConnectionCard("TikTok Business & Ads", m.connections?.tiktok || {}, "tiktok"),
      );
      body.append(connGrid);

      // Unified KPI Grid
      const c = m.combined || {};
      const kpiGrid = make("div", "metric-grid");
      for (const [label, val, sub, unavail] of [
        ["Combined Ad Spend", money(c.spend), "Meta + TikTok expenditure", c.status !== "available"],
        ["Attributed Revenue", money(c.attributed_revenue), "Verified conversion value", c.status !== "available"],
        ["Conversions", num(c.conversions), "Purchases / conversions", c.status !== "available"],
        ["Blended ROAS", roasFmt(c.roas), `CPA: ${money(c.cost_per_purchase)} · CVR: ${pct(c.conversion_rate)}`, c.status !== "available"],
      ]) {
        const card = make("article", `metric-card${unavail ? " metric-unavailable" : ""}`);
        card.append(make("span", "metric-label", label), make("strong", "metric-value", val), make("span", "metric-note", sub));
        kpiGrid.append(card);
      }
      body.append(kpiGrid);

      // Platform comparison table
      const platSection = make("section", "admin-record");
      platSection.append(make("h3", "", "Meta vs TikTok Performance Comparison"));
      const wrap = make("div", "table-wrap");
      const table = make("table", "admin-table");
      const thead = make("thead");
      const hr = make("tr");
      for (const h of ["Platform", "Spend", "Impressions", "Reach / Video Views", "Clicks", "CTR", "CPC", "CPM", "Conversions", "Revenue", "ROAS"]) {
        hr.append(make("th", "", h));
      }
      thead.append(hr);
      const tbody = make("tbody");
      for (const p of m.platforms || []) {
        const tr = make("tr");
        const reachOrViews = p.provider === "tiktok" ? `${num(p.video_views)} views` : `${num(p.reach)} reach`;
        for (const cell of [
          p.provider === "meta" ? "Meta Ads" : "TikTok Ads",
          money(p.spend),
          num(p.impressions),
          reachOrViews,
          num(p.clicks),
          pct(p.ctr),
          money(p.cpc),
          money(p.cpm),
          num(p.conversions),
          money(p.conversion_value),
          roasFmt(p.roas),
        ]) {
          tr.append(make("td", "", cell));
        }
        tbody.append(tr);
      }
      table.append(thead, tbody);
      wrap.append(table);
      platSection.append(wrap);
      body.append(platSection);

      // Campaign breakdown
      const campSection = make("section", "admin-record");
      campSection.append(make("h3", "", "Campaign Performance"));
      const campaigns = m.campaigns || [];
      if (!campaigns.length) {
        campSection.append(make("p", "muted", "No synced campaign records match the current filters."));
      } else {
        const cWrap = make("div", "table-wrap");
        const cTable = make("table", "admin-table");
        const cHead = make("thead");
        const cHr = make("tr");
        for (const h of ["Platform", "Campaign", "Status", "Spend", "Impressions", "Clicks", "CTR", "Conversions", "Value", "ROAS"]) {
          cHr.append(make("th", "", h));
        }
        cHead.append(cHr);
        const cBody = make("tbody");
        for (const row of campaigns) {
          const tr = make("tr");
          for (const cell of [
            row.provider.toUpperCase(),
            row.campaign_name,
            row.campaign_status,
            money(row.spend),
            num(row.impressions),
            num(row.clicks),
            pct(row.ctr),
            num(row.conversions),
            money(row.conversion_value),
            roasFmt(row.roas),
          ]) {
            tr.append(make("td", "", cell));
          }
          cBody.append(tr);
        }
        cTable.append(cHead, cBody);
        cWrap.append(cTable);
        campSection.append(cWrap);
      }
      body.append(campSection);

      const guardNote = make("section", "status-banner");
      guardNote.append(
        make("h2", "", "Read-Only Marketing Safeguard"),
        make("p", "", "Campaign creation, budget edits, and pausing remain disabled by default (META_ADS_WRITE_ENABLED=false / TIKTOK_ADS_WRITE_ENABLED=false) until explicit live authorization and confirmation controls are enabled."),
      );
      body.append(guardNote);
    } catch (error) {
      notice.textContent = error.message;
    }
  }

  applyBtn.addEventListener("click", () => void load());
  refreshBtn.addEventListener("click", () => void load());
  await load();
}
