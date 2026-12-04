(() => {
  "use strict";

  const STORAGE_KEY = "ledgerleaf.multibusiness.v1";
  const VIEW_NAMES = {
    dashboard: ["OVERVIEW", "Dashboard"],
    products: ["INVENTORY", "Products & inventory"],
    categories: ["INVENTORY", "Product categories"],
    earnings: ["FINANCIAL MONITORING", "Monthly earnings"],
    sales: ["REVENUE", "Sales"],
    expenses: ["SPENDING", "Expenses"],
    payables: ["SUPPLIERS", "Suppliers & payables"],
    investors: ["FINANCING", "Investors"],
    cash: ["CASH MANAGEMENT", "Cash flow"],
    notifications: ["REMINDERS", "Due notifications"],
    restocking: ["INVENTORY", "Smart restocking"],
    reports: ["ANALYTICS", "Reports"],
    receipts: ["SALES", "Receipt maker"],
    settings: ["BUSINESS", "Settings"],
    businesses: ["ORGANIZATION", "Businesses"]
  };
  const EXPENSE_CATEGORIES = ["Transportation", "Food", "Utilities", "Rent", "Salary", "Supplies", "Maintenance", "Marketing", "Other"];
  const PRODUCT_CATEGORIES = ["Food & beverages", "Clothing", "Electronics", "Health & beauty", "Home & living", "Services", "Other"];
  const PAYMENT_METHODS = ["Cash", "GCash", "Maya", "Bank Transfer", "Card", "Other"];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const root = $("#content");
  let state = loadState();
  let activeView = "dashboard";
  let reportStart = "";
  let reportEnd = "";
  let productSearch = "";
  let productCategory = "";
  let salesSearch = "";
  let expenseSearch = "";
  let cashSearch = "";
  let categorySearch = "";
  let earningsStart = "";
  let earningsEnd = "";
  let restockOcrText = "";

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw === null) return { businesses: [], activeBusinessId: null };
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.businesses) && (saved.activeBusinessId === null || typeof saved.activeBusinessId === "string")) return saved;
      throw new Error("Stored data does not match the supported LedgerLeaf format.");
    } catch (error) {
      console.error("Could not read LedgerLeaf data.", error);
      return { businesses: [], activeBusinessId: null, storageError: true };
    }
  }

  function saveState() {
    if (state.storageError) {
      toast("Storage is unavailable or invalid. Import a valid backup before making changes.", true);
      return false;
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.error("Could not save LedgerLeaf data.", error);
      state = loadState();
      state.storageError = true;
      toast("Could not save data. Check browser storage availability.", true);
      return false;
    }
    return true;
  }

  function id(prefix) {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  function isoDate(date = new Date()) {
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 10);
  }

  function isValidDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
  }

  function money(amount) {
    return new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP", maximumFractionDigits: 2 }).format(Number(amount) || 0);
  }

  function number(amount) {
    return new Intl.NumberFormat("en-PH", { maximumFractionDigits: 2 }).format(Number(amount) || 0);
  }

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
  }

  function currentBusiness() {
    return state.businesses.find(business => business.id === state.activeBusinessId) || null;
  }

  function isAllBusinesses() {
    return $("#business-select").value === "__all__";
  }

  function selectedBusiness() {
    return isAllBusinesses() ? null : currentBusiness();
  }

  function ensureCollections(business) {
    for (const key of ["products", "categories", "customers", "suppliers", "sales", "expenses", "cashTransactions", "payables", "inventoryMovements", "investors", "investments", "restocks", "scheduledPayments", "reviewedNotifications", "productCostHistory"]) {
      if (!Array.isArray(business[key])) business[key] = [];
    }
    if (!Array.isArray(business.categoryRecords)) {
      const names = [...new Set([
        ...business.categories.filter(item => typeof item === "string"),
        ...business.products.map(product => product.category).filter(Boolean)
      ])];
      business.categoryRecords = (names.length ? names : PRODUCT_CATEGORIES).map(name => ({ id: id("cat"), businessId: business.id, name, archived: false }));
    }
    business.categories = [...new Set([
      ...business.categories.filter(item => typeof item === "string"),
      ...business.categoryRecords.map(category => category.name).filter(Boolean)
    ])];
    if (!business.settings || typeof business.settings !== "object") business.settings = {};
    business.settings.expenseCategories = Array.isArray(business.settings.expenseCategories) ? business.settings.expenseCategories : [...EXPENSE_CATEGORIES];
    business.settings.paymentMethods = Array.isArray(business.settings.paymentMethods) ? business.settings.paymentMethods : [...PAYMENT_METHODS];
    business.settings.reminderIntervals = Array.isArray(business.settings.reminderIntervals) ? business.settings.reminderIntervals : [7, 3, 1, 0];
    business.settings.customFields = Array.isArray(business.settings.customFields) ? business.settings.customFields : [];
    business.settings.receipt = {
      title: "Sales receipt", footer: "Thank you for your business.", showAddress: true, showContact: true,
      ...(business.settings.receipt && typeof business.settings.receipt === "object" ? business.settings.receipt : {})
    };
  }

  function toast(message, error = false) {
    const node = document.createElement("div");
    node.className = `toast${error ? " error" : ""}`;
    node.textContent = message;
    $("#toast-root").append(node);
    setTimeout(() => node.remove(), 3300);
  }

  function asBusinessRecord(business, record) {
    if (!business || record.businessId !== business.id) throw new Error("This record does not belong to the selected business.");
    return record;
  }

  function filteredRecords(business, collection) {
    return (business[collection] || []).filter(record => record.businessId === business.id);
  }

  function activeSales(business) {
    return filteredRecords(business, "sales").filter(sale => sale.status === "completed");
  }

  function dateInRange(date, start, end) {
    return (!start || date >= start) && (!end || date <= end);
  }

  function startOfWeek(date = new Date()) {
    const d = new Date(date);
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    return isoDate(d);
  }

  function totals(business, start = "", end = "") {
    const sales = activeSales(business).filter(sale => dateInRange(sale.date, start, end));
    const expenses = filteredRecords(business, "expenses").filter(expense => dateInRange(expense.date, start, end));
    const salesTotal = sales.reduce((sum, sale) => sum + sale.total, 0);
    const cogs = sales.reduce((sum, sale) => sum + sale.lines.reduce((lineSum, line) => lineSum + line.quantity * line.unitCost, 0), 0);
    const expenseTotal = expenses.reduce((sum, expense) => sum + expense.amount, 0);
    const gross = salesTotal - cogs;
    return { salesTotal, cogs, expenseTotal, gross, net: gross - expenseTotal, transactions: sales.length };
  }

  function cashBalance(business) {
    return Number(business.openingCash || 0) + filteredRecords(business, "cashTransactions")
      .reduce((balance, transaction) => balance + (transaction.type === "in" ? transaction.amount : -transaction.amount), 0);
  }

  function openPayables(business) {
    return filteredRecords(business, "payables").reduce((sum, payable) => sum + Math.max(0, payable.totalAmount - payable.amountPaid), 0);
  }

  function inventoryMetrics(business) {
    const products = filteredRecords(business, "products");
    const units = products.reduce((sum, product) => sum + product.currentStock, 0);
    const value = products.reduce((sum, product) => sum + product.currentStock * product.purchaseCost, 0);
    const low = products.filter(product => product.currentStock <= product.minimumStock);
    return { products: products.length, units, value, low };
  }

  function activeBusinessOnly(action) {
    const business = selectedBusiness();
    if (!business) {
      toast("Select an individual business before changing records.", true);
      return null;
    }
    ensureCollections(business);
    return action ? action(business) : business;
  }

  function assertSelectedBusiness(business) {
    if (!business || selectedBusiness()?.id !== business.id) {
      toast("The selected business changed. Reopen this form for the current business.", true);
      return false;
    }
    return true;
  }

  function renderBusinessSelect() {
    const select = $("#business-select");
    state.businesses.forEach(ensureCollections);
    const prior = select.value || state.activeBusinessId || "";
    select.innerHTML = `<option value="__all__">All Businesses · view only</option>${state.businesses
      .map(business => `<option value="${esc(business.id)}">${esc(business.name)}</option>`).join("")}`;
    if (prior === "__all__" && state.businesses.length) select.value = "__all__";
    else if (state.businesses.some(business => business.id === prior)) select.value = prior;
    else if (state.businesses.some(business => business.id === state.activeBusinessId)) select.value = state.activeBusinessId;
    else if (state.businesses.length) select.value = state.businesses[0].id;
    else select.value = "__all__";
    if (select.value !== "__all__") state.activeBusinessId = select.value;
    $("#all-business-notice").classList.toggle("hidden", !state.businesses.length || !isAllBusinesses());
  }

  function setView(view) {
    activeView = view;
    $$(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.view === view));
    const labels = VIEW_NAMES[view] || VIEW_NAMES.dashboard;
    $("#page-eyebrow").textContent = labels[0];
    $("#page-title").textContent = labels[1];
    render();
  }

  function render() {
    renderBusinessSelect();
    $("#today-label").textContent = new Intl.DateTimeFormat("en-PH", { dateStyle: "medium" }).format(new Date());
    if (state.storageError) {
      root.innerHTML = `<div class="panel empty-state"><strong>Stored data could not be loaded or saved</strong>Your existing data has not been overwritten. Check browser storage or import a valid LedgerLeaf JSON backup to continue.</div>`;
      return;
    }
    if (!state.businesses.length && activeView !== "businesses") {
      root.innerHTML = `<div class="panel empty-state"><strong>Start with your first business</strong>Add a business to create its separate products, inventory, and financial records.<div style="margin-top:14px"><button class="button button-primary" data-action="add-business">Add a business</button></div></div>`;
      return;
    }
    if (isAllBusinesses() && activeView !== "dashboard" && activeView !== "reports" && activeView !== "businesses") {
      root.innerHTML = `<div class="panel empty-state"><strong>Choose a business to manage records</strong>The consolidated view is read-only. Select a registered business from the selector to access ${esc((VIEW_NAMES[activeView] || ["", "records"])[1].toLowerCase())}.</div>`;
      return;
    }
    const handlers = {
      dashboard: renderDashboard, products: renderProducts, categories: renderCategories, earnings: renderEarnings, sales: renderSales,
      expenses: renderExpenses, payables: renderPayables, cash: renderCash,
      investors: renderInvestors, notifications: renderNotifications, restocking: renderRestocking,
      receipts: renderReceipts, settings: renderSettings, reports: renderReports, businesses: renderBusinesses
    };
    (handlers[activeView] || renderDashboard)();
  }

  function metric(label, value, foot, icon) {
    return `<article class="metric-card"><span class="metric-icon">${icon}</span><div class="metric-label">${label}</div><div class="metric-value">${value}</div><div class="metric-foot">${foot}</div></article>`;
  }

  function emptyTable(message, detail = "Records you add will appear here.") {
    return `<div class="empty-state"><strong>${esc(message)}</strong>${esc(detail)}</div>`;
  }

  function renderDashboard() {
    if (isAllBusinesses()) {
      const rows = state.businesses.map(business => {
        ensureCollections(business);
        const summary = totals(business);
        const inventory = inventoryMetrics(business);
        return `<tr><td><strong>${esc(business.name)}</strong><div class="muted">${esc(business.type || "Business")}</div></td><td>${money(summary.salesTotal)}</td><td>${money(summary.expenseTotal)}</td><td>${money(summary.gross)}</td><td>${money(summary.net)}</td><td>${money(cashBalance(business))}</td><td>${money(openPayables(business))}</td><td>${inventory.products}</td></tr>`;
      }).join("");
      const all = state.businesses.reduce((sum, business) => {
        const metricSet = totals(business);
        return { sales: sum.sales + metricSet.salesTotal, expenses: sum.expenses + metricSet.expenseTotal, net: sum.net + metricSet.net };
      }, { sales: 0, expenses: 0, net: 0 });
      root.innerHTML = `
        <div class="section-heading"><div><h2>Consolidated overview</h2><p>Read-only totals across registered businesses.</p></div></div>
        <div class="grid metric-grid">${metric("Total sales", money(all.sales), "All businesses · completed sales", "↗")}${metric("Total expenses", money(all.expenses), "Recorded expenses", "↘")}${metric("Combined net profit", money(all.net), "Sales less cost of goods and expenses", "◒")}${metric("Businesses", state.businesses.length, "Independent business records", "⌂")}</div>
        <div class="table-panel"><div class="table-scroll"><table class="all-business-table"><thead><tr><th>Business</th><th>Total sales</th><th>Total expenses</th><th>Gross profit</th><th>Net profit</th><th>Cash balance</th><th>Payables</th><th>Products</th></tr></thead><tbody>${rows || ""}</tbody></table></div>${rows ? "" : emptyTable("No businesses registered yet.")}</div>
        <div class="notice notice-info">Consolidated figures are calculated for viewing only. No business records are merged or changed.</div>`;
      return;
    }
    const business = selectedBusiness();
    if (!business) return;
    const sum = totals(business);
    const inventory = inventoryMetrics(business);
    const trend = monthlyFinancials(business);
    const lowRows = inventory.low.slice(0, 5).map(product => `<div class="mini-row"><div><strong>${esc(product.name)}</strong><small>${number(product.currentStock)} ${esc(product.unit || "units")} remaining</small></div><span class="pill ${product.currentStock === 0 ? "bad" : "warn"}">${product.currentStock === 0 ? "Out of stock" : "Low stock"}</span></div>`).join("");
    const latestSales = activeSales(business).slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 5)
      .map(sale => `<div class="mini-row"><div><strong>${esc(sale.customerName || "Walk-in customer")}</strong><small>${esc(sale.date)} · ${esc(sale.code)}</small></div><strong>${money(sale.total)}</strong></div>`).join("");
    const maxSales = Math.max(1, ...trend.map(item => item.sales));
    const maxExpenses = Math.max(1, ...trend.map(item => item.expenses));
    const maxProfit = Math.max(1, ...trend.map(item => Math.abs(item.profit)));
    const maxCash = Math.max(1, ...trend.flatMap(item => [item.cashIn, item.cashOut]));
    const salesBars = trend.map(item => `<div class="chart-column"><div class="chart-bar" title="${esc(item.label)} sales: ${esc(money(item.sales))}" style="height:${Math.max(3, item.sales / maxSales * 145)}px"></div><span class="chart-label">${esc(item.label)}</span></div>`).join("");
    const expenseBars = trend.map(item => `<div class="chart-column"><div class="chart-bar expense-bar" title="${esc(item.label)} expenses: ${esc(money(item.expenses))}" style="height:${Math.max(3, item.expenses / maxExpenses * 145)}px"></div><span class="chart-label">${esc(item.label)}</span></div>`).join("");
    const profitBars = trend.map(item => `<div class="chart-column"><div class="chart-bar ${item.profit < 0 ? "negative-bar" : ""}" title="${esc(item.label)} net profit: ${esc(money(item.profit))}" style="height:${Math.max(3, Math.abs(item.profit) / maxProfit * 145)}px"></div><span class="chart-label">${esc(item.label)}</span></div>`).join("");
    const cashBars = trend.map(item => `<div class="chart-column"><div class="chart-pair"><div class="chart-bar" title="${esc(item.label)} cash in: ${esc(money(item.cashIn))}" style="height:${Math.max(3, item.cashIn / maxCash * 145)}px"></div><div class="chart-bar expense-bar" title="${esc(item.label)} cash out: ${esc(money(item.cashOut))}" style="height:${Math.max(3, item.cashOut / maxCash * 145)}px"></div></div><span class="chart-label">${esc(item.label)}</span></div>`).join("");
    const bestSelling = new Map();
    for (const sale of activeSales(business)) {
      for (const line of sale.lines) {
        const current = bestSelling.get(line.productId) || { name: line.name, quantity: 0, sales: 0 };
        current.quantity += line.quantity;
        current.sales += line.quantity * line.unitPrice;
        bestSelling.set(line.productId, current);
      }
    }
    const bestSellerRows = [...bestSelling.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5)
      .map(item => `<div class="mini-row"><div><strong>${esc(item.name)}</strong><small>${number(item.quantity)} units sold</small></div><strong>${money(item.sales)}</strong></div>`).join("");
    root.innerHTML = `
      <div class="section-heading"><div><h2>${esc(business.name)} at a glance</h2><p>${esc(business.type || "Business")} · Financial overview</p></div><button class="button button-primary" data-action="add-sale">＋ Record sale</button></div>
      <div class="grid metric-grid">
        ${metric("Total sales", money(sum.salesTotal), `${sum.transactions} completed transaction${sum.transactions === 1 ? "" : "s"}`, "↗")}
        ${metric("Total expenses", money(sum.expenseTotal), "Recorded expenses, paid and unpaid", "↘")}
        ${metric("Gross profit", money(sum.gross), "Net sales less cost of goods sold", "◒")}
        ${metric("Net profit", money(sum.net), "Gross profit less operating expenses", "◇")}
        ${metric("Cash balance", money(cashBalance(business)), `Opening balance ${money(business.openingCash || 0)}`, "₱")}
        ${metric("Total products", number(inventory.products), `${number(inventory.units)} items in stock`, "▦")}
        ${metric("Low stock", number(inventory.low.length), "At or below minimum stock level", "!")}
        ${metric("Supplier payables", money(openPayables(business)), "Outstanding balance", "◎")}
      </div>
      <div class="grid dashboard-grid">
        <section class="panel"><div class="panel-title"><h3>Sales trend</h3><span>Last 6 months</span></div><div class="bar-chart">${salesBars}</div><div class="chart-legend"><span class="legend-dot"></span>Completed sales</div></section>
        <section class="panel"><div class="panel-title"><h3>Needs attention</h3><span>${inventory.low.length} item${inventory.low.length === 1 ? "" : "s"}</span></div><div class="mini-list">${lowRows || `<div class="muted" style="font-size:11px">No low-stock products. Nice work!</div>`}</div><div style="margin-top:17px"><button class="button-link" data-view-link="products">View inventory →</button></div></section>
        <section class="panel"><div class="panel-title"><h3>Recent sales</h3><button class="button-link" data-view-link="sales">View all →</button></div><div class="mini-list">${latestSales || `<div class="muted" style="font-size:11px">No sales recorded yet.</div>`}</div></section>
        <section class="panel"><div class="panel-title"><h3>Inventory value</h3><span>At current purchase cost</span></div><div class="metric-value">${money(inventory.value)}</div><div class="metric-foot">Value of ${number(inventory.units)} available items</div><div style="margin-top:15px"><button class="button button-quiet button-small" data-view-link="reports">Open financial reports</button></div></section>
        <section class="panel"><div class="panel-title"><h3>Expense trend</h3><span>Last 6 months</span></div><div class="bar-chart">${expenseBars}</div><div class="chart-legend"><span class="legend-dot expense-dot"></span>Expenses</div></section>
        <section class="panel"><div class="panel-title"><h3>Net profit trend</h3><span>Last 6 months</span></div><div class="bar-chart">${profitBars}</div><div class="chart-legend"><span class="legend-dot"></span>Positive <span class="legend-dot negative-dot"></span>Negative</div></section>
        <section class="panel"><div class="panel-title"><h3>Cash flow</h3><span>Last 6 months</span></div><div class="bar-chart">${cashBars}</div><div class="chart-legend"><span class="legend-dot"></span>Cash in <span class="legend-dot expense-dot"></span>Cash out</div></section>
        <section class="panel"><div class="panel-title"><h3>Best-selling products</h3><button class="button-link" data-view-link="sales">Sales history →</button></div><div class="mini-list">${bestSellerRows || `<div class="muted" style="font-size:11px">Best sellers appear after completing sales.</div>`}</div></section>
      </div>`;
  }

  function monthlyFinancials(business) {
    const now = new Date();
    const result = [];
    for (let offset = 5; offset >= 0; offset--) {
      const month = new Date(now.getFullYear(), now.getMonth() - offset, 1);
      const prefix = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
      const sales = activeSales(business).filter(sale => sale.date.startsWith(prefix));
      const expenses = filteredRecords(business, "expenses").filter(expense => expense.date.startsWith(prefix));
      const cash = filteredRecords(business, "cashTransactions").filter(transaction => transaction.date.startsWith(prefix));
      const revenue = sales.reduce((sum, sale) => sum + sale.total, 0);
      const cogs = sales.reduce((sum, sale) => sum + sale.lines.reduce((lineSum, line) => lineSum + line.quantity * line.unitCost, 0), 0);
      result.push({
        label: new Intl.DateTimeFormat("en", { month: "short" }).format(month),
        sales: revenue,
        expenses: expenses.reduce((sum, expense) => sum + expense.amount, 0),
        profit: revenue - cogs - expenses.reduce((sum, expense) => sum + expense.amount, 0),
        cashIn: cash.filter(transaction => transaction.type === "in").reduce((sum, transaction) => sum + transaction.amount, 0),
        cashOut: cash.filter(transaction => transaction.type === "out").reduce((sum, transaction) => sum + transaction.amount, 0)
      });
    }
    return result;
  }

  function renderEarnings() {
    const business = selectedBusiness();
    const today = new Date();
    const start = earningsStart || `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
    const end = earningsEnd || isoDate();
    const summary = totals(business, start, end);
    const margin = summary.salesTotal ? (summary.net / summary.salesTotal) * 100 : 0;
    root.innerHTML = `<div class="section-heading"><div><h2>Business earnings</h2><p>Net earnings are sales less cost of goods sold and recorded operating expenses. Investor principal is excluded.</p></div></div>
      <div class="toolbar"><div class="report-filters"><div class="form-field"><label for="earnings-start">From</label><input class="field-control" id="earnings-start" type="date" value="${esc(start)}"></div><div class="form-field"><label for="earnings-end">To</label><input class="field-control" id="earnings-end" type="date" value="${esc(end)}"></div><button class="button button-primary" data-action="apply-earnings">Show period</button><button class="button button-quiet" data-action="earnings-month">This month</button><button class="button button-quiet" data-action="earnings-previous">Previous month</button></div></div>
      <div class="grid metric-grid">${metric("Net sales", money(summary.salesTotal), `${summary.transactions} completed sales`, "↗")}${metric("Cost of goods sold", money(summary.cogs), "Historical sale costs", "▦")}${metric("Gross earnings", money(summary.gross), "Net sales less cost of goods", "◒")}${metric("Operating expenses", money(summary.expenseTotal), "Recorded expense entries", "↘")}${metric("Net earnings", money(summary.net), "Gross earnings less expenses", "◇")}${metric("Profit margin", `${margin.toFixed(1)}%`, "Net earnings ÷ net sales", "％")}</div>
      <div class="notice notice-info">Period: ${esc(start)} to ${esc(end)}. Unpaid expense records are included in profit; only actual transactions affect cash.</div>`;
  }

  function renderProducts() {
    const business = selectedBusiness();
    const products = filteredRecords(business, "products");
    const categories = [...new Set(products.map(product => product.category).filter(Boolean))].sort();
    const filtered = products.filter(product => (!productSearch || `${product.name} ${product.description} ${product.id}`.toLowerCase().includes(productSearch.toLowerCase()))
      && (!productCategory || product.category === productCategory));
    const inv = inventoryMetrics(business);
    const rows = filtered.map(product => {
      const margin = product.sellingPrice ? ((product.sellingPrice - product.purchaseCost) / product.sellingPrice) * 100 : 0;
      const low = product.currentStock <= product.minimumStock;
      return `<tr class="${low ? "low-stock-row" : ""}"><td><strong>${esc(product.name)}</strong><div class="muted">${esc(product.description || product.sku || product.id)}</div></td><td>${esc(product.category || "Uncategorized")}</td><td>${money(product.purchaseCost)}</td><td>${money(product.sellingPrice)}<div class="muted">${margin.toFixed(1)}% margin</div></td><td><strong>${number(product.currentStock)}</strong> ${esc(product.unit || "units")}</td><td><span class="pill ${low ? "warn" : "good"}">${low ? "Low" : "In stock"}</span></td><td><div class="table-actions"><button class="button button-quiet button-small" data-action="edit-product" data-id="${esc(product.id)}">Edit</button><button class="button button-quiet button-small" data-action="adjust-stock" data-id="${esc(product.id)}">Stock</button><button class="button button-danger button-small" data-action="delete-product" data-id="${esc(product.id)}">Delete</button></div></td></tr>`;
    }).join("");
    root.innerHTML = `
      <div class="grid metric-grid">${metric("Total products", inv.products, "In this business", "▦")}${metric("Items in stock", number(inv.units), "Across all products", "▤")}${metric("Low-stock products", inv.low.length, "At or below minimum level", "!")}${metric("Inventory cost value", money(inv.value), "Current stock × purchase cost", "₱")}</div>
      <div class="section-heading"><div><h2>Product catalog</h2><p>Costs, prices, and stock are separate for each business.</p></div><button class="button button-primary" data-action="add-product">＋ Add product</button></div>
      <div class="toolbar"><input class="field-control search-control" id="product-search" placeholder="Search products..." value="${esc(productSearch)}"><select class="field-control" id="category-filter"><option value="">All categories</option>${categories.map(category => `<option ${category === productCategory ? "selected" : ""} value="${esc(category)}">${esc(category)}</option>`).join("")}</select><button class="button button-quiet" data-view-link="categories">Manage categories</button></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Product</th><th>Category</th><th>Purchase cost</th><th>Selling price</th><th>Current stock</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No products found", "Add products to start tracking stock and inventory value.")}</div>`;
  }

  function productModal(product = null) {
    const business = selectedBusiness();
    const editing = Boolean(product);
    if (editing) asBusinessRecord(business, product);
    const categories = business.categoryRecords.filter(category => !category.archived || category.name === product?.category);
    showModal(editing ? "Edit product" : "Add product", `
      <form id="product-form"><div class="form-grid">
        ${field("Product name", "name", product?.name || "", "text", true)}
        <div class="form-field"><label for="product-category">Category</label><input id="product-category" name="category" list="category-options" value="${esc(product?.category || "")}" placeholder="Search or choose a category"><datalist id="category-options">${categories.map(item => `<option value="${esc(item.name)}">`).join("")}</datalist><small class="muted">Choose a suggestion or enter a new category name.</small></div>
        ${field("Purchase cost (₱)", "purchaseCost", product?.purchaseCost ?? "", "number", true, 'min="0" step="0.01"')}
        ${field("Selling price (₱)", "sellingPrice", product?.sellingPrice ?? "", "number", true, 'min="0" step="0.01"')}
        ${field(editing ? "Current stock" : "Initial stock", "stock", product?.currentStock ?? 0, "number", true, 'min="0" step="0.01"')}
        ${field("Minimum stock level", "minimumStock", product?.minimumStock ?? 0, "number", true, 'min="0" step="0.01"')}
        ${field("Unit of measurement", "unit", product?.unit || "pcs", "text", true)}
        ${field("SKU (optional)", "sku", product?.sku || "", "text")}
        <div class="form-field full"><label for="product-description">Description</label><textarea id="product-description" name="description">${esc(product?.description || "")}</textarea></div>
        ${business.settings.customFields.map(customField => `<div class="form-field"><label for="custom-${esc(customField.id)}">${esc(customField.name)}</label><input id="custom-${esc(customField.id)}" name="custom:${esc(customField.id)}" value="${esc(product?.customFields?.[customField.id] || "")}"></div>`).join("")}
      </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save changes" : "Add product"}</button></div></form>`, false);
    $("#product-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const name = data.name.trim();
      const purchaseCost = Number(data.purchaseCost), sellingPrice = Number(data.sellingPrice), stock = Number(data.stock);
      const minimumStock = Number(data.minimumStock);
      if (!name || ![purchaseCost, sellingPrice, stock, minimumStock].every(Number.isFinite) || [purchaseCost, sellingPrice, stock, minimumStock].some(value => value < 0)) {
        toast("Enter a product name and valid non-negative amounts.", true); return;
      }
      const sku = data.sku.trim();
      let categoryName = data.category.trim();
      if (sku && filteredRecords(business, "products").some(item => item.id !== product?.id && item.sku && item.sku.toLowerCase() === sku.toLowerCase())) {
        toast("That SKU is already used by another product in this business.", true); return;
      }
      if (filteredRecords(business, "products").some(item => item.id !== product?.id && item.name.toLowerCase() === name.toLowerCase() && (item.category || "").toLowerCase() === data.category.trim().toLowerCase())) {
        toast("A product with this name and category already exists in this business.", true); return;
      }
      const existingCategory = business.categoryRecords.find(item => item.name.toLowerCase() === categoryName.toLowerCase());
      if (existingCategory?.archived && existingCategory.name !== product?.category) return toast("Archived categories cannot be assigned to new products. Restore the category first.", true);
      if (existingCategory) categoryName = existingCategory.name;
      if (categoryName && !existingCategory) {
        business.categoryRecords.push({ id: id("cat"), businessId: business.id, name: categoryName, archived: false });
        business.categories.push(categoryName);
      }
      const previousStock = product?.currentStock ?? 0;
      const customFields = {
        ...(product?.customFields || {}),
        ...Object.fromEntries([...new FormData(event.currentTarget).entries()].filter(([key]) => key.startsWith("custom:")).map(([key, value]) => [key.slice(7), String(value).trim()]))
      };
      const record = {
        ...(product || {}), id: product?.id || id("prd"), businessId: business.id, name,
        category: categoryName, description: data.description.trim(), sku,
        purchaseCost, sellingPrice, currentStock: stock, minimumStock, unit: data.unit.trim() || "pcs",
        customFields,
        createdAt: product?.createdAt || new Date().toISOString()
      };
      if (product) {
        asBusinessRecord(business, product);
        if (product.purchaseCost !== purchaseCost) business.productCostHistory.push({ id: id("cost"), businessId: business.id, productId: product.id, date: isoDate(), previousCost: product.purchaseCost, purchaseCost, sourceId: product.id });
      }
      if (product) business.products = business.products.map(item => item.id === product.id ? record : item);
      else {
        business.products.push(record);
        business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: record.id, type: "opening", quantity: stock, date: isoDate(), note: "Initial stock" });
      }
      if (product && stock !== previousStock) business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: record.id, type: "adjustment", quantity: stock - previousStock, date: isoDate(), note: "Stock updated while editing product" });
      if (saveState()) { closeModal(); render(); toast(product ? "Product updated." : "Product added."); }
    });
  }

  function adjustStockModal(product) {
    const business = selectedBusiness();
    asBusinessRecord(business, product);
    showModal("Adjust stock", `<form id="stock-form"><p class="muted" style="font-size:11px;margin-bottom:15px">${esc(product.name)} · Current stock: <strong>${number(product.currentStock)} ${esc(product.unit)}</strong></p><div class="form-grid">
      <div class="form-field"><label for="adjustment-type">Adjustment</label><select id="adjustment-type" name="type"><option value="in">Stock in</option><option value="out">Stock out</option><option value="set">Set exact quantity</option></select></div>
      ${field("Quantity", "quantity", "", "number", true, 'min="0.01" step="0.01"')}
      ${field("Date", "date", isoDate(), "date", true)}
      ${field("Note", "note", "", "text")}
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">Update stock</button></div></form>`, false);
    $("#stock-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const quantity = Number(data.quantity);
      if (!isValidDate(data.date) || !Number.isFinite(quantity) || quantity <= 0) return toast("Enter a valid date and quantity greater than zero.", true);
      const next = data.type === "in" ? product.currentStock + quantity : data.type === "out" ? product.currentStock - quantity : quantity;
      if (next < 0) return toast("Stock cannot become negative.", true);
      const previousStock = product.currentStock;
      product.currentStock = next;
      business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: product.id, type: data.type, quantity: next - previousStock, date: data.date, note: data.note.trim() || "Manual adjustment" });
      if (saveState()) { closeModal(); render(); toast("Stock updated."); }
    });
  }

  function renderSales() {
    const business = selectedBusiness();
    const sales = filteredRecords(business, "sales").slice().sort((a, b) => b.date.localeCompare(a.date));
    const filtered = sales.filter(sale => !salesSearch || `${sale.code} ${sale.customerName} ${sale.paymentMethod}`.toLowerCase().includes(salesSearch.toLowerCase()));
    const today = isoDate();
    const sum = totals(business, today, today);
    const week = totals(business, startOfWeek(), today);
    const monthStart = `${today.slice(0, 7)}-01`;
    const month = totals(business, monthStart, today);
    const rows = filtered.map(sale => `<tr><td><strong>${esc(sale.code)}</strong><div class="muted">${esc(sale.date)}</div></td><td>${esc(sale.customerName || "Walk-in customer")}</td><td>${sale.lines.map(line => `${esc(line.name)} × ${number(line.quantity)}`).join("<br>")}</td><td>${money(sale.total)}</td><td>${esc(sale.paymentMethod)}</td><td><span class="pill ${sale.status === "completed" ? "good" : "bad"}">${sale.status === "completed" ? "Completed" : "Voided"}</span></td><td><div class="table-actions">${sale.status === "completed" ? `<button class="button button-quiet button-small" data-action="print-sale" data-id="${esc(sale.id)}">Receipt</button><button class="button button-quiet button-small" data-action="edit-sale" data-id="${esc(sale.id)}">Edit</button><button class="button button-danger button-small" data-action="void-sale" data-id="${esc(sale.id)}">Void</button>` : ""}</div></td></tr>`).join("");
    root.innerHTML = `
      <div class="grid metric-grid">${metric("Sales today", money(sum.salesTotal), "Completed sales", "↗")}${metric("This week", money(week.salesTotal), "Since Monday", "▤")}${metric("This month", money(month.salesTotal), "Month to date", "◒")}${metric("Transactions", sales.filter(sale => sale.status === "completed").length, "All-time completed sales", "№")}</div>
      <div class="section-heading"><div><h2>Sales history</h2><p>Sale prices and costs are captured at the time of sale.</p></div><button class="button button-primary" data-action="add-sale">＋ Record sale</button></div>
      <div class="toolbar"><input class="field-control search-control" id="sales-search" placeholder="Search transactions..." value="${esc(salesSearch)}"></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Transaction</th><th>Customer</th><th>Items</th><th>Total</th><th>Payment</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No sales found", "Record a sale to update inventory and sales totals.")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Customers</h2><p>Customer details stay within this business.</p></div><button class="button button-quiet" data-action="add-customer">＋ Add customer</button></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Name</th><th>Contact</th><th>Address</th><th>Transactions</th><th>Actions</th></tr></thead><tbody>${business.customers.map(customer => {
        const saleCount = filteredRecords(business, "sales").filter(sale => sale.customerId === customer.id || sale.customerName?.toLowerCase() === customer.name.toLowerCase()).length;
        return `<tr><td><strong>${esc(customer.name)}</strong></td><td>${esc(customer.contact || "—")}</td><td>${esc(customer.address || "—")}</td><td>${saleCount}</td><td><div class="table-actions"><button class="button button-quiet button-small" data-action="edit-customer" data-id="${esc(customer.id)}">Edit</button><button class="button button-danger button-small" data-action="delete-customer" data-id="${esc(customer.id)}">Delete</button></div></td></tr>`;
      }).join("")}</tbody></table></div>${business.customers.length ? "" : emptyTable("No customers saved yet", "Customer names entered during sales are saved automatically.")}</div>`;
  }

  function saleModal(existingSale = null) {
    const business = selectedBusiness();
    const products = filteredRecords(business, "products");
    const paymentMethods = [...new Set([...business.settings.paymentMethods, existingSale?.paymentMethod].filter(Boolean))];
    if (!products.length) return toast("Add a product before recording a sale.", true);
    if (existingSale) {
      asBusinessRecord(business, existingSale);
      if (existingSale.status !== "completed") return toast("Only completed sales can be edited.", true);
      if (existingSale.lines.some(line => !products.some(product => product.id === line.productId))) return toast("A product from this sale is no longer available. Restore it before editing this sale.", true);
    }
    const editing = Boolean(existingSale);
    showModal(editing ? "Edit sale" : "Record a sale", `<form id="sale-form"><div class="form-grid">
      ${field("Transaction date", "date", existingSale?.date || isoDate(), "date", true)}
      <div class="form-field"><label for="sale-customer">Customer (optional)</label><input id="sale-customer" name="customerName" list="customer-options" placeholder="Walk-in customer" value="${esc(existingSale?.customerName || "")}"><datalist id="customer-options">${business.customers.map(customer => `<option value="${esc(customer.name)}">`).join("")}</datalist></div>
      <div class="form-field full"><label>Items</label><div class="table-scroll"><table class="sale-lines"><thead><tr><th>Product</th><th>Qty</th><th>Price (₱)</th><th>Subtotal</th><th></th></tr></thead><tbody id="sale-lines"></tbody></table></div><button type="button" class="button-link" data-action="add-sale-line">＋ Add another product</button></div>
      ${field("Discount (₱)", "discount", existingSale?.discount ?? "0", "number", false, 'min="0" step="0.01"')}
      <div class="form-field"><label for="sale-payment">Payment method</label><select id="sale-payment" name="paymentMethod">${paymentMethods.map(method => `<option ${existingSale?.paymentMethod === method ? "selected" : ""}>${esc(method)}</option>`).join("")}</select></div>
      ${field("Amount received (₱)", "amountReceived", existingSale?.amountReceived ?? "", "number", true, 'min="0" step="0.01"')}
      <div class="form-field"><label>Change</label><input id="sale-change" value="${money(0)}" readonly></div>
    </div><div id="sale-total-box" class="sale-total-box"></div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save sale changes" : "Complete sale"}</button></div></form>`, true);
    const lineRoot = $("#sale-lines");
    const addLine = (productId = "", quantity = 1, unitPrice = null) => {
      const row = document.createElement("tr");
      const options = products.map(product => `<option value="${esc(product.id)}" ${product.id === productId ? "selected" : ""}>${esc(product.name)} · ${number(product.currentStock)} ${esc(product.unit)}</option>`).join("");
      row.innerHTML = `<td><select class="field-control line-product"><option value="">Select product</option>${options}</select></td><td><input class="field-control line-quantity" type="number" min="0.01" step="0.01" value="${quantity}"></td><td><input class="field-control line-price" type="number" min="0" step="0.01" value="0"></td><td class="line-subtotal">${money(0)}</td><td><button type="button" class="button button-danger button-small remove-line">×</button></td>`;
      lineRoot.append(row);
      const productSelect = $(".line-product", row);
      productSelect.addEventListener("change", () => { const selected = products.find(product => product.id === productSelect.value); $(".line-price", row).value = selected ? selected.sellingPrice : 0; updateSaleTotals(); });
      $(".line-quantity", row).addEventListener("input", updateSaleTotals);
      $(".line-price", row).addEventListener("input", updateSaleTotals);
      $(".remove-line", row).addEventListener("click", () => { row.remove(); updateSaleTotals(); });
      if (productId) { const selected = products.find(product => product.id === productId); $(".line-price", row).value = unitPrice ?? selected?.sellingPrice ?? 0; }
      updateSaleTotals();
    };
    function updateSaleTotals() {
      let subtotal = 0;
      $$("#sale-lines tr").forEach(row => {
        const amount = Math.max(0, Number($(".line-quantity", row).value) || 0) * Math.max(0, Number($(".line-price", row).value) || 0);
        subtotal += amount;
        $(".line-subtotal", row).textContent = money(amount);
      });
      const discount = Math.max(0, Number($("#sale-form [name=discount]").value) || 0);
      const total = Math.max(0, subtotal - discount);
      const received = Math.max(0, Number($("#sale-form [name=amountReceived]").value) || 0);
      $("#sale-total-box").innerHTML = `<div class="sale-total-row"><span>Subtotal</span><strong>${money(subtotal)}</strong></div><div class="sale-total-row"><span>Discount</span><strong>− ${money(discount)}</strong></div><div class="sale-total-row total"><span>Total amount</span><strong>${money(total)}</strong></div>`;
      $("#sale-change").value = money(Math.max(0, received - total));
    }
    if (existingSale) existingSale.lines.forEach(line => addLine(line.productId, line.quantity, line.unitPrice));
    else addLine();
    $("#sale-form [name=discount]").addEventListener("input", updateSaleTotals);
    $("#sale-form [name=amountReceived]").addEventListener("input", updateSaleTotals);
    $("#sale-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const form = event.currentTarget;
      const lines = $$("#sale-lines tr").map(row => {
        const product = products.find(item => item.id === $(".line-product", row).value);
        return product ? { product, quantity: Number($(".line-quantity", row).value), unitPrice: Number($(".line-price", row).value) } : null;
      });
      if (!lines.length || lines.some(line => !line || !Number.isFinite(line.quantity) || line.quantity <= 0 || !Number.isFinite(line.unitPrice) || line.unitPrice < 0)) {
        toast("Select products and enter valid quantities and prices.", true); return;
      }
      for (const line of lines) {
        asBusinessRecord(business, line.product);
      }
      const oldQuantities = new Map();
      if (existingSale) {
        for (const line of existingSale.lines) oldQuantities.set(line.productId, (oldQuantities.get(line.productId) || 0) + line.quantity);
      }
      const requestedQuantities = new Map();
      for (const line of lines) requestedQuantities.set(line.product.id, (requestedQuantities.get(line.product.id) || 0) + line.quantity);
      for (const line of lines) {
        const available = line.product.currentStock + (oldQuantities.get(line.product.id) || 0);
        if ((requestedQuantities.get(line.product.id) || 0) > available) {
          toast(`Not enough stock for ${line.product.name}. Available after restoring this sale: ${number(available)}.`, true); return;
        }
      }
      const subtotal = lines.reduce((sum, line) => sum + line.quantity * line.unitPrice, 0);
      const discount = Number(form.elements.discount.value) || 0;
      const total = subtotal - discount;
      const amountReceived = Number(form.elements.amountReceived.value);
      if (discount < 0 || discount > subtotal || !Number.isFinite(amountReceived) || amountReceived < total) {
        toast(discount > subtotal ? "Discount cannot exceed the subtotal." : "Amount received must cover the sale total.", true); return;
      }
      const customerName = form.elements.customerName.value.trim();
      const updatedSale = {
        id: existingSale?.id || id("sale"), code: existingSale?.code || `S-${Date.now().toString().slice(-8)}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`, businessId: business.id,
        date: form.elements.date.value, customerName, paymentMethod: form.elements.paymentMethod.value,
        status: "completed", subtotal, discount, total, amountReceived, change: amountReceived - total,
        lines: lines.map(line => ({
          productId: line.product.id, name: line.product.name, quantity: line.quantity, unitPrice: line.unitPrice,
          unitCost: existingSale?.lines.find(oldLine => oldLine.productId === line.product.id)?.unitCost ?? line.product.purchaseCost
        })),
        createdAt: existingSale?.createdAt || new Date().toISOString()
      };
      if (!isValidDate(updatedSale.date)) return toast("Enter a valid transaction date.", true);
      let customer = customerName ? business.customers.find(item => item.name.toLowerCase() === customerName.toLowerCase()) : null;
      if (customerName && !customer) {
        customer = { id: id("cus"), businessId: business.id, name: customerName, contact: "", address: "", createdAt: new Date().toISOString() };
        business.customers.push(customer);
      }
      updatedSale.customerId = customer?.id || null;
      const productIds = new Set([...oldQuantities.keys(), ...requestedQuantities.keys()]);
      for (const productId of productIds) {
        const product = products.find(item => item.id === productId);
        const quantityChange = (oldQuantities.get(productId) || 0) - (requestedQuantities.get(productId) || 0);
        product.currentStock += quantityChange;
        business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId, type: editing ? "sale-edit" : "sale", quantity: quantityChange, date: updatedSale.date, note: updatedSale.code });
      }
      if (editing) business.sales = business.sales.map(item => item.id === updatedSale.id ? updatedSale : item);
      else business.sales.push(updatedSale);
      if (editing) removeLinkedCash(business, "sale", updatedSale.id);
      if (updatedSale.paymentMethod === "Cash" && updatedSale.total > 0) {
        business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: updatedSale.date, description: `Cash sale ${updatedSale.code}`, type: "in", amount: updatedSale.total, origin: "sale", sourceId: updatedSale.id });
      }
      if (saveState()) { closeModal(); render(); toast(editing ? "Sale updated; stock and linked cash were adjusted." : "Sale completed and stock updated."); }
    });
  }

  function voidSale(sale) {
    const business = selectedBusiness();
    asBusinessRecord(business, sale);
    if (sale.status !== "completed") return;
    if (!confirm(`Void sale ${sale.code}? This restores the sold stock and reverses its linked cash entry.`)) return;
    for (const line of sale.lines) {
      const product = business.products.find(item => item.id === line.productId);
      if (product && product.businessId === business.id) {
        product.currentStock += line.quantity;
        business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: product.id, type: "sale-void", quantity: line.quantity, date: isoDate(), note: sale.code });
      }
    }
    sale.status = "voided";
    sale.voidedAt = new Date().toISOString();
    business.cashTransactions = business.cashTransactions.filter(transaction => !(transaction.origin === "sale" && transaction.sourceId === sale.id));
    if (saveState()) { render(); toast("Sale voided and stock restored."); }
  }

  function renderExpenses() {
    const business = selectedBusiness();
    const expenses = filteredRecords(business, "expenses").slice().sort((a, b) => b.date.localeCompare(a.date));
    const filtered = expenses.filter(expense => !expenseSearch || `${expense.description} ${expense.category} ${expense.paidTo || ""}`.toLowerCase().includes(expenseSearch.toLowerCase()));
    const rows = filtered.map(expense => `<tr><td>${esc(expense.date)}</td><td><strong>${esc(expense.description)}</strong><div class="muted">${esc(expense.category)}</div></td><td>${esc(expense.paidTo || "—")}</td><td>${money(expense.amount)}</td><td>${esc(expense.paymentMethod)}</td><td><span class="pill ${expense.status === "Paid" ? "good" : "warn"}">${esc(expense.status)}</span></td><td><div class="table-actions"><button class="button button-quiet button-small" data-action="edit-expense" data-id="${esc(expense.id)}">Edit</button><button class="button button-danger button-small" data-action="delete-expense" data-id="${esc(expense.id)}">Delete</button></div></td></tr>`).join("");
    const sum = expenses.reduce((total, expense) => total + expense.amount, 0);
    const unpaid = expenses.filter(expense => expense.status !== "Paid").reduce((total, expense) => total + expense.amount, 0);
    root.innerHTML = `<div class="grid metric-grid">${metric("Total expenses", money(sum), "All recorded expenses", "↘")}${metric("Paid expenses", money(sum - unpaid), "Actual payment recorded", "₱")}${metric("Unpaid expenses", money(unpaid), "No cash deduction until paid", "◷")}${metric("Expense records", expenses.length, "In this business", "▤")}</div>
      <div class="section-heading"><div><h2>Expense records</h2><p>Unpaid expenses affect profit but do not reduce cash.</p></div><button class="button button-primary" data-action="add-expense">＋ Add expense</button></div>
      <div class="toolbar"><input class="field-control search-control" id="expense-search" placeholder="Search expenses..." value="${esc(expenseSearch)}"></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th><th>Expense</th><th>Paid to</th><th>Amount</th><th>Payment method</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No expenses found")}</div>`;
  }

  function expenseModal(expense = null) {
    const business = selectedBusiness();
    const paymentMethods = [...new Set([...business.settings.paymentMethods, expense?.paymentMethod].filter(Boolean))];
    if (expense) asBusinessRecord(business, expense);
    const editing = Boolean(expense);
    showModal(editing ? "Edit expense" : "Add expense", `<form id="expense-form"><div class="form-grid">
      ${field("Expense date", "date", expense?.date || isoDate(), "date", true)}
      <div class="form-field"><label for="expense-category">Category</label><select id="expense-category" name="category">${[...new Set([...business.settings.expenseCategories, expense?.category].filter(Boolean))].map(category => `<option ${expense?.category === category ? "selected" : ""}>${esc(category)}</option>`).join("")}</select></div>
      ${field("Description", "description", expense?.description || "", "text", true)}
      ${field("Amount (₱)", "amount", expense?.amount ?? "", "number", true, 'min="0.01" step="0.01"')}
      <div class="form-field"><label for="expense-method">Payment method</label><select id="expense-method" name="paymentMethod">${paymentMethods.map(method => `<option ${expense?.paymentMethod === method ? "selected" : ""}>${esc(method)}</option>`).join("")}</select></div>
      <div class="form-field"><label for="expense-status">Payment status</label><select id="expense-status" name="status"><option ${expense?.status === "Paid" ? "selected" : ""}>Paid</option><option ${expense?.status === "Unpaid" ? "selected" : ""}>Unpaid</option></select></div>
      ${field("Due date (optional)", "dueDate", expense?.dueDate || "", "date")}
      ${field("Paid to (optional)", "paidTo", expense?.paidTo || "", "text")}
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save expense" : "Add expense"}</button></div></form>`, false);
    $("#expense-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const amount = Number(data.amount);
      if (!data.description.trim() || !isValidDate(data.date) || (data.dueDate && !isValidDate(data.dueDate)) || !Number.isFinite(amount) || amount <= 0) return toast("Enter a description, valid date, and amount greater than zero.", true);
      const record = { ...(expense || {}), id: expense?.id || id("exp"), businessId: business.id, date: data.date, dueDate: data.dueDate, category: data.category, description: data.description.trim(), amount, paymentMethod: data.paymentMethod, status: data.status, paidTo: data.paidTo.trim() };
      if (expense) {
        asBusinessRecord(business, expense);
        removeLinkedCash(business, "expense", expense.id);
        business.expenses = business.expenses.map(item => item.id === expense.id ? record : item);
      } else business.expenses.push(record);
      syncExpenseCash(business, record);
      if (saveState()) { closeModal(); render(); toast(editing ? "Expense updated." : "Expense added."); }
    });
  }

  function syncExpenseCash(business, expense) {
    removeLinkedCash(business, "expense", expense.id);
    if (expense.status === "Paid" && expense.paymentMethod === "Cash") {
      business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: expense.date, description: `Expense: ${expense.description}`, type: "out", amount: expense.amount, origin: "expense", sourceId: expense.id });
    }
  }

  function removeLinkedCash(business, origin, sourceId) {
    business.cashTransactions = business.cashTransactions.filter(transaction => !(transaction.origin === origin && transaction.sourceId === sourceId));
  }

  function renderPayables() {
    const business = selectedBusiness();
    const suppliers = filteredRecords(business, "suppliers");
    const payables = filteredRecords(business, "payables").slice().sort((a, b) => b.invoiceDate.localeCompare(a.invoiceDate));
    const outstanding = openPayables(business);
    const overdue = payables.filter(payable => payable.dueDate && payable.dueDate < isoDate() && payable.totalAmount > payable.amountPaid);
    const rows = payables.map(payable => {
      const supplier = suppliers.find(item => item.id === payable.supplierId);
      const balance = payable.totalAmount - payable.amountPaid;
      const isOverdue = balance > 0 && payable.dueDate && payable.dueDate < isoDate();
      return `<tr><td><strong>${esc(payable.invoiceNumber || "No invoice")}</strong><div class="muted">${esc(payable.invoiceDate)}</div></td><td>${esc(supplier?.name || "Supplier removed")}</td><td>${esc(payable.description)}</td><td>${payable.dueDate ? esc(payable.dueDate) : "—"}${isOverdue ? `<div><span class="pill bad">Overdue</span></div>` : ""}</td><td>${money(payable.totalAmount)}</td><td>${money(balance)}</td><td><div class="table-actions">${balance > 0 ? `<button class="button button-primary button-small" data-action="pay-payable" data-id="${esc(payable.id)}">Record payment</button>` : `<span class="pill good">Paid</span>`}<button class="button button-quiet button-small" data-action="view-payments" data-id="${esc(payable.id)}">Payments &amp; receipts</button><button class="button button-quiet button-small" data-action="edit-payable" data-id="${esc(payable.id)}">Edit</button><button class="button button-danger button-small" data-action="delete-payable" data-id="${esc(payable.id)}">Delete</button></div></td></tr>`;
    }).join("");
    root.innerHTML = `<div class="grid metric-grid">${metric("Outstanding payables", money(outstanding), "Remaining supplier balances", "◎")}${metric("Overdue invoices", overdue.length, "Require attention", "!")}${metric("Suppliers", suppliers.length, "Registered for this business", "⌂")}${metric("Bills recorded", payables.length, "Credit purchases", "▤")}</div>
      <div class="section-heading"><div><h2>Supplier payables</h2><p>Every recorded payment creates a receipt; only Cash payments reduce this business's cash balance.</p></div><div class="table-actions"><button class="button button-quiet" data-action="add-supplier">＋ Supplier</button><button class="button button-primary" data-action="add-payable">＋ Record bill</button></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Invoice</th><th>Supplier</th><th>Purchase description</th><th>Due date</th><th>Total amount</th><th>Balance</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No supplier bills", "Add a supplier, then record a payable.")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Suppliers</h2><p>Contacts are stored separately for each business.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Supplier</th><th>Contact</th><th>Address</th><th>Open balance</th><th>Actions</th></tr></thead><tbody>${suppliers.map(supplier => `<tr><td><strong>${esc(supplier.name)}</strong></td><td>${esc(supplier.contact || "—")}</td><td>${esc(supplier.address || "—")}</td><td>${money(payables.filter(payable => payable.supplierId === supplier.id).reduce((sum, payable) => sum + Math.max(0, payable.totalAmount - payable.amountPaid), 0))}</td><td><div class="table-actions"><button class="button button-quiet button-small" data-action="edit-supplier" data-id="${esc(supplier.id)}">Edit</button><button class="button button-danger button-small" data-action="delete-supplier" data-id="${esc(supplier.id)}">Delete</button></div></td></tr>`).join("")}</tbody></table></div>${suppliers.length ? "" : emptyTable("No suppliers registered")}</div>`;
  }

  function supplierModal(supplier = null) {
    const business = selectedBusiness();
    if (supplier) asBusinessRecord(business, supplier);
    const editing = Boolean(supplier);
    showModal(editing ? "Edit supplier" : "Add supplier", `<form id="supplier-form"><div class="form-grid">
      ${field("Supplier name", "name", supplier?.name || "", "text", true)}
      ${field("Contact number", "contact", supplier?.contact || "", "tel")}
      <div class="form-field full"><label for="supplier-address">Address</label><textarea id="supplier-address" name="address">${esc(supplier?.address || "")}</textarea></div>
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save supplier" : "Add supplier"}</button></div></form>`, false);
    $("#supplier-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const name = data.name.trim();
      if (!name) return toast("Supplier name is required.", true);
      if (filteredRecords(business, "suppliers").some(item => item.id !== supplier?.id && item.name.toLowerCase() === name.toLowerCase())) return toast("This supplier is already registered.", true);
      const record = { ...(supplier || {}), id: supplier?.id || id("sup"), businessId: business.id, name, contact: data.contact.trim(), address: data.address.trim() };
      if (supplier) business.suppliers = business.suppliers.map(item => item.id === supplier.id ? record : item);
      else business.suppliers.push(record);
      if (saveState()) { closeModal(); render(); toast(editing ? "Supplier updated." : "Supplier added."); }
    });
  }

  function customerModal(customer = null) {
    const business = selectedBusiness();
    if (customer) asBusinessRecord(business, customer);
    const editing = Boolean(customer);
    showModal(editing ? "Edit customer" : "Add customer", `<form id="customer-form"><div class="form-grid">
      ${field("Customer name", "name", customer?.name || "", "text", true)}
      ${field("Contact number", "contact", customer?.contact || "", "tel")}
      <div class="form-field full"><label for="customer-address">Address</label><textarea id="customer-address" name="address">${esc(customer?.address || "")}</textarea></div>
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save customer" : "Add customer"}</button></div></form>`, false);
    $("#customer-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const name = data.name.trim();
      if (!name) return toast("Customer name is required.", true);
      if (business.customers.some(item => item.id !== customer?.id && item.name.toLowerCase() === name.toLowerCase())) return toast("This customer is already registered.", true);
      const record = { ...(customer || {}), id: customer?.id || id("cus"), businessId: business.id, name, contact: data.contact.trim(), address: data.address.trim(), createdAt: customer?.createdAt || new Date().toISOString() };
      if (customer) business.customers = business.customers.map(item => item.id === customer.id ? record : item);
      else business.customers.push(record);
      if (saveState()) { closeModal(); render(); toast(editing ? "Customer updated." : "Customer added."); }
    });
  }

  function deleteCustomer(customer) {
    const business = selectedBusiness();
    asBusinessRecord(business, customer);
    const hasSales = filteredRecords(business, "sales").some(sale => sale.customerId === customer.id || sale.customerName?.toLowerCase() === customer.name.toLowerCase());
    if (hasSales) return toast("This customer appears in sales history. Keep the record for accurate transaction records.", true);
    if (!confirm(`Delete customer "${customer.name}"?`)) return;
    business.customers = business.customers.filter(item => item.id !== customer.id);
    if (saveState()) { render(); toast("Customer deleted."); }
  }

  function payableModal() {
    const business = selectedBusiness();
    const suppliers = filteredRecords(business, "suppliers");
    const products = filteredRecords(business, "products");
    if (!suppliers.length) return toast("Add a supplier before recording a bill.", true);
    showModal("Record supplier bill", `<form id="payable-form"><div class="form-grid">
      <div class="form-field"><label for="payable-supplier">Supplier</label><select id="payable-supplier" name="supplierId" required>${suppliers.map(supplier => `<option value="${esc(supplier.id)}">${esc(supplier.name)}</option>`).join("")}</select></div>
      ${field("Invoice number", "invoiceNumber", "", "text")}
      ${field("Invoice date", "invoiceDate", isoDate(), "date", true)}
      ${field("Due date", "dueDate", "", "date")}
      <div class="form-field full"><label for="payable-description">Purchase description</label><textarea id="payable-description" name="description" required></textarea></div>
      ${field("Total amount (₱)", "totalAmount", "", "number", true, 'min="0.01" step="0.01"')}
      ${field("Payment made now (₱)", "amountPaid", "0", "number", true, 'min="0" step="0.01"')}
      <div class="form-field"><label for="payable-payment-method">Payment method</label><select class="field-control" id="payable-payment-method" name="paymentMethod">${business.settings.paymentMethods.map(method => `<option>${esc(method)}</option>`).join("")}</select></div>
      ${field("Payment date", "paymentDate", isoDate(), "date")}
      <div class="form-field full"><label for="payable-product">Add received stock to a product (optional)</label><select id="payable-product" name="productId"><option value="">No inventory intake</option>${products.map(product => `<option value="${esc(product.id)}">${esc(product.name)} · current cost ${money(product.purchaseCost)}</option>`).join("")}</select></div>
      ${field("Quantity received", "quantityReceived", "0", "number", false, 'min="0" step="0.01"')}
      ${field("New unit purchase cost (₱)", "unitCost", "", "number", false, 'min="0" step="0.01"')}
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">Record bill</button></div></form>`, false);
    $("#payable-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const totalAmount = Number(data.totalAmount), amountPaid = Number(data.amountPaid) || 0;
      if (!data.description.trim() || !isValidDate(data.invoiceDate) || (data.dueDate && !isValidDate(data.dueDate)) || !Number.isFinite(totalAmount) || totalAmount <= 0 || !Number.isFinite(amountPaid) || amountPaid < 0 || amountPaid > totalAmount) return toast("Enter a description, valid invoice dates, and valid amounts; paid cannot exceed total.", true);
      if (data.invoiceNumber.trim() && filteredRecords(business, "payables").some(item => item.supplierId === data.supplierId && item.invoiceNumber.toLowerCase() === data.invoiceNumber.trim().toLowerCase())) return toast("This invoice number is already recorded for that supplier.", true);
      const supplier = suppliers.find(item => item.id === data.supplierId);
      if (!supplier || supplier.businessId !== business.id) return toast("Select a supplier belonging to this business.", true);
      const quantityReceived = Number(data.quantityReceived) || 0;
      const unitCost = data.unitCost === "" ? NaN : Number(data.unitCost);
      let stockIntake = null;
      if (quantityReceived < 0 || !Number.isFinite(quantityReceived)) return toast("Received quantity must be non-negative.", true);
      if (quantityReceived > 0) {
        const product = products.find(item => item.id === data.productId);
        if (!product || product.businessId !== business.id || !Number.isFinite(unitCost) || unitCost < 0) return toast("Choose a product and enter a valid unit cost for stock intake.", true);
        if (quantityReceived * unitCost > totalAmount) return toast("Stock intake cost cannot exceed the supplier bill total.", true);
        stockIntake = { productId: product.id, quantity: quantityReceived, unitCost, previousCost: product.purchaseCost };
      } else if (data.productId && data.unitCost !== "" && (!Number.isFinite(unitCost) || unitCost < 0)) {
        return toast("Unit cost must be a non-negative amount.", true);
      }
      const payable = { id: id("pay"), businessId: business.id, supplierId: supplier.id, invoiceNumber: data.invoiceNumber.trim(), invoiceDate: data.invoiceDate, dueDate: data.dueDate, description: data.description.trim(), totalAmount, amountPaid, payments: [], stockIntake };
      let initialPayment = null;
      if (amountPaid > 0) {
        if (!isValidDate(data.paymentDate)) return toast("Enter a valid payment date.", true);
        initialPayment = createSupplierPayment(business, payable, supplier, amountPaid, data.paymentDate, data.paymentMethod, totalAmount, totalAmount - amountPaid);
        payable.payments.push(initialPayment);
      }
      if (stockIntake) {
        const product = products.find(item => item.id === stockIntake.productId);
        asBusinessRecord(business, product);
        product.currentStock += stockIntake.quantity;
        product.purchaseCost = stockIntake.unitCost;
        business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: product.id, type: "purchase", quantity: stockIntake.quantity, date: data.invoiceDate, note: `Supplier invoice ${payable.invoiceNumber || payable.id}` });
      }
      if (initialPayment && initialPayment.method.toLowerCase() === "cash") business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: initialPayment.date, description: `Supplier payment: ${supplier.name} ${payable.invoiceNumber}`, type: "out", amount: amountPaid, origin: "supplier-payment", sourceId: initialPayment.id });
      business.payables.push(payable);
      if (saveState()) {
        closeModal(); render();
        if (initialPayment) showSupplierPaymentReceipt(payable, initialPayment);
        toast(initialPayment ? "Supplier bill saved and payment receipt generated." : "Supplier bill recorded.");
      }
    });
  }

  function createSupplierPayment(business, payable, supplier, amount, date, method, balanceBefore, balanceAfter, reference = "") {
    return {
      id: id("pmt"),
      receiptNumber: id("receipt").toUpperCase(),
      businessId: business.id,
      date,
      amount,
      method,
      reference: reference.trim(),
      supplierName: supplier.name,
      supplierContact: supplier.contact || "",
      supplierAddress: supplier.address || "",
      businessName: business.name,
      businessAddress: business.address || "",
      businessContact: business.contact || "",
      invoiceNumber: payable.invoiceNumber || "",
      invoiceDate: payable.invoiceDate,
      invoiceDescription: payable.description,
      balanceBefore,
      balanceAfter
    };
  }

  function payPayable(payable) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    const remaining = Math.max(0, payable.totalAmount - payable.amountPaid);
    if (!remaining) return toast("This supplier bill is already fully paid.", true);
    const supplier = filteredRecords(business, "suppliers").find(item => item.id === payable.supplierId);
    if (!supplier) return toast("The supplier for this bill is not available in the selected business.", true);
    showModal("Record supplier payment", `<form id="supplier-payment-form"><div class="notice notice-info"><strong>${esc(supplier.name)}</strong> · Invoice ${esc(payable.invoiceNumber || "—")}<br>Balance remaining: <strong>${money(remaining)}</strong></div><div class="form-grid">
      ${field("Payment date", "date", isoDate(), "date", true)}
      ${field("Amount paid (₱)", "amount", remaining, "number", true, `min="0.01" max="${remaining}" step="0.01"`)}
      <div class="form-field"><label for="supplier-payment-method">Payment method</label><select class="field-control" id="supplier-payment-method" name="method">${business.settings.paymentMethods.map(method => `<option>${esc(method)}</option>`).join("")}</select></div>
      ${field("Reference / transfer number (optional)", "reference", "", "text")}
    </div><div class="notice notice-info">A payment receipt will be generated and saved to this bill's payment history. Cash payments also update this business's cash flow.</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary">Record payment &amp; create receipt</button></div></form>`, false);
    $("#supplier-payment-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      asBusinessRecord(business, payable);
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const amount = Number(data.amount);
      const currentBalance = Math.max(0, payable.totalAmount - payable.amountPaid);
      if (!isValidDate(data.date) || !Number.isFinite(amount) || amount <= 0 || amount > currentBalance) return toast("Enter a valid payment date and an amount no greater than the current balance.", true);
      const payment = createSupplierPayment(business, payable, supplier, amount, data.date, data.method, currentBalance, currentBalance - amount, data.reference);
      payable.payments = payable.payments || [];
      payable.payments.push(payment);
      payable.amountPaid += amount;
      if (payment.method.toLowerCase() === "cash") business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: payment.date, description: `Supplier payment: ${supplier.name} ${payable.invoiceNumber}`, type: "out", amount, origin: "supplier-payment", sourceId: payment.id });
      if (saveState()) {
        closeModal();
        render();
        showSupplierPaymentReceipt(payable, payment);
        toast("Payment recorded, balance updated, and receipt generated.");
      }
    });
  }

  function editPayableModal(payable) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    const suppliers = filteredRecords(business, "suppliers");
    const paid = Number(payable.amountPaid) || 0;
    showModal("Edit supplier bill", `<form id="edit-payable-form"><div class="form-grid">
      <div class="form-field"><label for="edit-payable-supplier">Supplier</label><select id="edit-payable-supplier" name="supplierId" required>${suppliers.map(supplier => `<option value="${esc(supplier.id)}" ${supplier.id === payable.supplierId ? "selected" : ""}>${esc(supplier.name)}</option>`).join("")}</select></div>
      ${field("Invoice number", "invoiceNumber", payable.invoiceNumber || "", "text")}
      ${field("Invoice date", "invoiceDate", payable.invoiceDate, "date", true)}
      ${field("Due date", "dueDate", payable.dueDate || "", "date")}
      <div class="form-field full"><label for="edit-payable-description">Purchase description</label><textarea id="edit-payable-description" name="description" required>${esc(payable.description)}</textarea></div>
      ${field("Total amount (₱)", "totalAmount", payable.totalAmount, "number", true, 'min="0.01" step="0.01"')}
      <div class="form-field"><label>Already paid</label><input value="${money(paid)}" readonly></div>
    </div><div class="notice notice-info">Payment history and linked cash entries are preserved. Total cannot be less than the amount already paid.</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">Save bill</button></div></form>`, false);
    $("#edit-payable-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const totalAmount = Number(data.totalAmount);
      if (!data.description.trim() || !isValidDate(data.invoiceDate) || (data.dueDate && !isValidDate(data.dueDate)) || !Number.isFinite(totalAmount) || totalAmount <= 0 || totalAmount < paid) return toast("Enter valid bill details and a total not less than the paid amount.", true);
      const supplier = suppliers.find(item => item.id === data.supplierId);
      if (!supplier || supplier.businessId !== business.id) return toast("Choose a supplier belonging to this business.", true);
      if (data.invoiceNumber.trim() && filteredRecords(business, "payables").some(item => item.id !== payable.id && item.supplierId === supplier.id && item.invoiceNumber.toLowerCase() === data.invoiceNumber.trim().toLowerCase())) return toast("This invoice number is already recorded for that supplier.", true);
      if (payable.stockIntake && payable.stockIntake.quantity * payable.stockIntake.unitCost > totalAmount) return toast("The bill total cannot be less than the linked inventory purchase cost.", true);
      payable.supplierId = supplier.id;
      payable.invoiceNumber = data.invoiceNumber.trim();
      payable.invoiceDate = data.invoiceDate;
      payable.dueDate = data.dueDate;
      payable.description = data.description.trim();
      payable.totalAmount = totalAmount;
      const sourceIds = [payable.id, ...(payable.payments || []).map(payment => payment.id)];
      for (const transaction of filteredRecords(business, "cashTransactions")) {
        if (transaction.origin === "supplier-payment" && sourceIds.includes(transaction.sourceId)) {
          transaction.description = `Supplier payment: ${supplier.name} ${payable.invoiceNumber}`;
        }
      }
      if (saveState()) { closeModal(); render(); toast("Supplier bill updated."); }
    });
  }

  function showPaymentHistory(payable) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    const payments = (payable.payments || []).filter(payment => payment.businessId === business.id);
    const rows = payments.map(payment => `<tr><td>${esc(payment.date)}</td><td>${esc(payment.method)}</td><td>${money(payment.amount)}</td><td>${esc(payment.receiptNumber || "Generate on view")}</td><td><button class="button button-quiet button-small" data-action="supplier-payment-receipt" data-id="${esc(payable.id)}" data-payment-id="${esc(payment.id)}">View receipt</button></td></tr>`).join("");
    showModal("Payment history", `<p class="muted" style="font-size:11px">Invoice ${esc(payable.invoiceNumber || "—")} · ${esc(payable.description)}</p><div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th><th>Method</th><th>Amount</th><th>Receipt number</th><th>Receipt</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No payments recorded", "Supplier payment receipts appear here as payments are recorded.")}</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Close</button></div>`, false);
  }

  function supplierPaymentReceiptData(business, payable, payment) {
    const supplier = filteredRecords(business, "suppliers").find(item => item.id === payable.supplierId);
    return {
      receiptNumber: payment.receiptNumber,
      date: payment.date,
      amount: payment.amount,
      method: payment.method,
      reference: payment.reference || "",
      supplierName: payment.supplierName ?? supplier?.name ?? "Supplier",
      supplierContact: payment.supplierContact ?? supplier?.contact ?? "",
      supplierAddress: payment.supplierAddress ?? supplier?.address ?? "",
      businessName: payment.businessName ?? business.name,
      businessAddress: payment.businessAddress ?? business.address ?? "",
      businessContact: payment.businessContact ?? business.contact ?? "",
      invoiceNumber: payment.invoiceNumber ?? payable.invoiceNumber ?? "",
      invoiceDate: payment.invoiceDate || payable.invoiceDate || "",
      description: payment.invoiceDescription || payable.description || "",
      balanceBefore: payment.balanceBefore,
      balanceAfter: payment.balanceAfter
    };
  }

  function showSupplierPaymentReceipt(payable, payment) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    asBusinessRecord(business, payment);
    if (!(payable.payments || []).some(item => item.id === payment.id)) return toast("Payment receipt is not linked to this supplier bill.", true);
    if (!payment.receiptNumber) {
      payment.receiptNumber = id("receipt").toUpperCase();
      if (!saveState()) return;
    }
    const receipt = supplierPaymentReceiptData(business, payable, payment);
    const balanceBefore = receipt.balanceBefore == null ? "Not available for this older payment" : money(receipt.balanceBefore);
    const balanceAfter = receipt.balanceAfter == null ? "Not available for this older payment" : money(receipt.balanceAfter);
    showModal("Supplier payment receipt", `<article class="panel" style="max-width:520px;margin:0 auto">
      <div style="text-align:center"><div class="eyebrow">PAYMENT RECEIPT</div><h2 style="margin:8px 0">${esc(receipt.businessName)}</h2><div class="muted">${esc(receipt.businessAddress)}${receipt.businessAddress && receipt.businessContact ? " · " : ""}${esc(receipt.businessContact)}</div></div>
      <hr><div class="business-stats"><span>Receipt number</span><strong>${esc(receipt.receiptNumber)}</strong></div>
      <div class="business-stats"><span>Payment date</span><strong>${esc(receipt.date)}</strong></div>
      <div class="business-stats"><span>Paid to</span><strong>${esc(receipt.supplierName)}</strong></div>
      <div class="business-stats"><span>Supplier contact</span><strong>${esc(receipt.supplierContact || "—")}</strong></div>
      <div class="business-stats"><span>Supplier address</span><strong>${esc(receipt.supplierAddress || "—")}</strong></div>
      <div class="business-stats"><span>Invoice</span><strong>${esc(receipt.invoiceNumber || "—")}</strong></div>
      <div class="business-stats"><span>Invoice date</span><strong>${esc(receipt.invoiceDate || "—")}</strong></div>
      <div class="muted" style="margin:10px 0">${esc(receipt.description)}</div>
      <div class="business-stats"><span>Payment method</span><strong>${esc(receipt.method)}</strong></div>
      <div class="business-stats"><span>Reference</span><strong>${esc(receipt.reference || "—")}</strong></div>
      <div class="business-stats"><span>Previous balance</span><strong>${esc(balanceBefore)}</strong></div>
      <div class="business-stats"><strong>Payment amount</strong><strong>${money(receipt.amount)}</strong></div>
      <div class="business-stats"><span>Remaining balance</span><strong>${esc(balanceAfter)}</strong></div>
      <p class="muted" style="font-size:11px;text-align:center;margin:18px 0 0">This receipt documents a payment recorded by the business; it is not a supplier-issued official receipt.</p>
    </article><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Close</button><button type="button" class="button button-primary" data-action="print-supplier-payment" data-id="${esc(payable.id)}" data-payment-id="${esc(payment.id)}">Print / Save as PDF</button></div>`, true);
  }

  function printSupplierPaymentReceipt(payable, payment) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    asBusinessRecord(business, payment);
    const receipt = supplierPaymentReceiptData(business, payable, payment);
    const details = [
      ["Receipt number", receipt.receiptNumber],
      ["Payment date", receipt.date],
      ["Supplier", receipt.supplierName],
      ["Supplier contact", receipt.supplierContact || "—"],
      ["Supplier address", receipt.supplierAddress || "—"],
      ["Invoice", receipt.invoiceNumber || "—"],
      ["Invoice date", receipt.invoiceDate || "—"],
      ["Description", receipt.description],
      ["Payment method", receipt.method],
      ["Reference", receipt.reference || "—"],
      ["Previous balance", receipt.balanceBefore == null ? "Not available" : money(receipt.balanceBefore)],
      ["Payment amount", money(receipt.amount)],
      ["Remaining balance", receipt.balanceAfter == null ? "Not available" : money(receipt.balanceAfter)]
    ].map(([label, value]) => `<tr><th>${esc(label)}</th><td>${esc(value)}</td></tr>`).join("");
    const receiptHtml = `<html><head><title>${esc(receipt.receiptNumber)}</title><style>body{font:14px Arial;max-width:520px;margin:30px auto;color:#222}header{text-align:center;margin-bottom:20px}h1{font-size:20px;margin:6px}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:9px 5px;border-bottom:1px solid #ddd}th{width:42%;color:#555}.notice{font-size:11px;color:#666;text-align:center;margin-top:22px}@media print{body{margin:0 auto}}</style></head><body><header><div>PAYMENT RECEIPT</div><h1>${esc(receipt.businessName)}</h1><div>${esc(receipt.businessAddress)}</div><div>${esc(receipt.businessContact)}</div></header><table>${details}</table><p class="notice">This receipt documents a payment recorded by the business; it is not a supplier-issued official receipt.</p><script>window.print()<\\/script></body></html>`;
    const win = window.open("", "_blank", "width=600,height=800");
    if (!win) return toast("Allow pop-ups to print or save this receipt as PDF.", true);
    win.document.write(receiptHtml);
    win.document.close();
  }

  function completedMonths(startDate, endDate) {
    const start = new Date(`${startDate}T00:00:00`);
    const end = new Date(`${endDate}T00:00:00`);
    let months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
    if (end.getDate() < start.getDate()) months -= 1;
    return Math.max(0, months);
  }

  function investmentEarnings(investment) {
    const principal = Number(investment.principal) || 0;
    if (investment.calculation === "fixed") return principal * (Number(investment.rate) || 0) / 100;
    if (investment.calculation === "monthly") {
      const endDate = investment.maturityDate && investment.maturityDate < isoDate() ? investment.maturityDate : isoDate();
      return principal * (Number(investment.rate) || 0) / 100 * completedMonths(investment.startDate, endDate);
    }
    return Number(investment.customEarnings) || 0;
  }

  function investmentOutstanding(investment, kind) {
    const paid = (investment.payments || []).filter(payment => payment.kind === kind).reduce((sum, payment) => sum + payment.amount, 0);
    const due = kind === "earnings" ? investmentEarnings(investment) : Number(investment.receivedPrincipal ?? investment.principal);
    return Math.max(0, due - paid);
  }

  function renderInvestors() {
    const business = selectedBusiness();
    const investors = filteredRecords(business, "investors");
    const investments = filteredRecords(business, "investments");
    const expected = investments.reduce((sum, investment) => sum + investmentEarnings(investment), 0);
    const paid = investments.reduce((sum, investment) => sum + (investment.payments || []).filter(payment => payment.kind === "earnings").reduce((total, payment) => total + payment.amount, 0), 0);
    const investmentRows = investments.map(investment => {
      const owner = investors.find(item => item.id === investment.investorId);
      return `<tr><td><strong>${esc(owner?.name || "Investor removed")}</strong></td><td>${esc(investment.calculation)}</td><td>${money(investment.principal)}</td><td>${money(investmentEarnings(investment))}</td><td>${esc(investment.maturityDate)}</td><td>${money(investmentOutstanding(investment, "earnings"))}</td><td><div class="table-actions"><button class="button button-primary button-small" data-action="investor-payment" data-id="${esc(investment.id)}">Record payment</button><button class="button button-quiet button-small" data-action="investor-history" data-id="${esc(investment.id)}">History</button></div></td></tr>`;
    }).join("");
    const investorRows = investors.map(investor => {
      const count = investments.filter(item => item.investorId === investor.id).length;
      return `<tr><td><strong>${esc(investor.name)}</strong></td><td>${esc(investor.contact || "—")}</td><td>${count}</td><td><button class="button button-quiet button-small" data-action="add-investment" data-id="${esc(investor.id)}">Add agreement</button></td></tr>`;
    }).join("");
    root.innerHTML = `<div class="grid metric-grid">${metric("Agreements", investments.length, "In this business", "◎")}${metric("Principal invested", money(investments.reduce((sum, item) => sum + item.principal, 0)), "Tracked separately from revenue", "₱")}${metric("Estimated earnings", money(expected), "Per agreement terms", "◒")}${metric("Earnings paid", money(paid), "Payment history", "↘")}</div>
      <div class="section-heading"><div><h2>Investor agreements</h2><p>Investment principal and investor payouts are not counted as sales or operating profit.</p></div><div class="table-actions"><button class="button button-quiet" data-action="add-investor">＋ Investor</button><button class="button button-primary" data-action="add-investment">＋ Agreement</button></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Investor</th><th>Calculation</th><th>Principal</th><th>Estimated earnings</th><th>Maturity</th><th>Earnings due</th><th>Actions</th></tr></thead><tbody>${investmentRows}</tbody></table></div>${investmentRows ? "" : emptyTable("No investment agreements", "Add an investor profile, then record an agreement.")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Investor profiles</h2><p>Profiles are stored only under this business.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Investor</th><th>Contact</th><th>Agreements</th><th>Actions</th></tr></thead><tbody>${investorRows}</tbody></table></div>${investorRows ? "" : emptyTable("No investors registered")}</div>`;
  }

  function investorModal() {
    const business = selectedBusiness();
    showModal("Add investor", `<form id="investor-form"><div class="form-grid">${field("Investor name", "name", "", "text", true)}${field("Contact number", "contact", "", "tel")}${field("Address", "address", "", "text")}</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary">Add investor</button></div></form>`);
    $("#investor-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const name = data.name.trim();
      if (!name) return toast("Investor name is required.", true);
      if (filteredRecords(business, "investors").some(item => item.name.toLowerCase() === name.toLowerCase())) return toast("This investor is already registered in this business.", true);
      business.investors.push({ id: id("inv"), businessId: business.id, name, contact: data.contact.trim(), address: data.address.trim(), createdAt: new Date().toISOString() });
      if (saveState()) { closeModal(); render(); toast("Investor added."); }
    });
  }

  function investmentModal(investorId = "") {
    const business = selectedBusiness();
    const investors = filteredRecords(business, "investors");
    if (!investors.length) return toast("Add an investor profile before recording an agreement.", true);
    const options = investors.map(investor => `<option value="${esc(investor.id)}" ${investor.id === investorId ? "selected" : ""}>${esc(investor.name)}</option>`).join("");
    showModal("New investment agreement", `<form id="investment-form"><div class="form-grid">
      <div class="form-field"><label for="investment-investor">Investor</label><select class="field-control" id="investment-investor" name="investorId" required>${options}</select></div>
      ${field("Principal (₱)", "principal", "", "number", true, 'min="0.01" step="0.01"')}
      ${field("Principal received now (₱)", "receivedPrincipal", 0, "number", true, 'min="0" step="0.01"')}
      <div class="form-field"><label for="investment-method">Funding method</label><select class="field-control" id="investment-method" name="method">${business.settings.paymentMethods.map(method => `<option>${esc(method)}</option>`).join("")}</select></div>
      <div class="form-field"><label for="investment-calculation">Earnings calculation</label><select class="field-control" id="investment-calculation" name="calculation"><option value="fixed">Fixed term — total rate</option><option value="monthly">Simple monthly — monthly rate</option><option value="custom">Custom earnings amount</option></select></div>
      ${field("Rate (%)", "rate", "", "number", false, 'min="0" step="0.01"')}
      ${field("Custom earnings (₱)", "customEarnings", "", "number", false, 'min="0" step="0.01"')}
      ${field("Agreement date", "startDate", isoDate(), "date", true)}
      ${field("Maturity / due date", "maturityDate", "", "date", true)}
      ${field("Notes", "notes", "", "text")}
    </div><div class="notice notice-info">Fixed-term rate applies once to principal. Monthly rate is simple interest for each fully completed month.</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary">Save agreement</button></div></form>`, false);
    $("#investment-calculation").addEventListener("change", event => {
      $("#field-rate").closest(".form-field").classList.toggle("hidden", event.target.value === "custom");
      $("#field-customEarnings").closest(".form-field").classList.toggle("hidden", event.target.value !== "custom");
    });
    $("#investment-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const principal = Number(data.principal), rate = Number(data.rate), customEarnings = Number(data.customEarnings);
      const receivedPrincipal = Number(data.receivedPrincipal);
      if (!investors.some(item => item.id === data.investorId && item.businessId === business.id) || !Number.isFinite(principal) || principal <= 0
        || !Number.isFinite(receivedPrincipal) || receivedPrincipal < 0 || receivedPrincipal > principal
        || !isValidDate(data.startDate) || !isValidDate(data.maturityDate) || data.maturityDate < data.startDate) return toast("Enter a valid investor, principal, and agreement dates.", true);
      if ((data.calculation !== "custom" && (!Number.isFinite(rate) || rate <= 0)) || (data.calculation === "custom" && (!Number.isFinite(customEarnings) || customEarnings < 0))) return toast("Enter a valid rate or custom earnings amount.", true);
      const agreement = { id: id("investment"), businessId: business.id, investorId: data.investorId, principal, receivedPrincipal, calculation: data.calculation, rate: data.calculation === "custom" ? 0 : rate, customEarnings: data.calculation === "custom" ? customEarnings : 0, startDate: data.startDate, maturityDate: data.maturityDate, notes: data.notes.trim(), payments: [], createdAt: new Date().toISOString() };
      business.investments.push(agreement);
      if (receivedPrincipal > 0 && data.method === "Cash") business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: data.startDate, description: "Investor principal received", type: "in", amount: receivedPrincipal, origin: "investor-funding", sourceId: agreement.id });
      if (saveState()) { closeModal(); render(); toast("Investment agreement saved."); }
    });
  }

  function investorPaymentModal(investment) {
    const business = selectedBusiness();
    asBusinessRecord(business, investment);
    const earningsBalance = investmentOutstanding(investment, "earnings");
    const principalBalance = investmentOutstanding(investment, "principal");
    showModal("Record investor payment", `<form id="investor-payment-form"><div class="form-grid">
      <div class="form-field"><label for="investor-payment-kind">Payment type</label><select class="field-control" id="investor-payment-kind" name="kind"><option value="earnings">Earnings · due ${money(earningsBalance)}</option><option value="principal">Principal return · remaining ${money(principalBalance)}</option></select></div>
      ${field("Payment date", "date", isoDate(), "date", true)}
      ${field("Amount (₱)", "amount", "", "number", true, 'min="0.01" step="0.01"')}
      <div class="form-field"><label for="investor-payment-method">Method</label><select class="field-control" id="investor-payment-method" name="method">${business.settings.paymentMethods.map(method => `<option>${esc(method)}</option>`).join("")}</select></div>
      ${field("Reference / note", "note", "", "text")}
    </div><div class="notice notice-info">Investor payments reduce cash only when the payment method is Cash. They do not change operating profit.</div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary">Record payment</button></div></form>`);
    $("#investor-payment-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const amount = Number(data.amount), remaining = investmentOutstanding(investment, data.kind);
      if (!isValidDate(data.date) || !Number.isFinite(amount) || amount <= 0 || amount > remaining + 0.00001) return toast("Payment must be valid and no greater than the remaining balance.", true);
      const payment = { id: id("invpay"), businessId: business.id, kind: data.kind, amount, date: data.date, method: data.method, note: data.note.trim() };
      investment.payments.push(payment);
      if (data.method === "Cash") business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: data.date, description: `Investor ${data.kind} payment`, type: "out", amount, origin: "investor-payment", sourceId: payment.id });
      if (saveState()) { closeModal(); render(); toast("Investor payment recorded."); }
    });
  }

  function showInvestorHistory(investment) {
    const business = selectedBusiness();
    asBusinessRecord(business, investment);
    const rows = investment.payments.map(payment => `<tr><td>${esc(payment.date)}</td><td>${esc(payment.kind)}</td><td>${money(payment.amount)}</td><td>${esc(payment.method)}</td><td>${esc(payment.note || "—")}</td></tr>`).join("");
    showModal("Investor payment history", `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Type</th><th>Amount</th><th>Method</th><th>Note</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No payments recorded")}`);
  }

  function daysUntil(date) {
    return Math.ceil((new Date(`${date}T00:00:00Z`) - new Date(`${isoDate()}T00:00:00Z`)) / 86400000);
  }

  function renderNotifications() {
    const business = selectedBusiness();
    const items = [];
    const intervalSet = new Set(business.settings.reminderIntervals.map(Number));
    const add = (key, title, detail, dueDate, category, action, idValue) => {
      if (!isValidDate(dueDate)) return;
      const remaining = daysUntil(dueDate);
      if (remaining > 0 && !intervalSet.has(remaining)) return;
      const reviewed = business.reviewedNotifications.some(item => item.notificationId === key);
      items.push({ key, title, detail, dueDate, category, action, idValue, remaining, reviewed });
    };
    for (const payable of filteredRecords(business, "payables")) {
      if (payable.totalAmount > payable.amountPaid) add(`payable:${payable.id}`, `Supplier bill ${payable.invoiceNumber || ""}`, `${payable.description} · balance ${money(payable.totalAmount - payable.amountPaid)}`, payable.dueDate, "Supplier payable", "go-payables");
    }
    for (const expense of filteredRecords(business, "expenses")) {
      if (expense.status !== "Paid") add(`expense:${expense.id}`, expense.description, `${expense.category} · ${money(expense.amount)} unpaid`, expense.dueDate, "Unpaid expense", "go-expenses");
    }
    for (const investment of filteredRecords(business, "investments")) {
      if (investmentOutstanding(investment, "earnings") > 0 || investmentOutstanding(investment, "principal") > 0) {
        const owner = filteredRecords(business, "investors").find(item => item.id === investment.investorId);
        add(`investment:${investment.id}`, `Investor maturity · ${owner?.name || "Investor"}`, `Principal ${money(investmentOutstanding(investment, "principal"))} · earnings ${money(investmentOutstanding(investment, "earnings"))}`, investment.maturityDate, "Investor agreement", "go-investors");
      }
    }
    for (const scheduled of filteredRecords(business, "scheduledPayments")) {
      if (scheduled.status === "pending") add(`scheduled:${scheduled.id}`, scheduled.description, `${money(scheduled.amount)} · ${scheduled.method}`, scheduled.dueDate, "Scheduled payment", "pay-scheduled", scheduled.id);
    }
    items.sort((a, b) => a.remaining - b.remaining || a.dueDate.localeCompare(b.dueDate));
    const rows = items.map(item => `<tr><td><strong>${esc(item.title)}</strong><div class="muted">${esc(item.category)} · ${esc(item.detail)}</div></td><td>${esc(item.dueDate)}</td><td><span class="pill ${item.remaining < 0 ? "bad" : item.remaining === 0 ? "warn" : "good"}">${item.remaining < 0 ? `${Math.abs(item.remaining)} days overdue` : item.remaining === 0 ? "Due today" : `In ${item.remaining} days`}</span></td><td><div class="table-actions">${item.action === "pay-scheduled" ? `<button class="button button-primary button-small" data-action="pay-scheduled" data-id="${esc(item.idValue)}">Mark paid</button><button class="button button-danger button-small" data-action="cancel-scheduled" data-id="${esc(item.idValue)}">Cancel</button>` : `<button class="button button-quiet button-small" data-action="${esc(item.action)}">Open</button>`}<button class="button button-quiet button-small" data-action="review-notification" data-key="${esc(item.key)}">${item.reviewed ? "Reviewed" : "Mark reviewed"}</button></div></td></tr>`).join("");
    root.innerHTML = `<div class="section-heading"><div><h2>Upcoming and overdue obligations</h2><p>Reminders use this business's due dates and configured intervals. Overdue items remain visible until settled or cancelled.</p></div><button class="button button-primary" data-action="add-scheduled-payment">＋ Schedule payment</button></div>
      <div class="notice notice-info">Configured reminders: ${esc(business.settings.reminderIntervals.join(", "))} days before due date, plus overdue obligations.</div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Obligation</th><th>Due date</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No due notifications", "No unpaid or scheduled items fall on a reminder date.")}</div>`;
  }

  function scheduledPaymentModal() {
    const business = selectedBusiness();
    showModal("Schedule an obligation", `<form id="scheduled-form"><div class="form-grid">${field("Description", "description", "", "text", true)}${field("Due date", "dueDate", isoDate(), "date", true)}${field("Amount (₱)", "amount", "", "number", true, 'min="0.01" step="0.01"')}<div class="form-field"><label for="scheduled-method">Payment method</label><select class="field-control" id="scheduled-method" name="method">${business.settings.paymentMethods.map(method => `<option>${esc(method)}</option>`).join("")}</select></div></div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary">Schedule</button></div></form>`);
    $("#scheduled-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries()), amount = Number(data.amount);
      if (!data.description.trim() || !isValidDate(data.dueDate) || !Number.isFinite(amount) || amount <= 0) return toast("Enter a description, valid due date, and amount greater than zero.", true);
      business.scheduledPayments.push({ id: id("sched"), businessId: business.id, description: data.description.trim(), dueDate: data.dueDate, amount, method: data.method, status: "pending", createdAt: new Date().toISOString() });
      if (saveState()) { closeModal(); render(); toast("Obligation scheduled."); }
    });
  }

  function markScheduledPaid(scheduled) {
    const business = selectedBusiness();
    asBusinessRecord(business, scheduled);
    if (scheduled.status !== "pending") return toast("This obligation is no longer pending.", true);
    if (!confirm(`Mark "${scheduled.description}" as paid?`)) return;
    scheduled.status = "paid";
    scheduled.paidAt = isoDate();
    if (scheduled.method === "Cash") business.cashTransactions.push({ id: id("cash"), businessId: business.id, date: scheduled.paidAt, description: `Scheduled payment: ${scheduled.description}`, type: "out", amount: scheduled.amount, origin: "scheduled-payment", sourceId: scheduled.id });
    if (saveState()) { render(); toast("Payment marked as paid."); }
  }

  function reviewNotification(key) {
    const business = selectedBusiness();
    if (!business.reviewedNotifications.some(item => item.notificationId === key)) business.reviewedNotifications.push({ id: id("review"), businessId: business.id, notificationId: key, reviewedAt: new Date().toISOString() });
    if (saveState()) render();
  }

  function renderRestocking() {
    const business = selectedBusiness();
    const products = filteredRecords(business, "products");
    const restocks = filteredRecords(business, "restocks").slice().sort((a, b) => b.date.localeCompare(a.date)).slice(0, 20);
    const rows = restocks.map(restock => `<tr><td>${esc(restock.date)}</td><td>${esc(restock.supplier || "—")}</td><td>${esc(restock.invoiceNumber || "—")}</td><td>${restock.lines.map(line => `${esc(line.name)} × ${number(line.quantity)}`).join("<br>")}</td><td>${money(restock.totalCost)}</td></tr>`).join("");
    root.innerHTML = `<div class="section-heading"><div><h2>Receipt-assisted restocking</h2><p>Receipt images are processed in this browser only. Review and confirm every stock and cost change.</p></div></div>
      <div class="panel"><form id="restock-form"><div class="form-grid">
        <div class="form-field full"><label for="restock-image">Receipt image (optional)</label><input id="restock-image" class="field-control" type="file" accept="image/*"><small class="muted">No image is uploaded or saved. If local browser OCR is unavailable, enter details manually.</small><div class="muted" id="ocr-status">${restockOcrText ? "Local OCR text is ready for manual review." : "Choose an image to try local OCR, or continue with manual entry."}</div></div>
        <div class="form-field full"><label for="restock-ocr-text">OCR text for review</label><textarea id="restock-ocr-text" readonly>${esc(restockOcrText)}</textarea></div>
        ${field("Supplier (optional)", "supplier", "", "text")}
        ${field("Invoice number (optional)", "invoiceNumber", "", "text")}
        ${field("Receipt date", "date", isoDate(), "date", true)}
        <div class="form-field"><label for="restock-product">Product</label><select class="field-control" id="restock-product" name="productId" required>${products.map(product => `<option value="${esc(product.id)}">${esc(product.name)} · ${number(product.currentStock)} ${esc(product.unit)}</option>`).join("")}</select></div>
        ${field("Quantity received", "quantity", "", "number", true, 'min="0.01" step="0.01"')}
        ${field("Unit purchase cost (₱)", "unitCost", "", "number", true, 'min="0" step="0.01"')}
      </div><div class="notice notice-info">Confirming records a stock movement and updates the product's current cost for future sales. Completed sales retain their original cost snapshots. Record any related payable or cash payment separately to avoid duplicate financial entries.</div><div class="modal-actions"><button class="button button-primary">Review and add stock</button></div></form></div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Recent restocks</h2><p>Confirmed receipts for this business.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th><th>Supplier</th><th>Invoice</th><th>Items</th><th>Cost</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No restocks recorded")}</div>`;
    $("#restock-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const product = products.find(item => item.id === data.productId && item.businessId === business.id);
      const quantity = Number(data.quantity), unitCost = Number(data.unitCost);
      if (!product || !isValidDate(data.date) || !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0) return toast("Choose a valid product, date, quantity, and cost.", true);
      if (data.invoiceNumber.trim() && filteredRecords(business, "restocks").some(item => item.invoiceNumber?.toLowerCase() === data.invoiceNumber.trim().toLowerCase())) return toast("That receipt number is already recorded for this business.", true);
      const previousCost = product.purchaseCost;
      const restock = { id: id("restock"), businessId: business.id, date: data.date, supplier: data.supplier.trim(), invoiceNumber: data.invoiceNumber.trim(), receiptText: restockOcrText, totalCost: quantity * unitCost, lines: [{ productId: product.id, name: product.name, quantity, unitCost, previousCost }] };
      product.currentStock += quantity;
      product.purchaseCost = unitCost;
      business.productCostHistory.push({ id: id("cost"), businessId: business.id, productId: product.id, date: data.date, previousCost, purchaseCost: unitCost, sourceId: restock.id });
      business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: product.id, type: "receipt-restock", quantity, date: data.date, note: `Receipt ${restock.invoiceNumber || restock.id}` });
      business.restocks.push(restock);
      if (saveState()) { restockOcrText = ""; render(); toast("Receipt restock confirmed."); }
    });
  }

  async function analyzeReceiptImage(file) {
    const status = $("#ocr-status");
    restockOcrText = "";
    if (!file || !file.type.startsWith("image/")) { status.textContent = "Select an image file."; return; }
    if (file.size > 10 * 1024 * 1024) { status.textContent = "Image is larger than 10 MB. Choose a smaller image."; return; }
    if (typeof window.TextDetector !== "function" || typeof window.createImageBitmap !== "function") {
      status.textContent = "Local OCR is not supported by this browser. You can still enter the receipt details manually.";
      return;
    }
    status.textContent = "Reading image with local browser OCR…";
    let bitmap;
    try {
      bitmap = await window.createImageBitmap(file);
      const detector = new window.TextDetector();
      const blocks = await detector.detect(bitmap);
      restockOcrText = blocks.map(block => block.rawValue || "").filter(Boolean).join("\n");
      $("#restock-ocr-text").value = restockOcrText;
      status.textContent = restockOcrText ? "OCR complete. Verify all recognized details before confirming stock." : "No text was recognized. Enter the receipt details manually.";
    } catch (error) {
      console.error("Local receipt OCR failed.", error);
      status.textContent = "Local OCR failed. No data was imported; enter the receipt details manually.";
    } finally {
      if (bitmap) bitmap.close();
    }
  }

  function renderSettings() {
    const business = selectedBusiness();
    const settings = business.settings;
    root.innerHTML = `<div class="section-heading"><div><h2>Business settings</h2><p>These details and options apply only to ${esc(business.name)}.</p></div></div>
      <div class="panel"><form id="settings-form"><div class="form-grid">
        ${field("Business name", "businessName", business.name, "text", true)}
        ${field("Business type", "businessType", business.type || "", "text")}
        ${field("Contact number", "contact", business.contact || "", "tel")}
        ${field("Logo URL (optional)", "logo", business.logo || "", "url")}
        <div class="form-field full"><label for="business-address-settings">Business address</label><textarea id="business-address-settings" name="address">${esc(business.address || "")}</textarea></div>
        <div class="form-field full"><label for="business-description-settings">Description</label><textarea id="business-description-settings" name="description">${esc(business.description || "")}</textarea></div>
        <div class="form-field"><label for="expense-categories-settings">Expense categories (one per line)</label><textarea id="expense-categories-settings" name="expenseCategories">${esc(settings.expenseCategories.join("\n"))}</textarea></div>
        <div class="form-field"><label for="payment-methods-settings">Payment methods (one per line)</label><textarea id="payment-methods-settings" name="paymentMethods">${esc(settings.paymentMethods.join("\n"))}</textarea></div>
        <div class="form-field"><label for="reminder-intervals-settings">Reminder days before due date (comma-separated)</label><input class="field-control" id="reminder-intervals-settings" name="reminderIntervals" value="${esc(settings.reminderIntervals.join(", "))}"></div>
        <div class="form-field"><label for="custom-fields-settings">Product custom fields (one field per line)</label><textarea id="custom-fields-settings" name="customFields">${esc(settings.customFields.map(item => item.name).join("\n"))}</textarea></div>
        ${field("Receipt title", "receiptTitle", settings.receipt.title, "text")}
        ${field("Receipt footer", "receiptFooter", settings.receipt.footer, "text")}
        <label class="form-field"><span><input type="checkbox" name="showAddress" ${settings.receipt.showAddress ? "checked" : ""}> Show business address on receipts</span></label>
        <label class="form-field"><span><input type="checkbox" name="showContact" ${settings.receipt.showContact ? "checked" : ""}> Show contact on receipts</span></label>
      </div><div class="modal-actions"><button class="button button-primary">Save business settings</button></div></form></div>`;
    $("#settings-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const form = event.currentTarget;
      const data = Object.fromEntries(new FormData(form).entries());
      const list = value => [...new Set(value.split(/\r?\n/).map(item => item.trim()).filter(Boolean))];
      const expenseCategories = list(data.expenseCategories), paymentMethods = list(data.paymentMethods);
      const reminderIntervals = [...new Set(data.reminderIntervals.split(",").map(value => Number(value.trim())).filter(value => Number.isInteger(value) && value >= 0 && value <= 365))].sort((a, b) => a - b);
      if (!data.businessName.trim() || !expenseCategories.length || !paymentMethods.includes("Cash") || !reminderIntervals.length) return toast("Business name, at least one expense category, the Cash payment method, and one reminder interval are required.", true);
      const previousFields = new Map(settings.customFields.map(item => [item.name.toLowerCase(), item]));
      settings.customFields = list(data.customFields).map(name => previousFields.get(name.toLowerCase()) || { id: id("custom"), name });
      Object.assign(business, { name: data.businessName.trim(), type: data.businessType.trim(), contact: data.contact.trim(), logo: data.logo.trim(), address: data.address.trim(), description: data.description.trim() });
      Object.assign(settings, { expenseCategories, paymentMethods, reminderIntervals });
      settings.receipt = { title: data.receiptTitle.trim() || "Sales receipt", footer: data.receiptFooter.trim(), showAddress: form.elements.showAddress.checked, showContact: form.elements.showContact.checked };
      if (saveState()) { renderBusinessSelect(); render(); toast("Business settings saved."); }
    });
  }

  function renderReceipts() {
    const business = selectedBusiness();
    const sales = activeSales(business).slice().sort((a, b) => b.date.localeCompare(a.date));
    const rows = sales.map(sale => `<tr><td><strong>${esc(sale.code)}</strong></td><td>${esc(sale.date)}</td><td>${esc(sale.customerName || "Walk-in customer")}</td><td>${money(sale.total)}</td><td><button class="button button-primary button-small" data-action="print-sale" data-id="${esc(sale.id)}">Print receipt</button></td></tr>`).join("");
    const supplierPayments = filteredRecords(business, "payables").flatMap(payable => (payable.payments || [])
      .filter(payment => payment.businessId === business.id)
      .map(payment => ({ payable, payment })))
      .sort((a, b) => b.payment.date.localeCompare(a.payment.date));
    const paymentRows = supplierPayments.map(({ payable, payment }) => {
      const supplier = filteredRecords(business, "suppliers").find(item => item.id === payable.supplierId);
      return `<tr><td><strong>${esc(payment.receiptNumber || "Generate receipt")}</strong></td><td>${esc(payment.date)}</td><td>${esc(payment.supplierName || supplier?.name || "Supplier")}</td><td>${esc(payment.invoiceNumber || payable.invoiceNumber || "—")}</td><td>${money(payment.amount)}</td><td><button class="button button-primary button-small" data-action="supplier-payment-receipt" data-id="${esc(payable.id)}" data-payment-id="${esc(payment.id)}">View / print receipt</button></td></tr>`;
    }).join("");
    const previewSale = sales[0];
    const preview = previewSale ? `<div class="panel" style="max-width:480px;margin-bottom:20px"><div style="text-align:center"><strong>${esc(business.name)}</strong><div class="muted">${esc(business.settings.receipt.title)}</div>${business.settings.receipt.showAddress ? `<div class="muted">${esc(business.address || "")}</div>` : ""}${business.settings.receipt.showContact ? `<div class="muted">${esc(business.contact || "")}</div>` : ""}</div><hr><div>${previewSale.lines.map(line => `<div class="business-stats"><span>${esc(line.name)} × ${number(line.quantity)}</span><strong>${money(line.unitPrice * line.quantity)}</strong></div>`).join("")}</div><div class="business-stats"><strong>Total</strong><strong>${money(previewSale.total)}</strong></div><div class="muted" style="text-align:center;margin-top:12px">${esc(business.settings.receipt.footer)}</div></div>` : "";
    root.innerHTML = `<div class="section-heading"><div><h2>Receipt maker</h2><p>View and print sales receipts and supplier payment receipts for this business.</p></div><button class="button button-quiet" data-view-link="settings">Customize sales receipt</button></div>${preview}
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Sale</th><th>Date</th><th>Customer</th><th>Total</th><th>Action</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No completed sales", "Record a completed sale to make a receipt.")}</div>`;
    root.insertAdjacentHTML("beforeend", `<div class="section-heading" style="margin-top:24px"><div><h2>Supplier payment receipts</h2><p>Each payment made against a payable has its own receipt. Older payments can generate a receipt when opened.</p></div></div><div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Receipt number</th><th>Payment date</th><th>Supplier</th><th>Invoice</th><th>Amount</th><th>Action</th></tr></thead><tbody>${paymentRows}</tbody></table></div>${paymentRows ? "" : emptyTable("No supplier payments recorded", "Receipts appear here after you record a payment against a supplier bill.")}</div>`);
  }

  function renderCash() {
    const business = selectedBusiness();
    const transactions = filteredRecords(business, "cashTransactions").slice().sort((a, b) => b.date.localeCompare(a.date));
    const filtered = transactions.filter(transaction => !cashSearch || `${transaction.description} ${transaction.type}`.toLowerCase().includes(cashSearch.toLowerCase()));
    const cashIn = transactions.filter(transaction => transaction.type === "in").reduce((sum, transaction) => sum + transaction.amount, 0);
    const cashOut = transactions.filter(transaction => transaction.type === "out").reduce((sum, transaction) => sum + transaction.amount, 0);
    const netCashFlow = cashIn - cashOut;
    const rows = filtered.map(transaction => `<tr><td>${esc(transaction.date)}</td><td><strong>${esc(transaction.description)}</strong><div class="muted">${transaction.origin ? "Integrated record" : "Manual entry"}</div></td><td><span class="pill ${transaction.type === "in" ? "good" : "warn"}">${transaction.type === "in" ? "Cash in" : "Cash out"}</span></td><td class="${transaction.type === "in" ? "good-text" : ""}">${transaction.type === "in" ? "+" : "−"} ${money(transaction.amount)}</td><td>${transaction.origin ? `<span class="muted">Linked</span>` : `<div class="table-actions"><button class="button button-quiet button-small" data-action="edit-cash" data-id="${esc(transaction.id)}">Edit</button><button class="button button-danger button-small" data-action="delete-cash" data-id="${esc(transaction.id)}">Delete</button></div>`}</td></tr>`).join("");
    root.innerHTML = `<div class="grid metric-grid">${metric("Beginning cash", money(business.openingCash || 0), "Opening balance", "₱")}${metric("Total cash in", money(cashIn), "Cash transactions", "↗")}${metric("Total cash out", money(cashOut), "Cash transactions", "↘")}${metric("Net cash flow", money(netCashFlow), "Cash in − cash out", "⇄")}${metric("Ending cash", money(cashBalance(business)), "Beginning + net cash flow", "◒")}</div>
      <div class="section-heading"><div><h2>Cash transactions</h2><p>Cash sales, paid cash expenses, and cash supplier payments are linked automatically.</p></div><button class="button button-primary" data-action="add-cash">＋ Add transaction</button></div>
      <div class="toolbar"><input class="field-control search-control" id="cash-search" placeholder="Search cash transactions..." value="${esc(cashSearch)}"></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th><th>Description</th><th>Type</th><th>Amount</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No cash transactions", "Opening balance is currently " + money(business.openingCash || 0) + ".")}</div>`;
  }

  function cashModal(transaction = null) {
    const business = selectedBusiness();
    if (transaction) asBusinessRecord(business, transaction);
    const editing = Boolean(transaction);
    showModal(editing ? "Edit cash transaction" : "Add cash transaction", `<form id="cash-form"><div class="form-grid">
      ${field("Transaction date", "date", transaction?.date || isoDate(), "date", true)}
      <div class="form-field"><label for="cash-type">Transaction type</label><select id="cash-type" name="type"><option value="in" ${transaction?.type === "in" ? "selected" : ""}>Cash in</option><option value="out" ${transaction?.type === "out" ? "selected" : ""}>Cash out</option></select></div>
      <div class="form-field full"><label for="cash-description">Description</label><input id="cash-description" name="description" required value="${esc(transaction?.description || "")}"></div>
      ${field("Amount (₱)", "amount", transaction?.amount ?? "", "number", true, 'min="0.01" step="0.01"')}
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save transaction" : "Add transaction"}</button></div></form>`, false);
    $("#cash-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const amount = Number(data.amount);
      if (!isValidDate(data.date) || !data.description.trim() || !Number.isFinite(amount) || amount <= 0) return toast("Enter a valid date, description, and amount greater than zero.", true);
      const record = { ...(transaction || {}), id: transaction?.id || id("cash"), businessId: business.id, date: data.date, description: data.description.trim(), type: data.type, amount };
      if (transaction) business.cashTransactions = business.cashTransactions.map(item => item.id === transaction.id ? record : item);
      else business.cashTransactions.push(record);
      if (saveState()) { closeModal(); render(); toast("Cash transaction saved."); }
    });
  }

  function renderReports() {
    const business = selectedBusiness();
    const consolidated = !business;
    const businesses = business ? [business] : state.businesses;
    const start = reportStart;
    const end = reportEnd;
    const aggregate = businesses.reduce((result, item) => {
      const sum = totals(item, start, end);
      const expenses = filteredRecords(item, "expenses").filter(expense => dateInRange(expense.date, start, end));
      const sales = activeSales(item).filter(sale => dateInRange(sale.date, start, end));
      const cash = filteredRecords(item, "cashTransactions").filter(transaction => dateInRange(transaction.date, start, end));
      const payables = filteredRecords(item, "payables").filter(payable => dateInRange(payable.invoiceDate, start, end));
      result.sales += sum.salesTotal; result.cogs += sum.cogs; result.expenses += sum.expenseTotal; result.gross += sum.gross; result.net += sum.net;
      result.salesRows.push(...sales.map(sale => ({ business: item.name, date: sale.date, description: sale.code + " · " + (sale.customerName || "Walk-in"), amount: sale.total, kind: "Sale" })));
      for (const sale of sales) {
        for (const line of sale.lines) {
          const productKey = `${item.id}/${line.productId}`;
          const current = result.productProfit.get(productKey) || { business: item.name, name: line.name, quantity: 0, sales: 0, cogs: 0 };
          const lineAmount = line.quantity * line.unitPrice;
          current.quantity += line.quantity;
          current.sales += lineAmount - (sale.subtotal ? sale.discount * lineAmount / sale.subtotal : 0);
          current.cogs += line.quantity * line.unitCost;
          result.productProfit.set(productKey, current);
        }
      }
      result.expenseRows.push(...expenses.map(expense => ({ business: item.name, date: expense.date, description: expense.description, amount: expense.amount, kind: "Expense" })));
      result.payableRows.push(...payables.map(payable => ({
        business: item.name, date: payable.invoiceDate, supplier: item.suppliers.find(supplier => supplier.id === payable.supplierId)?.name || "Supplier removed",
        invoice: payable.invoiceNumber || "No invoice", description: payable.description, total: payable.totalAmount,
        paid: payable.amountPaid, balance: Math.max(0, payable.totalAmount - payable.amountPaid)
      })));
      result.cashRows.push(...cash.map(transaction => ({ business: item.name, date: transaction.date, description: transaction.description, amount: transaction.amount, kind: transaction.type === "in" ? "Cash In" : "Cash Out" })));
      result.inventoryRows.push(...filteredRecords(item, "products").map(product => ({ business: item.name, name: product.name, category: product.category || "Uncategorized", stock: product.currentStock, cost: product.purchaseCost, value: product.currentStock * product.purchaseCost })));
      return result;
    }, { sales: 0, cogs: 0, expenses: 0, gross: 0, net: 0, salesRows: [], expenseRows: [], payableRows: [], cashRows: [], inventoryRows: [], productProfit: new Map() });
    const currentPeriod = start || end ? `${start || "Beginning"} to ${end || "Today"}` : "All time";
    const rows = aggregate.salesRows.map(row => `<tr><td>${esc(row.date)}</td>${consolidated ? `<td>${esc(row.business)}</td>` : ""}<td>${esc(row.description)}</td><td>${money(row.amount)}</td></tr>`).join("");
    const expenseRows = aggregate.expenseRows.map(row => `<tr><td>${esc(row.date)}</td>${consolidated ? `<td>${esc(row.business)}</td>` : ""}<td>${esc(row.kind)}</td><td>${esc(row.description)}</td><td>${money(row.amount)}</td></tr>`).join("");
    const payableRows = aggregate.payableRows.map(row => `<tr><td>${esc(row.date)}</td>${consolidated ? `<td>${esc(row.business)}</td>` : ""}<td>${esc(row.supplier)}</td><td>${esc(row.invoice)}</td><td>${money(row.total)}</td><td>${money(row.paid)}</td><td>${money(row.balance)}</td></tr>`).join("");
    const cashRows = aggregate.cashRows.map(row => `<tr><td>${esc(row.date)}</td>${consolidated ? `<td>${esc(row.business)}</td>` : ""}<td>${esc(row.kind)}</td><td>${esc(row.description)}</td><td>${money(row.amount)}</td></tr>`).join("");
    const productProfitRows = [...aggregate.productProfit.values()].map(item => `<tr>${consolidated ? `<td>${esc(item.business)}</td>` : ""}<td>${esc(item.name)}</td><td>${number(item.quantity)}</td><td>${money(item.sales)}</td><td>${money(item.cogs)}</td><td>${money(item.sales - item.cogs)}</td></tr>`).join("");
    const lowValue = aggregate.inventoryRows.reduce((sum, row) => sum + row.value, 0);
    root.innerHTML = `
      <div class="section-heading"><div><h2>${consolidated ? "Consolidated financial summary" : `${esc(business.name)} financial summary`}</h2><p>${esc(currentPeriod)} · ${consolidated ? "All businesses · view only" : "Actual recorded transactions"}</p></div><button class="button button-quiet" data-action="print-report">Print / Save PDF</button></div>
      <div class="toolbar"><div class="report-filters"><div class="form-field"><label for="report-start">From</label><input class="field-control" id="report-start" type="date" value="${esc(start)}"></div><div class="form-field"><label for="report-end">To</label><input class="field-control" id="report-end" type="date" value="${esc(end)}"></div><button class="button button-quiet" data-action="apply-report">Apply dates</button><button class="button button-quiet button-small" data-action="report-today">Today</button><button class="button button-quiet button-small" data-action="report-week">This week</button><button class="button button-quiet button-small" data-action="report-month">This month</button><button class="button button-quiet button-small" data-action="report-year">This year</button><button class="button button-quiet" data-action="clear-report">All time</button></div><div style="margin-left:auto;display:flex;gap:7px"><button class="button button-quiet" data-action="export-report">Export CSV</button></div></div>
      <div class="grid metric-grid">${metric("Total sales", money(aggregate.sales), "Completed sales, discounts deducted", "↗")}${metric("Cost of goods sold", money(aggregate.cogs), "Historical cost at sale", "▦")}${metric("Gross profit", money(aggregate.gross), "Net sales less COGS", "◒")}${metric("Operating expenses", money(aggregate.expenses), "Paid and unpaid expenses", "↘")}${metric("Net profit", money(aggregate.net), "Gross profit less expenses", "◇")}${metric("Profit margin", `${aggregate.sales ? (aggregate.net / aggregate.sales * 100).toFixed(1) : "0.0"}%`, "Net profit / total sales", "%")}${metric("Inventory value", money(lowValue), "Current stock at purchase cost", "▤")}${metric("Cash balance", money(consolidated ? businesses.reduce((sum, item) => sum + cashBalance(item), 0) : cashBalance(business)), "Separate balances summed for view", "₱")}</div>
      <div class="section-heading"><div><h2>Sales report</h2><p>Completed sales in selected date range.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th>${consolidated ? "<th>Business</th>" : ""}<th>Transaction</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No sales in this date range")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Expenses report</h2><p>Paid and unpaid operating expenses.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th>${consolidated ? "<th>Business</th>" : ""}<th>Type</th><th>Description</th><th>Amount</th></tr></thead><tbody>${expenseRows}</tbody></table></div>${expenseRows ? "" : emptyTable("No expenses in this date range")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Gross profit by product</h2><p>Discounts are allocated proportionally across sale items.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr>${consolidated ? "<th>Business</th>" : ""}<th>Product</th><th>Units sold</th><th>Net sales</th><th>COGS</th><th>Gross profit</th></tr></thead><tbody>${productProfitRows}</tbody></table></div>${productProfitRows ? "" : emptyTable("No product sales in this date range")}</div>
      <div class="section-heading" style="margin-top:24px"><div><h2>Supplier payables report</h2><p>Invoices dated within the selected period, including remaining balances.</p></div></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Invoice date</th>${consolidated ? "<th>Business</th>" : ""}<th>Supplier</th><th>Invoice</th><th>Total</th><th>Paid</th><th>Balance</th></tr></thead><tbody>${payableRows}</tbody></table></div>${payableRows ? "" : emptyTable("No supplier bills in this date range")}</div>
      <div class="grid dashboard-grid" style="margin-top:20px">
       <div><div class="section-heading"><div><h2>Inventory valuation</h2><p>Current quantity × current purchase cost</p></div></div><div class="table-panel"><div class="table-scroll"><table><thead><tr>${consolidated ? "<th>Business</th>" : ""}<th>Product</th><th>Category</th><th>Stock</th><th>Value</th></tr></thead><tbody>${aggregate.inventoryRows.map(row => `<tr>${consolidated ? `<td>${esc(row.business)}</td>` : ""}<td>${esc(row.name)}</td><td>${esc(row.category)}</td><td>${number(row.stock)}</td><td>${money(row.value)}</td></tr>`).join("")}</tbody></table></div>${aggregate.inventoryRows.length ? "" : emptyTable("No product records")}</div></div>
       <div><div class="section-heading"><div><h2>Cash flow report</h2><p>Cash movements in selected range</p></div></div><div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Date</th>${consolidated ? "<th>Business</th>" : ""}<th>Type</th><th>Description</th><th>Amount</th></tr></thead><tbody>${cashRows}</tbody></table></div>${cashRows ? "" : emptyTable("No cash movements")}</div></div>
      </div>`;
  }

  function renderBusinesses() {
    const cards = state.businesses.map(business => {
      ensureCollections(business);
      const sum = totals(business);
      return `<article class="business-card"><h3>${esc(business.name)}</h3><p>${esc(business.type || "Business")}${business.address ? ` · ${esc(business.address)}` : ""}</p><div class="business-stats"><span>Sales</span><strong>${money(sum.salesTotal)}</strong></div><div class="business-stats"><span>Cash balance</span><strong>${money(cashBalance(business))}</strong></div><div class="business-stats"><span>Products</span><strong>${filteredRecords(business, "products").length}</strong></div><div class="business-card-actions"><button class="button button-primary button-small" data-action="switch-business" data-id="${esc(business.id)}">Open business</button><button class="button button-quiet button-small" data-action="edit-business" data-id="${esc(business.id)}">Edit details</button><button class="button button-danger button-small" data-action="delete-business" data-id="${esc(business.id)}">Delete</button></div></article>`;
    }).join("");
    root.innerHTML = `<div class="section-heading"><div><h2>Registered businesses</h2><p>Every business has independent products, transactions, and cash balance.</p></div><button class="button button-primary" data-action="add-business">＋ Add business</button></div>
      <div class="grid business-grid">${cards || ""}</div>${cards ? "" : `<div class="panel">${emptyTable("No businesses yet", "Create a business to begin. Each business will have its own records.")}</div>`}
      <div class="notice notice-warning">Deleting a business permanently removes all of its locally stored records. You will be asked to confirm.</div>`;
  }

  function businessModal(business = null) {
    const editing = Boolean(business);
    if (business && !state.businesses.some(item => item.id === business.id)) return toast("Business not found.", true);
    showModal(editing ? "Edit business" : "Add a business", `<form id="business-form"><div class="form-grid">
      ${field("Business name", "name", business?.name || "", "text", true)}
      ${field("Business type", "type", business?.type || "", "text")}
      ${field("Contact number", "contact", business?.contact || "", "tel")}
      ${field("Opening cash balance (₱)", "openingCash", business?.openingCash ?? 0, "number", true, 'min="0" step="0.01"')}
      <div class="form-field full"><label for="business-address">Business address</label><textarea id="business-address" name="address">${esc(business?.address || "")}</textarea></div>
      <div class="form-field full"><label for="business-description">Description</label><textarea id="business-description" name="description">${esc(business?.description || "")}</textarea></div>
      <div class="form-field full"><label for="business-logo">Logo URL (optional)</label><input id="business-logo" name="logo" type="url" value="${esc(business?.logo || "")}" placeholder="https://..."></div>
    </div><div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${editing ? "Save business" : "Create business"}</button></div></form>`, false);
    $("#business-form").addEventListener("submit", event => {
      event.preventDefault();
      const data = Object.fromEntries(new FormData(event.currentTarget).entries());
      const name = data.name.trim();
      const openingCash = Number(data.openingCash);
      if (!name || !Number.isFinite(openingCash) || openingCash < 0) return toast("Business name is required and opening cash must be non-negative.", true);
      if (state.businesses.some(item => item.id !== business?.id && item.name.toLowerCase() === name.toLowerCase())) return toast("A business with this name already exists.", true);
      if (business) {
        Object.assign(business, { name, type: data.type.trim(), contact: data.contact.trim(), openingCash, address: data.address.trim(), description: data.description.trim(), logo: data.logo.trim() });
      } else {
        const created = {
          id: id("biz"), name, type: data.type.trim(), contact: data.contact.trim(), openingCash,
          address: data.address.trim(), description: data.description.trim(), logo: data.logo.trim(),
          createdAt: new Date().toISOString(), products: [], categories: [], customers: [], suppliers: [],
          sales: [], expenses: [], cashTransactions: [], payables: [], inventoryMovements: []
        };
        ensureCollections(created);
        state.businesses.push(created);
        state.activeBusinessId = created.id;
      }
      if (saveState()) {
        closeModal();
        if (!editing) $("#business-select").value = state.activeBusinessId;
        renderBusinessSelect();
        render();
        toast(editing ? "Business details updated." : "Business created with separate records.");
      }
    });
  }

  function field(label, name, value, type = "text", required = false, extra = "") {
    const idValue = `field-${name}`;
    return `<div class="form-field"><label for="${idValue}">${esc(label)}${required ? " *" : ""}</label><input id="${idValue}" name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" ${required ? "required" : ""} ${extra}></div>`;
  }

  function showModal(title, body, wide = false) {
    const modalRoot = $("#modal-root");
    modalRoot.innerHTML = `<div class="modal-backdrop"><section class="modal ${wide ? "modal-wide" : ""}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="modal-header"><div><h2>${esc(title)}</h2></div><button type="button" class="modal-close" data-close-modal aria-label="Close">×</button></header><div class="modal-body">${body}</div></section></div>`;
    $(".modal-backdrop", modalRoot).addEventListener("click", event => { if (event.target.classList.contains("modal-backdrop")) closeModal(); });
    $$(".modal [data-close-modal]", modalRoot).forEach(button => button.addEventListener("click", closeModal));
    const first = $("input, select, textarea, button", $(".modal", modalRoot));
    if (first) first.focus();
  }

  function closeModal() { $("#modal-root").innerHTML = ""; }

  function addCategory() {
    categoryModal();
  }

  function renderCategories() {
    const business = selectedBusiness();
    const categories = business.categoryRecords.filter(category => `${category.name}`.toLowerCase().includes(categorySearch.toLowerCase()));
    const rows = categories.map(category => {
      const used = filteredRecords(business, "products").filter(product => product.category === category.name).length;
      return `<tr><td><strong>${esc(category.name)}</strong></td><td>${used}</td><td><span class="pill ${category.archived ? "warn" : "good"}">${category.archived ? "Archived" : "Active"}</span></td><td><div class="table-actions"><button class="button button-quiet button-small" data-action="edit-category" data-id="${esc(category.id)}">Rename</button>${category.archived ? `<button class="button button-quiet button-small" data-action="restore-category" data-id="${esc(category.id)}">Restore</button>` : `<button class="button button-quiet button-small" data-action="archive-category" data-id="${esc(category.id)}">Archive</button>`}<button class="button button-danger button-small" data-action="delete-category" data-id="${esc(category.id)}">Delete</button></div></td></tr>`;
    }).join("");
    root.innerHTML = `<div class="section-heading"><div><h2>Product categories</h2><p>Categories are isolated per business. Archived categories stay attached to existing products.</p></div><button class="button button-primary" data-action="add-category">＋ Add category</button></div>
      <div class="toolbar"><input class="field-control search-control" id="category-search" placeholder="Search categories..." value="${esc(categorySearch)}"><span class="muted">${categories.filter(item => !item.archived).length} active</span></div>
      <div class="table-panel"><div class="table-scroll"><table><thead><tr><th>Category</th><th>Products</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>${rows ? "" : emptyTable("No categories found", "Add categories to organize this business's products.")}</div>`;
  }

  function categoryModal(category = null) {
    const business = selectedBusiness();
    if (category) asBusinessRecord(business, category);
    showModal(category ? "Rename category" : "Add category", `<form id="category-form">${field("Category name", "name", category?.name || "", "text", true)}<div class="modal-actions"><button type="button" class="button button-quiet" data-close-modal>Cancel</button><button class="button button-primary" type="submit">${category ? "Save changes" : "Add category"}</button></div></form>`);
    $("#category-form").addEventListener("submit", event => {
      event.preventDefault();
      if (!assertSelectedBusiness(business)) return;
      const name = new FormData(event.currentTarget).get("name").trim();
      if (!name) return toast("Category name cannot be empty.", true);
      if (business.categoryRecords.some(item => item.id !== category?.id && item.name.toLowerCase() === name.toLowerCase())) return toast("That category already exists in this business.", true);
      if (category) {
        asBusinessRecord(business, category);
        const oldName = category.name;
        category.name = name;
        business.products.filter(product => product.category === oldName).forEach(product => { product.category = name; });
        business.categories = business.categories.map(item => item === oldName ? name : item);
      } else {
        business.categoryRecords.push({ id: id("cat"), businessId: business.id, name, archived: false });
        business.categories.push(name);
      }
      if (saveState()) { closeModal(); render(); toast(category ? "Category renamed." : "Category added."); }
    });
  }

  function changeCategoryStatus(category, archived) {
    const business = selectedBusiness();
    asBusinessRecord(business, category);
    category.archived = archived;
    if (saveState()) { render(); toast(archived ? "Category archived." : "Category restored."); }
  }

  function deleteCategory(category) {
    const business = selectedBusiness();
    asBusinessRecord(business, category);
    const used = filteredRecords(business, "products").some(product => product.category === category.name);
    if (used) return toast("This category is assigned to products. Reassign or archive it instead.", true);
    if (!confirm(`Delete the "${category.name}" category?`)) return;
    business.categoryRecords = business.categoryRecords.filter(item => item.id !== category.id);
    business.categories = business.categories.filter(name => name !== category.name);
    if (saveState()) { render(); toast("Category deleted."); }
  }

  function deleteProduct(product) {
    const business = selectedBusiness();
    asBusinessRecord(business, product);
    const used = activeSales(business).some(sale => sale.lines.some(line => line.productId === product.id));
    if (!confirm(`${used ? "This product appears in completed sales. Its historical sales snapshots will be kept. " : ""}Delete ${product.name}?`)) return;
    business.products = business.products.filter(item => item.id !== product.id);
    if (saveState()) { render(); toast("Product deleted."); }
  }

  function deleteExpense(expense) {
    const business = selectedBusiness();
    asBusinessRecord(business, expense);
    if (!confirm(`Delete expense "${expense.description}"? Its linked cash entry will also be removed.`)) return;
    removeLinkedCash(business, "expense", expense.id);
    business.expenses = business.expenses.filter(item => item.id !== expense.id);
    if (saveState()) { render(); toast("Expense deleted."); }
  }

  function deleteCash(transaction) {
    const business = selectedBusiness();
    asBusinessRecord(business, transaction);
    if (transaction.origin) return toast("Integrated cash entries must be changed from their source record.", true);
    if (!confirm(`Delete cash transaction "${transaction.description}"?`)) return;
    business.cashTransactions = business.cashTransactions.filter(item => item.id !== transaction.id);
    if (saveState()) { render(); toast("Cash transaction deleted."); }
  }

  function deletePayable(payable) {
    const business = selectedBusiness();
    asBusinessRecord(business, payable);
    if (payable.stockIntake) {
      const product = business.products.find(item => item.id === payable.stockIntake.productId);
      if (product && product.businessId === business.id && product.currentStock < payable.stockIntake.quantity) {
        return toast("This bill added stock that has since been sold or removed. Adjust inventory before deleting the bill.", true);
      }

      function deleteSupplier(supplier) {
        const business = selectedBusiness();
        asBusinessRecord(business, supplier);
        if (filteredRecords(business, "payables").some(payable => payable.supplierId === supplier.id)) return toast("This supplier has payable history. Keep the supplier record for accurate reports.", true);
        if (!confirm(`Delete supplier "${supplier.name}"?`)) return;
        business.suppliers = business.suppliers.filter(item => item.id !== supplier.id);
        if (saveState()) { render(); toast("Supplier deleted."); }
      }
    }
    if (!confirm(`Delete payable ${payable.invoiceNumber || ""}? Payment history, linked cash entries, and any remaining received stock will be removed.`)) return;
    if (payable.stockIntake) {
      const product = business.products.find(item => item.id === payable.stockIntake.productId);
      if (product && product.businessId === business.id) {
        product.currentStock -= payable.stockIntake.quantity;
        if (product.purchaseCost === payable.stockIntake.unitCost) product.purchaseCost = payable.stockIntake.previousCost;
        business.inventoryMovements.push({ id: id("mov"), businessId: business.id, productId: product.id, type: "purchase-void", quantity: -payable.stockIntake.quantity, date: isoDate(), note: `Deleted supplier invoice ${payable.invoiceNumber || payable.id}` });
      }
    }
    removeLinkedCash(business, "supplier-payment", payable.id);
    const paymentIds = (payable.payments || []).map(payment => payment.id);
    business.cashTransactions = business.cashTransactions.filter(transaction => !(transaction.origin === "supplier-payment" && paymentIds.includes(transaction.sourceId)));
    business.payables = business.payables.filter(item => item.id !== payable.id);
    if (saveState()) { render(); toast("Payable deleted."); }
  }

  function deleteBusiness(business) {
    if (!state.businesses.some(item => item.id === business.id)) return toast("Business not found.", true);
    const phrase = `Delete business "${business.name}" and all its records? This cannot be undone.`;
    if (!confirm(phrase)) return;
    state.businesses = state.businesses.filter(item => item.id !== business.id);
    state.activeBusinessId = state.businesses[0]?.id || null;
    if (saveState()) { renderBusinessSelect(); render(); toast("Business and its records deleted."); }
  }

  function printSale(sale) {
    const business = selectedBusiness();
    asBusinessRecord(business, sale);
    const receiptSettings = business.settings.receipt;
    const lines = sale.lines.map(line => `<tr><td>${esc(line.name)} × ${number(line.quantity)}</td><td>${money(line.unitPrice * line.quantity)}</td></tr>`).join("");
    const address = receiptSettings.showAddress ? esc(business.address || "") : "";
    const contact = receiptSettings.showContact ? esc(business.contact || "") : "";
    const receipt = `<html><head><title>Receipt ${esc(sale.code)}</title><style>body{font:14px Arial;max-width:360px;margin:30px auto;color:#222}h2{text-align:center}p{text-align:center;color:#555}table{width:100%;border-collapse:collapse}td{padding:8px 0;border-bottom:1px solid #ddd}.right{text-align:right}.total{font-weight:bold;font-size:17px}</style></head><body><h2>${esc(business.name)}</h2><p>${esc(receiptSettings.title)}<br>${address}${address && contact ? "<br>" : ""}${contact}<br>Receipt ${esc(sale.code)}<br>${esc(sale.date)}</p><p>Customer: ${esc(sale.customerName || "Walk-in")}</p><table>${lines}<tr><td>Subtotal</td><td class="right">${money(sale.subtotal)}</td></tr><tr><td>Discount</td><td class="right">− ${money(sale.discount)}</td></tr><tr class="total"><td>Total</td><td class="right">${money(sale.total)}</td></tr><tr><td>Received (${esc(sale.paymentMethod)})</td><td class="right">${money(sale.amountReceived)}</td></tr><tr><td>Change</td><td class="right">${money(sale.change)}</td></tr></table><p>${esc(receiptSettings.footer)}</p><script>window.print()<\\/script></body></html>`;
    const win = window.open("", "_blank", "width=500,height=700");
    if (!win) return toast("Allow pop-ups to print a receipt.", true);
    win.document.write(receipt);
    win.document.close();
  }

  function download(filename, content, mime = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; link.download = filename; link.click();
    URL.revokeObjectURL(url);
  }

  function exportReport() {
    const businesses = selectedBusiness() ? [selectedBusiness()] : state.businesses;
    const rows = [["Business", "Date", "Record Type", "Description", "Amount (PHP)", "Details"]];
    for (const business of businesses) {
      for (const sale of activeSales(business).filter(item => dateInRange(item.date, reportStart, reportEnd))) rows.push([business.name, sale.date, "Sale", sale.code, sale.total, sale.lines.map(line => `${line.name} x ${line.quantity}`).join("; ")]);
      for (const expense of filteredRecords(business, "expenses").filter(item => dateInRange(item.date, reportStart, reportEnd))) rows.push([business.name, expense.date, "Expense", expense.description, expense.amount, `${expense.category} · ${expense.status}`]);
      for (const payable of filteredRecords(business, "payables").filter(item => dateInRange(item.invoiceDate, reportStart, reportEnd))) rows.push([business.name, payable.invoiceDate, "Supplier payable", payable.invoiceNumber || payable.description, payable.totalAmount, `Paid ${payable.amountPaid}; balance ${payable.totalAmount - payable.amountPaid}`]);
      for (const transaction of filteredRecords(business, "cashTransactions").filter(item => dateInRange(item.date, reportStart, reportEnd))) rows.push([business.name, transaction.date, transaction.type === "in" ? "Cash In" : "Cash Out", transaction.description, transaction.amount, transaction.origin || "Manual"]);
      for (const restock of filteredRecords(business, "restocks").filter(item => dateInRange(item.date, reportStart, reportEnd))) rows.push([business.name, restock.date, "Inventory restock", restock.invoiceNumber || restock.supplier || restock.id, restock.totalCost, restock.lines.map(line => `${line.name} x ${line.quantity} @ ${line.unitCost}`).join("; ")]);
      for (const investment of filteredRecords(business, "investments")) {
        const investor = filteredRecords(business, "investors").find(item => item.id === investment.investorId);
        rows.push([business.name, investment.startDate, "Investor agreement", investor?.name || "Investor", investment.principal, `${investment.calculation}; maturity ${investment.maturityDate}`]);
        for (const payment of investment.payments || []) if (dateInRange(payment.date, reportStart, reportEnd)) rows.push([business.name, payment.date, `Investor ${payment.kind} payment`, investor?.name || "Investor", payment.amount, payment.method]);
      }
      for (const scheduled of filteredRecords(business, "scheduledPayments").filter(item => dateInRange(item.dueDate, reportStart, reportEnd))) rows.push([business.name, scheduled.dueDate, `Scheduled payment · ${scheduled.status}`, scheduled.description, scheduled.amount, scheduled.method]);
      for (const product of filteredRecords(business, "products")) rows.push([business.name, "", "Inventory", product.name, product.currentStock * product.purchaseCost, `${product.currentStock} ${product.unit} · cost ${product.purchaseCost} · selling ${product.sellingPrice}`]);
      const summary = totals(business, reportStart, reportEnd);
      rows.push([business.name, "", "Financial summary", "Total sales", summary.salesTotal, ""]);
      rows.push([business.name, "", "Financial summary", "Cost of goods sold", summary.cogs, ""]);
      rows.push([business.name, "", "Financial summary", "Gross profit", summary.gross, ""]);
      rows.push([business.name, "", "Financial summary", "Operating expenses", summary.expenseTotal, ""]);
      rows.push([business.name, "", "Financial summary", "Net profit", summary.net, ""]);
      rows.push([business.name, "", "Financial summary", "Cash balance", cashBalance(business), "All-time balance"]);
      rows.push([business.name, "", "Financial summary", "Outstanding supplier payables", openPayables(business), "All-time balance"]);
    }
    const csv = rows.map(row => row.map(value => `"${String(value ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    download(`ledgerleaf-report-${isoDate()}.csv`, "\uFEFF" + csv, "text/csv;charset=utf-8");
    toast("Report exported as CSV.");
  }

  function exportBackup() {
    download(`ledgerleaf-backup-${isoDate()}.json`, JSON.stringify({ ...state, exportedAt: new Date().toISOString(), schemaVersion: 1 }, null, 2), "application/json");
    toast("Backup exported.");
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || !Array.isArray(data.businesses)) throw new Error("Invalid backup format.");
        const businessIds = new Set();
        const collections = ["products", "categoryRecords", "customers", "suppliers", "sales", "expenses", "cashTransactions", "payables", "inventoryMovements", "investors", "investments", "restocks", "scheduledPayments", "reviewedNotifications", "productCostHistory"];
        for (const business of data.businesses) {
          if (!business || typeof business.id !== "string" || !business.id || typeof business.name !== "string" || !business.name.trim() || businessIds.has(business.id)) throw new Error("Backup contains an invalid or duplicate business.");
          businessIds.add(business.id);
          for (const collection of collections) {
            if (business[collection] !== undefined && !Array.isArray(business[collection])) throw new Error(`Backup has an invalid ${collection} list.`);
            for (const record of business[collection] || []) {
              if (!record || record.businessId !== business.id) throw new Error(`Backup contains a ${collection} record assigned to the wrong business.`);
            }
          }
          for (const payable of business.payables || []) {
            if ((payable.payments || []).some(payment => payment.businessId !== business.id)) throw new Error("Backup contains a supplier payment assigned to the wrong business.");
          }
          for (const investment of business.investments || []) {
            if (!(business.investors || []).some(investor => investor.id === investment.investorId)) throw new Error("Backup contains an investment assigned to an unknown investor.");
            if ((investment.payments || []).some(payment => payment.businessId !== business.id)) throw new Error("Backup contains an investor payment assigned to the wrong business.");
          }
        }
        if (data.activeBusinessId && !businessIds.has(data.activeBusinessId)) throw new Error("Backup's selected business ID is not registered.");
        if (!confirm("Importing this backup replaces all LedgerLeaf data in this browser. Continue?")) return;
        state = { businesses: data.businesses, activeBusinessId: data.activeBusinessId || data.businesses[0]?.id || null };
        state.businesses.forEach(ensureCollections);
        if (saveState()) { renderBusinessSelect(); render(); toast("Backup imported."); }
      } catch (error) {
        toast(error.message || "Could not import backup.", true);
      }
    };
    reader.onerror = () => toast("Could not read backup file.", true);
    reader.readAsText(file);
  }

  root.addEventListener("input", event => {
    if (event.target.id === "product-search") { productSearch = event.target.value; renderProducts(); $("#product-search").focus(); $("#product-search").setSelectionRange(productSearch.length, productSearch.length); }
    if (event.target.id === "category-search") { categorySearch = event.target.value; renderCategories(); $("#category-search").focus(); $("#category-search").setSelectionRange(categorySearch.length, categorySearch.length); }
    if (event.target.id === "sales-search") { salesSearch = event.target.value; renderSales(); $("#sales-search").focus(); $("#sales-search").setSelectionRange(salesSearch.length, salesSearch.length); }
    if (event.target.id === "expense-search") { expenseSearch = event.target.value; renderExpenses(); $("#expense-search").focus(); $("#expense-search").setSelectionRange(expenseSearch.length, expenseSearch.length); }
    if (event.target.id === "cash-search") { cashSearch = event.target.value; renderCash(); $("#cash-search").focus(); $("#cash-search").setSelectionRange(cashSearch.length, cashSearch.length); }
  });

  root.addEventListener("change", event => {
    if (event.target.id === "category-filter") { productCategory = event.target.value; renderProducts(); }
    if (event.target.id === "restock-image") analyzeReceiptImage(event.target.files?.[0]);
  });

  document.addEventListener("click", event => {
    const viewButton = event.target.closest("[data-view]");
    if (viewButton && viewButton.classList.contains("nav-link")) return setView(viewButton.dataset.view);
    const viewLink = event.target.closest("[data-view-link]");
    if (viewLink) return setView(viewLink.dataset.viewLink);
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const action = button.dataset.action;
    const business = selectedBusiness();
    const findOwned = collection => {
      const record = business && (business[collection] || []).find(item => item.id === button.dataset.id);
      if (!record) { toast("Record not found in the selected business.", true); return null; }
      try { return asBusinessRecord(business, record); } catch (error) { toast(error.message, true); return null; }
    };
    switch (action) {
      case "add-business": businessModal(); break;
      case "edit-business": { const item = state.businesses.find(row => row.id === button.dataset.id); if (item) businessModal(item); break; }
      case "delete-business": { const item = state.businesses.find(row => row.id === button.dataset.id); if (item) deleteBusiness(item); break; }
      case "switch-business": state.activeBusinessId = button.dataset.id; $("#business-select").value = button.dataset.id; saveState(); setView("dashboard"); break;
      case "add-product": activeBusinessOnly(() => productModal()); break;
      case "edit-product": { const item = findOwned("products"); if (item) productModal(item); break; }
      case "delete-product": { const item = findOwned("products"); if (item) deleteProduct(item); break; }
      case "adjust-stock": { const item = findOwned("products"); if (item) adjustStockModal(item); break; }
      case "add-category": activeBusinessOnly(addCategory); break;
      case "edit-category": { const item = findOwned("categoryRecords"); if (item) categoryModal(item); break; }
      case "archive-category": { const item = findOwned("categoryRecords"); if (item) changeCategoryStatus(item, true); break; }
      case "restore-category": { const item = findOwned("categoryRecords"); if (item) changeCategoryStatus(item, false); break; }
      case "delete-category": { const item = findOwned("categoryRecords"); if (item) deleteCategory(item); break; }
      case "add-investor": activeBusinessOnly(investorModal); break;
      case "add-investment": activeBusinessOnly(() => investmentModal(button.dataset.id || "")); break;
      case "investor-payment": { const item = findOwned("investments"); if (item) investorPaymentModal(item); break; }
      case "investor-history": { const item = findOwned("investments"); if (item) showInvestorHistory(item); break; }
      case "add-scheduled-payment": activeBusinessOnly(scheduledPaymentModal); break;
      case "pay-scheduled": { const item = findOwned("scheduledPayments"); if (item) markScheduledPaid(item); break; }
      case "cancel-scheduled": { const item = findOwned("scheduledPayments"); if (item && confirm(`Cancel "${item.description}"?`)) { item.status = "cancelled"; if (saveState()) render(); } break; }
      case "review-notification": reviewNotification(button.dataset.key); break;
      case "go-payables": setView("payables"); break;
      case "go-expenses": setView("expenses"); break;
      case "go-investors": setView("investors"); break;
      case "add-sale": activeBusinessOnly(() => saleModal()); break;
      case "edit-sale": { const item = findOwned("sales"); if (item) saleModal(item); break; }
      case "void-sale": { const item = findOwned("sales"); if (item) voidSale(item); break; }
      case "print-sale": { const item = findOwned("sales"); if (item) printSale(item); break; }
      case "add-customer": activeBusinessOnly(() => customerModal()); break;
      case "edit-customer": { const item = findOwned("customers"); if (item) customerModal(item); break; }
      case "delete-customer": { const item = findOwned("customers"); if (item) deleteCustomer(item); break; }
      case "add-expense": activeBusinessOnly(() => expenseModal()); break;
      case "edit-expense": { const item = findOwned("expenses"); if (item) expenseModal(item); break; }
      case "delete-expense": { const item = findOwned("expenses"); if (item) deleteExpense(item); break; }
      case "add-supplier": activeBusinessOnly(() => supplierModal()); break;
      case "edit-supplier": { const item = findOwned("suppliers"); if (item) supplierModal(item); break; }
      case "add-payable": activeBusinessOnly(payableModal); break;
      case "pay-payable": { const item = findOwned("payables"); if (item) payPayable(item); break; }
      case "view-payments": { const item = findOwned("payables"); if (item) showPaymentHistory(item); break; }
      case "supplier-payment-receipt":
      case "print-supplier-payment": {
        const payable = findOwned("payables");
        const payment = payable && (payable.payments || []).find(item => item.id === button.dataset.paymentId);
        if (!payment || payment.businessId !== business.id) return toast("Payment not found in this supplier bill.", true);
        if (action === "supplier-payment-receipt") showSupplierPaymentReceipt(payable, payment);
        else printSupplierPaymentReceipt(payable, payment);
        break;
      }
      case "edit-payable": { const item = findOwned("payables"); if (item) editPayableModal(item); break; }
      case "delete-payable": { const item = findOwned("payables"); if (item) deletePayable(item); break; }
      case "delete-supplier": { const item = findOwned("suppliers"); if (item) deleteSupplier(item); break; }
      case "add-cash": activeBusinessOnly(() => cashModal()); break;
      case "edit-cash": { const item = findOwned("cashTransactions"); if (item) item.origin ? toast("Integrated cash entries are edited from their source record.", true) : cashModal(item); break; }
      case "delete-cash": { const item = findOwned("cashTransactions"); if (item) deleteCash(item); break; }
      case "apply-report": reportStart = $("#report-start").value; reportEnd = $("#report-end").value; if (reportStart && reportEnd && reportStart > reportEnd) return toast("Start date must be on or before end date.", true); renderReports(); break;
      case "apply-earnings":
        earningsStart = $("#earnings-start").value; earningsEnd = $("#earnings-end").value;
        if ((earningsStart && !isValidDate(earningsStart)) || (earningsEnd && !isValidDate(earningsEnd)) || (earningsStart && earningsEnd && earningsStart > earningsEnd)) return toast("Enter a valid earnings date range.", true);
        renderEarnings(); break;
      case "earnings-month": earningsStart = `${isoDate().slice(0, 7)}-01`; earningsEnd = isoDate(); renderEarnings(); break;
      case "earnings-previous": {
        const previous = new Date(); previous.setDate(1); previous.setMonth(previous.getMonth() - 1);
        earningsStart = `${previous.getFullYear()}-${String(previous.getMonth() + 1).padStart(2, "0")}-01`;
        earningsEnd = isoDate(new Date(previous.getFullYear(), previous.getMonth() + 1, 0));
        renderEarnings(); break;
      }
      case "clear-report": reportStart = ""; reportEnd = ""; renderReports(); break;
      case "report-today": reportStart = isoDate(); reportEnd = reportStart; renderReports(); break;
      case "report-week": reportStart = startOfWeek(); reportEnd = isoDate(); renderReports(); break;
      case "report-month": reportStart = `${isoDate().slice(0, 7)}-01`; reportEnd = isoDate(); renderReports(); break;
      case "report-year": reportStart = `${isoDate().slice(0, 4)}-01-01`; reportEnd = isoDate(); renderReports(); break;
      case "export-report": exportReport(); break;
      case "print-report": window.print(); break;
    }
  });

  document.addEventListener("change", event => {
    if (event.target.id === "business-select") {
      const value = event.target.value;
      if ($("#modal-root").firstElementChild) closeModal();
      if (value !== "__all__") state.activeBusinessId = value;
      saveState(); $("#all-business-notice").classList.toggle("hidden", value !== "__all__"); render();
    }
  });

  $("#export-data-button").addEventListener("click", exportBackup);
  $("#modal-root").addEventListener("click", event => { if (event.target.closest("[data-close-modal]")) closeModal(); });

  // Keep the add-line action within the active sale form.
  document.addEventListener("click", event => {
    if (event.target.closest('[data-action="add-sale-line"]')) {
      const lineRoot = $("#sale-lines");
      if (!lineRoot) return;
      const products = filteredRecords(selectedBusiness(), "products");
      const row = document.createElement("tr");
      row.innerHTML = `<td><select class="field-control line-product"><option value="">Select product</option>${products.map(product => `<option value="${esc(product.id)}">${esc(product.name)} · ${number(product.currentStock)} ${esc(product.unit)}</option>`).join("")}</select></td><td><input class="field-control line-quantity" type="number" min="0.01" step="0.01" value="1"></td><td><input class="field-control line-price" type="number" min="0" step="0.01" value="0"></td><td class="line-subtotal">${money(0)}</td><td><button type="button" class="button button-danger button-small remove-line">×</button></td>`;
      lineRoot.append(row);
      $(".line-product", row).addEventListener("change", () => { const selected = products.find(product => product.id === $(".line-product", row).value); $(".line-price", row).value = selected ? selected.sellingPrice : 0; $("#sale-form [name=discount]").dispatchEvent(new Event("input")); });
      $(".line-quantity", row).addEventListener("input", () => $("#sale-form [name=discount]").dispatchEvent(new Event("input")));
      $(".line-price", row).addEventListener("input", () => $("#sale-form [name=discount]").dispatchEvent(new Event("input")));
      $(".remove-line", row).addEventListener("click", () => { row.remove(); $("#sale-form [name=discount]").dispatchEvent(new Event("input")); });
      $("#sale-form [name=discount]").dispatchEvent(new Event("input"));
    }
  });

  const importInput = document.createElement("input");
  importInput.type = "file";
  importInput.accept = "application/json,.json";
  importInput.hidden = true;
  importInput.addEventListener("change", () => { if (importInput.files?.[0]) importBackup(importInput.files[0]); importInput.value = ""; });
  document.body.append(importInput);
  $("#export-data-button").insertAdjacentHTML("afterend", '<button class="button button-quiet" id="import-data-button" type="button">Import backup</button>');
  $("#import-data-button").addEventListener("click", () => importInput.click());

  renderBusinessSelect();
  render();
})();
