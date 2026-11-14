/*
 * Admin: Earning report
 *  - KPIs, charts, month-wise lists (click a month to see the details)
 *  - Export CSV / PDF for the selected period
 * Admin access is verified here AND enforced by Firestore rules.
 */

import { auth, db } from "../config/firebase.js";

import {
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js";

import {
  doc,
  getDoc
} from "https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js";

import { loadEarningsData, money } from "./earnings-data.js";

const $ = (id) => document.getElementById(id);

let report = null;
const charts = {};

/* ---------- helpers ---------- */

const escapeHTML = (value = "") =>
  String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;"
  })[char]);

const fmtDate = (date) =>
  date
    ? date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
    : "—";

const plural = (count, word) => `${count} ${word}${count === 1 ? "" : "s"}`;

function showNotice(message) {
  $("reportNotice").textContent = message;
  $("reportNotice").hidden = !message;
}

function selectedMonths() {
  const all = report.months;
  const range = $("rangeSelect").value;

  if (range === "all") return all;

  if (range === "year") {
    const year = String(new Date().getFullYear());
    return all.filter((key) => key.startsWith(year));
  }

  return all.slice(-12);
}

const pick = (rows) => {
  const keys = new Set(selectedMonths());
  return rows.filter((row) => keys.has(row.key));
};

const periodLabel = () =>
  $("rangeSelect").options[$("rangeSelect").selectedIndex].text;

/* ---------- KPI cards ---------- */

function renderKpis() {
  const k = report.kpi;

  $("kpiTotalIncome").textContent = money(k.totalIncome);
  $("kpiIncomeMonth").textContent = money(k.incomeThisMonth);
  $("kpiActivePro").textContent = k.activePro;
  $("kpiExpiring").textContent = k.expiringSoon;
  $("kpiSellers").textContent = k.totalSellers;
  $("kpiFree").textContent = k.freeSellers;
  $("kpiSellerRevenue").textContent = money(k.sellerRevenueTotal);
  $("kpiSellerRevenueMonth").textContent = money(k.sellerRevenueThisMonth);

  $("kpiSellerOrders").textContent = `${plural(k.deliveredOrders, "delivered order")}`;
  $("kpiConversion").textContent = `${k.conversionRate.toFixed(1)}% of sellers are on Pro`;
  $("kpiNewSellers").textContent = `${k.newThisMonth} joined this month`;

  const thisMonthRow = report.incomeByMonth.find((row) => row.key === report.thisMonth);
  $("kpiIncomePurchases").textContent = plural(thisMonthRow?.count || 0, "Pro purchase");

  // Month-over-month income trend
  const trend = $("kpiIncomeTrend");
  const previous = k.incomePreviousMonth;

  trend.className = "";

  if (previous > 0) {
    const change = ((k.incomeThisMonth - previous) / previous) * 100;
    trend.textContent = `${change >= 0 ? "▲" : "▼"} ${Math.abs(change).toFixed(0)}% vs last month`;
    trend.classList.add(change >= 0 ? "up" : "down");
  } else {
    trend.textContent = "Approved Pro payments";
  }
}

/* ---------- charts ---------- */

function drawChart(id, config) {
  if (!window.Chart) return;

  charts[id]?.destroy();

  const canvas = $(id);
  charts[id] = new window.Chart(canvas, config);
}

/* Draws the number on top of every bar so nobody has to read the axis. */
const valueLabels = {
  id: "valueLabels",
  afterDatasetsDraw(chart, _args, options) {
    if (!options.enabled) return;

    const { ctx } = chart;
    const meta = chart.getDatasetMeta(0);
    const values = chart.data.datasets[0].data;

    ctx.save();
    ctx.font = "600 11px sans-serif";
    ctx.fillStyle = "#172b4d";
    ctx.textAlign = "center";
    ctx.textBaseline = "bottom";

    meta.data.forEach((bar, index) => {
      const value = values[index];
      if (!value) return;

      ctx.fillText(options.format(value), bar.x, bar.y - 4);
    });

    ctx.restore();
  }
};

const shortMoney = (value) => `৳${Number(value).toLocaleString("en-BD")}`;

function toggleEmpty(id, isEmpty) {
  const canvas = $(id);
  const note = $(id.replace("Chart", "Empty"));

  canvas.style.visibility = isEmpty ? "hidden" : "visible";
  if (note) note.hidden = !isEmpty;
}

function barOptions({ axisTitle, format, tooltipLines, manyBars }) {
  return {
    responsive: true,
    maintainAspectRatio: false,
    layout: { padding: { top: 18 } },
    plugins: {
      legend: { display: false },
      valueLabels: { enabled: !manyBars, format },
      tooltip: {
        padding: 10,
        callbacks: {
          title: (items) => items[0].label,
          label: (item) => tooltipLines(item.dataIndex)
        }
      }
    },
    scales: {
      x: { grid: { display: false }, ticks: { font: { size: 11 }, maxRotation: 0, autoSkip: true, maxTicksLimit: 12 } },
      y: {
        beginAtZero: true,
        grace: "12%",
        title: { display: true, text: axisTitle, font: { size: 11, weight: "600" }, color: "#8490a4" },
        grid: { color: "#eef1f6" },
        ticks: { font: { size: 11 }, precision: 0, callback: format }
      }
    }
  };
}

function bestMonth(rows, field) {
  const best = rows.reduce((top, row) => (row[field] > (top?.[field] ?? 0) ? row : top), null);
  return best && best[field] > 0 ? best : null;
}

function renderCharts() {
  if (!window.Chart) return;

  const income = pick(report.incomeByMonth);
  const growth = pick(report.growthByMonth);
  const sales = pick(report.revenueByMonth);

  /* 1) SellersPro income: one bar per month */
  const incomeTotal = income.reduce((sum, row) => sum + row.amount, 0);
  const incomeBest = bestMonth(income, "amount");

  $("incomeSummary").textContent = incomeTotal
    ? `Total ${money(incomeTotal)} in this period. Best month: ${incomeBest.label} (${money(incomeBest.amount)}).`
    : "";

  toggleEmpty("incomeChart", incomeTotal === 0);

  drawChart("incomeChart", {
    type: "bar",
    plugins: [valueLabels],
    data: {
      labels: income.map((row) => row.label),
      datasets: [{ data: income.map((row) => row.amount), backgroundColor: "#356df3", borderRadius: 6, maxBarThickness: 46 }]
    },
    options: barOptions({
      axisTitle: "Income (BDT)",
      format: shortMoney,
      manyBars: income.length > 14,
      tooltipLines: (i) => [`Income: ${money(income[i].amount)}`, `Pro plans sold: ${income[i].count}`]
    })
  });

  /* 2) New sellers: green = same or more than last month, orange = fewer */
  const newTotal = growth.reduce((sum, row) => sum + row.newSellers, 0);
  const last = growth[growth.length - 1];
  const before = growth[growth.length - 2];

  let trendText = "";

  if (last && before) {
    const diff = last.newSellers - before.newSellers;
    trendText = diff === 0
      ? ` ${last.label} is the same as ${before.label}.`
      : ` ${last.label}: ${diff > 0 ? "▲ " + diff + " more" : "▼ " + Math.abs(diff) + " fewer"} than ${before.label}.`;
  }

  $("growthSummary").textContent = growth.length
    ? `${report.kpi.totalSellers} sellers in total, ${newTotal} joined in this period.${trendText}`
    : "";

  toggleEmpty("growthChart", newTotal === 0);

  drawChart("growthChart", {
    type: "bar",
    plugins: [valueLabels],
    data: {
      labels: growth.map((row) => row.label),
      datasets: [{
        data: growth.map((row) => row.newSellers),
        backgroundColor: growth.map((row, i) =>
          i > 0 && row.newSellers < growth[i - 1].newSellers ? "#f08a24" : "#1b9a75"
        ),
        borderRadius: 6,
        maxBarThickness: 46
      }]
    },
    options: barOptions({
      axisTitle: "New sellers",
      format: (value) => String(value),
      manyBars: growth.length > 14,
      tooltipLines: (i) => [`New sellers: ${growth[i].newSellers}`, `Total sellers: ${growth[i].totalSellers}`]
    })
  });

  /* 3) Sellers' sales */
  const salesTotal = sales.reduce((sum, row) => sum + row.revenue, 0);
  const salesBest = bestMonth(sales, "revenue");

  $("salesSummary").textContent = salesTotal
    ? `Total ${money(salesTotal)} in this period. Best month: ${salesBest.label} (${money(salesBest.revenue)}).`
    : "";

  toggleEmpty("salesChart", salesTotal === 0);

  drawChart("salesChart", {
    type: "bar",
    plugins: [valueLabels],
    data: {
      labels: sales.map((row) => row.label),
      datasets: [{ data: sales.map((row) => row.revenue), backgroundColor: "#7a5af8", borderRadius: 6, maxBarThickness: 46 }]
    },
    options: barOptions({
      axisTitle: "Sales (BDT)",
      format: shortMoney,
      manyBars: sales.length > 14,
      tooltipLines: (i) => [`Sales: ${money(sales[i].revenue)}`, `Delivered orders: ${sales[i].orders}`, `Sellers with sales: ${sales[i].sellerCount}`]
    })
  });

  /* 4) Free vs Pro */
  const pro = report.kpi.activePro;
  const free = report.kpi.freeSellers;
  const total = pro + free;
  const percent = (count) => (total ? Math.round((count / total) * 100) : 0);

  $("planSummary").textContent = total
    ? `${pro} Pro (${percent(pro)}%) and ${free} Free (${percent(free)}%) out of ${total} sellers.`
    : "";

  toggleEmpty("planChart", total === 0);

  drawChart("planChart", {
    type: "doughnut",
    data: {
      labels: [`Pro: ${pro} (${percent(pro)}%)`, `Free: ${free} (${percent(free)}%)`],
      datasets: [{ data: [pro, free], backgroundColor: ["#356df3", "#cfd8e8"], borderWidth: 0 }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "62%",
      plugins: {
        legend: { position: "bottom", labels: { boxWidth: 12, font: { size: 12 }, padding: 14 } },
        valueLabels: { enabled: false }
      }
    }
  });
}

/* ---------- month lists (click a month to open it) ---------- */

function monthRow({ id, month, meta, amount, bodyHTML, empty }) {
  return `
    <details class="month-row ${empty ? "empty" : ""}" id="${id}">
      <summary>
        <span class="month-name">${escapeHTML(month)}</span>
        <span class="month-meta">${escapeHTML(meta)}</span>
        <strong>${escapeHTML(amount)}</strong>
        <i class="bi bi-chevron-down"></i>
      </summary>
      ${empty ? "" : `<div class="month-body">${bodyHTML}</div>`}
    </details>`;
}

function renderIncomeList() {
  const rows = pick(report.incomeByMonth).slice().reverse();

  $("proIncomeList").innerHTML = rows.map((row) => {
    const body = `
      <table>
        <thead><tr>
          <th>SELLER</th><th>BUSINESS</th><th>PLAN</th><th class="num">AMOUNT</th>
          <th>METHOD</th><th>PAID / APPROVED</th><th>VALID UNTIL</th>
        </tr></thead>
        <tbody>
          ${row.items.map((item) => `
            <tr>
              <td class="who"><strong>${escapeHTML(item.sellerName)}</strong><small>${escapeHTML(item.email || "—")}</small></td>
              <td>${escapeHTML(item.businessName || "—")}</td>
              <td>Pro ${escapeHTML(item.billingCycle || "")}</td>
              <td class="num">${escapeHTML(money(item.amount))}</td>
              <td>${escapeHTML(item.method || "—")}</td>
              <td>${escapeHTML(fmtDate(item.date))}</td>
              <td>${escapeHTML(fmtDate(item.validUntil))}</td>
            </tr>`).join("")}
          <tr class="month-total"><td colspan="3">Total (${plural(row.count, "purchase")})</td><td class="num">${escapeHTML(money(row.amount))}</td><td colspan="3"></td></tr>
        </tbody>
      </table>`;

    return monthRow({
      id: `inc-${row.key}`,
      month: row.label,
      meta: plural(row.count, "Pro plan sold"),
      amount: money(row.amount),
      bodyHTML: body,
      empty: row.count === 0
    });
  }).join("") || '<p class="report-foot" style="padding:18px 22px">No data for this period.</p>';
}

function renderRevenueList() {
  const rows = pick(report.revenueByMonth).slice().reverse();

  $("sellerRevenueList").innerHTML = rows.map((row) => {
    const body = `
      <table>
        <thead><tr>
          <th>SELLER</th><th>BUSINESS</th><th class="num">DELIVERED ORDERS</th>
          <th class="num">REVENUE</th><th class="num">SHARE</th>
        </tr></thead>
        <tbody>
          ${row.sellers.map((item) => `
            <tr>
              <td class="who"><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.email || "—")}</small></td>
              <td>${escapeHTML(item.businessName || "—")}</td>
              <td class="num">${item.orders}</td>
              <td class="num">${escapeHTML(money(item.revenue))}</td>
              <td class="num">${row.revenue ? ((item.revenue / row.revenue) * 100).toFixed(1) : "0.0"}%</td>
            </tr>`).join("")}
          <tr class="month-total"><td colspan="2">Total</td><td class="num">${row.orders}</td><td class="num">${escapeHTML(money(row.revenue))}</td><td></td></tr>
        </tbody>
      </table>`;

    return monthRow({
      id: `rev-${row.key}`,
      month: row.label,
      meta: `${plural(row.sellerCount, "seller")} · ${plural(row.orders, "order")}`,
      amount: money(row.revenue),
      bodyHTML: body,
      empty: row.sellerCount === 0
    });
  }).join("") || '<p class="report-foot" style="padding:18px 22px">No data for this period.</p>';
}

function renderGrowthList() {
  const all = report.growthByMonth;
  const keys = new Set(selectedMonths());

  $("growthList").innerHTML = all
    .map((row, index) => ({ row, previous: all[index - 1] }))
    .filter(({ row }) => keys.has(row.key))
    .reverse()
    .map(({ row, previous }) => {
      let trend = "";

      if (previous) {
        const diff = row.newSellers - previous.newSellers;
        trend = diff === 0 ? " · same as last month" : ` · ${diff > 0 ? "▲" : "▼"} ${Math.abs(diff)} vs last month`;
      }

      const body = `
        <table>
          <thead><tr><th>SELLER</th><th>BUSINESS</th><th>PHONE</th><th>PLAN</th><th>JOINED</th></tr></thead>
          <tbody>
            ${row.sellers.map((item) => `
              <tr>
                <td class="who"><strong>${escapeHTML(item.name)}</strong><small>${escapeHTML(item.email || "—")}</small></td>
                <td>${escapeHTML(item.businessName || "—")}</td>
                <td>${escapeHTML(item.phone || "—")}</td>
                <td><span class="seller-plan ${item.isPro ? "pro" : "free"}">${item.plan}</span></td>
                <td>${escapeHTML(fmtDate(item.joinedAt))}</td>
              </tr>`).join("")}
          </tbody>
        </table>`;

      return monthRow({
        id: `gro-${row.key}`,
        month: row.label,
        meta: `Total ${row.totalSellers}${trend}`,
        amount: `+${row.newSellers}`,
        bodyHTML: body,
        empty: row.newSellers === 0
      });
    }).join("") || '<p class="report-foot" style="padding:18px 22px">No data for this period.</p>';
}

function renderProSellers() {
  const now = Date.now();
  const soon = new Set(report.expiringSoon.map((seller) => seller.id));

  $("proSellersBody").innerHTML = report.proSellers.length
    ? report.proSellers.map((seller) => {
        const days = seller.planEnd ? Math.ceil((seller.planEnd.getTime() - now) / 86400000) : null;
        const cls = days === null ? "" : days <= 7 ? "urgent" : days <= 30 ? "soon" : "";

        return `
          <tr class="${soon.has(seller.id) ? "expiring-soon" : ""}">
            <td><div class="seller-person"><span class="seller-avatar">${escapeHTML(seller.name.charAt(0).toUpperCase())}</span>
              <span class="seller-person-info"><strong>${escapeHTML(seller.name)}</strong><small>${escapeHTML(seller.email || "—")}</small></span></div></td>
            <td>${escapeHTML(seller.businessName || "—")}</td>
            <td><span class="seller-plan pro">Pro ${escapeHTML(seller.billingCycle)}</span></td>
            <td>${escapeHTML(fmtDate(seller.planEnd))}</td>
            <td><span class="days-left ${cls}">${days === null ? "—" : `${days} day${days === 1 ? "" : "s"}`}</span></td>
            <td><button class="seller-view-btn" type="button" data-seller-id="${escapeHTML(seller.id)}">View <i class="bi bi-arrow-up-right"></i></button></td>
          </tr>`;
      }).join("")
    : '<tr><td colspan="6" class="seller-table-message">No active Pro sellers yet.</td></tr>';

  // Same data as cards for phones
  $("proSellersMobile").innerHTML = report.proSellers.length
    ? report.proSellers.map((seller) => {
        const days = seller.planEnd ? Math.ceil((seller.planEnd.getTime() - now) / 86400000) : null;
        const cls = days === null ? "" : days <= 7 ? "urgent" : days <= 30 ? "soon" : "";

        return `
          <article class="seller-mobile-card ${soon.has(seller.id) ? "expiring-soon-card" : ""}">
            <div class="seller-mobile-top">
              <div class="seller-person">
                <span class="seller-avatar">${escapeHTML(seller.name.charAt(0).toUpperCase())}</span>
                <span class="seller-person-info">
                  <strong>${escapeHTML(seller.name)}</strong>
                  <small>${escapeHTML(seller.email || "—")}</small>
                </span>
              </div>
              <span class="seller-plan pro">Pro ${escapeHTML(seller.billingCycle)}</span>
            </div>

            <div class="seller-mobile-meta">
              <span>Business<strong>${escapeHTML(seller.businessName || "—")}</strong></span>
              <span>Valid until<strong>${escapeHTML(fmtDate(seller.planEnd))}</strong></span>
              <span>Days left<strong class="days-left ${cls}">${days === null ? "—" : `${days} day${days === 1 ? "" : "s"}`}</strong></span>
            </div>

            <button class="seller-view-btn" type="button" data-seller-id="${escapeHTML(seller.id)}">
              View seller details <i class="bi bi-arrow-right"></i>
            </button>
          </article>`;
      }).join("")
    : '<div class="seller-table-message">No active Pro sellers yet.</div>';
}

function renderFoot() {
  $("reportFoot").textContent =
    `Generated ${report.generatedAt.toLocaleString("en-GB")} · Period: ${periodLabel()} · ` +
    "SellersPro income = approved Pro payments (by approval date). " +
    "Sellers' sales = delivered orders (by delivery date).";
}

function renderAll() {
  renderKpis();
  renderCharts();
  renderIncomeList();
  renderRevenueList();
  renderGrowthList();
  renderProSellers();
  renderFoot();
}

/* ---------- hash: #pro-income / #seller-revenue / #growth ---------- */

function focusHashSection() {
  const target = window.location.hash.replace("#", "");
  const panel = target ? $(target) : null;

  if (!panel || !panel.classList.contains("report-panel")) return;

  panel.querySelector(".month-row:not(.empty)")?.setAttribute("open", "");
  panel.scrollIntoView({ behavior: "smooth", block: "start" });
  panel.classList.add("flash");
  setTimeout(() => panel.classList.remove("flash"), 1600);
}

/* ---------- export ---------- */

function csvCell(value) {
  if (typeof value === "number") return String(value);

  let text = String(value ?? "");

  // Stops spreadsheet formula injection from seller-supplied text.
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;

  return `"${text.replace(/"/g, '""')}"`;
}

function buildTables() {
  const income = pick(report.incomeByMonth);
  const sales = pick(report.revenueByMonth);
  const growth = pick(report.growthByMonth);
  const k = report.kpi;

  return [
    {
      title: "Summary",
      head: ["Metric", "Value"],
      rows: [
        ["SellersPro income (all time, BDT)", k.totalIncome],
        ["SellersPro income this month (BDT)", k.incomeThisMonth],
        ["Pro plans sold (all time)", k.proPurchases],
        ["Active Pro sellers", k.activePro],
        ["Pro expiring in 30 days", k.expiringSoon],
        ["Total sellers", k.totalSellers],
        ["Free sellers", k.freeSellers],
        ["New sellers this month", k.newThisMonth],
        ["Pro conversion (%)", Number(k.conversionRate.toFixed(1))],
        ["Sellers' sales all time (BDT)", k.sellerRevenueTotal],
        ["Sellers' sales this month (BDT)", k.sellerRevenueThisMonth]
      ]
    },
    {
      title: "SellersPro income by month",
      head: ["Month", "Pro plans sold", "Income (BDT)"],
      rows: income.map((row) => [row.label, row.count, row.amount])
    },
    {
      title: "Pro plan sales details",
      head: ["Month", "Seller", "Email", "Business", "Plan", "Amount (BDT)", "Method", "Approved on", "Valid until"],
      rows: income.flatMap((row) => row.items.map((item) => [
        row.label, item.sellerName, item.email, item.businessName,
        `Pro ${item.billingCycle}`, item.amount, item.method,
        fmtDate(item.date), fmtDate(item.validUntil)
      ]))
    },
    {
      title: "Sellers' sales by month",
      head: ["Month", "Sellers with sales", "Delivered orders", "Revenue (BDT)"],
      rows: sales.map((row) => [row.label, row.sellerCount, row.orders, row.revenue])
    },
    {
      title: "Sellers' sales details (per seller)",
      head: ["Month", "Seller", "Email", "Business", "Delivered orders", "Revenue (BDT)"],
      rows: sales.flatMap((row) => row.sellers.map((item) => [
        row.label, item.name, item.email, item.businessName, item.orders, item.revenue
      ]))
    },
    {
      title: "User growth by month",
      head: ["Month", "New sellers", "Total sellers"],
      rows: growth.map((row) => [row.label, row.newSellers, row.totalSellers])
    },
    {
      title: "Current Pro sellers",
      head: ["Seller", "Email", "Business", "Plan", "Valid until"],
      rows: report.proSellers.map((seller) => [
        seller.name, seller.email, seller.businessName,
        `Pro ${seller.billingCycle}`, fmtDate(seller.planEnd)
      ])
    }
  ];
}

function exportCsv() {
  if (!report) return;

  const lines = [
    `sellersPro Earning report`,
    `Period,${csvCell(periodLabel())}`,
    `Generated,${csvCell(report.generatedAt.toLocaleString("en-GB"))}`,
    ""
  ];

  buildTables().forEach((table) => {
    lines.push(csvCell(table.title));
    lines.push(table.head.map(csvCell).join(","));
    table.rows.forEach((row) => lines.push(row.map(csvCell).join(",")));
    lines.push("");
  });

  const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");

  link.href = URL.createObjectURL(blob);
  link.download = `sellerspro-earning-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

function exportPdf() {
  if (!report) return;

  if (!window.jspdf?.jsPDF) {
    showNotice("PDF library could not be loaded. Check your internet connection.");
    return;
  }

  const pdf = new window.jspdf.jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();

  pdf.setFontSize(18);
  pdf.text("sellersPro: Earning report", 40, 42);
  pdf.setFontSize(10);
  pdf.setTextColor(110);
  pdf.text(`Period: ${periodLabel()}   |   Generated: ${report.generatedAt.toLocaleString("en-GB")}`, 40, 60);
  pdf.setTextColor(0);

  let y = 78;

  buildTables().forEach((table) => {
    if (!table.rows.length) return;

    if (y > 470) { pdf.addPage(); y = 40; }

    pdf.setFontSize(12);
    pdf.text(table.title, 40, y);

    pdf.autoTable({
      startY: y + 8,
      head: [table.head],
      body: table.rows.map((row) => row.map((cell) => String(cell))),
      styles: { fontSize: 8, cellPadding: 4 },
      headStyles: { fillColor: [53, 109, 243] },
      margin: { left: 40, right: 40 },
      tableWidth: pageWidth - 80
    });

    y = pdf.lastAutoTable.finalY + 26;
  });

  pdf.save(`sellerspro-earning-report-${new Date().toISOString().slice(0, 10)}.pdf`);
}

/* ---------- load + events ---------- */

async function loadReport() {
  showNotice("");
  $("exportCsvBtn").disabled = true;
  $("exportPdfBtn").disabled = true;
  $("reportFoot").textContent = "Loading report... (reading sellers, payments and orders)";

  try {
    report = await loadEarningsData();

    if (report.warnings.length) showNotice(report.warnings.join(" "));

    renderAll();
    focusHashSection();

    $("exportCsvBtn").disabled = false;
    $("exportPdfBtn").disabled = false;

  } catch (error) {
    console.error("Report loading error:", error);

    showNotice(
      error.code === "permission-denied"
        ? "Permission denied. Publish the latest Firestore rules."
        : "Could not load the report. Please refresh and try again."
    );

    $("reportFoot").textContent = "";
  }
}

$("rangeSelect").addEventListener("change", () => report && renderAll());
$("refreshReportBtn").addEventListener("click", loadReport);
$("exportCsvBtn").addEventListener("click", exportCsv);
$("exportPdfBtn").addEventListener("click", exportPdf);

document.addEventListener("click", (event) => {
  const expand = event.target.closest("[data-expand]");

  if (expand) {
    const rows = [...$(expand.dataset.expand).querySelectorAll(".month-row:not(.empty)")];
    const openAll = rows.some((row) => !row.open);

    rows.forEach((row) => { row.open = openAll; });
    expand.textContent = openAll ? "Collapse all" : "Expand all";
    return;
  }

  const view = event.target.closest("[data-seller-id]");

  if (view) {
    window.location.href = `seller-details.html?uid=${encodeURIComponent(view.dataset.sellerId)}`;
  }
});

window.addEventListener("hashchange", focusHashSection);

$("adminLogoutBtn").addEventListener("click", async () => {
  await signOut(auth);
  window.location.replace("login.html");
});

$("menuToggle").addEventListener("click", () => {
  $("sidebar").classList.toggle("open");
  $("sidebarOverlay").classList.toggle("show");
});

$("sidebarOverlay").addEventListener("click", () => {
  $("sidebar").classList.remove("open");
  $("sidebarOverlay").classList.remove("show");
});

onAuthStateChanged(auth, async (user) => {
  if (!user) {
    window.location.replace("login.html");
    return;
  }

  try {
    const adminSnapshot = await getDoc(doc(db, "adminUsers", user.uid));
    const admin = adminSnapshot.exists() ? adminSnapshot.data() : null;

    if (!admin || admin.active !== true || !["superadmin", "admin"].includes(admin.role)) {
      await signOut(auth);
      window.location.replace("login.html");
      return;
    }

    $("adminName").textContent = admin.name || "Administrator";
    $("adminEmailLabel").textContent = user.email || "";

    await loadReport();

  } catch (error) {
    console.error("Admin verification error:", error);
    showNotice("Could not verify Admin permissions. Please check Firestore Rules.");
  }
});