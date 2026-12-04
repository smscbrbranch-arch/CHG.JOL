# LedgerLeaf

LedgerLeaf is a standalone, browser-based multi-business management app. Open
`index.html` in a current desktop browser; no package installation or server is
required.

## Windows desktop executable

Double-click `LedgerLeaf.exe` to open the app in a dedicated Microsoft Edge
window. Google Chrome is used if Edge is unavailable. The executable contains
copies of the app files; when they are not alongside the executable, it extracts
them to `%LOCALAPPDATA%\LedgerLeaf\Desktop`.

Keep the executable beside `index.html`, `app.js`, and `styles.css` to use the
existing app files and preserve the same browser file location. Running from a
different folder or copying only the executable uses the extracted app folder,
which may have separate browser-local data. The app still saves records in the
browser and does not include a database or server.

## Features

- Independent business profiles and opening cash balances, with an optional
  consolidated, read-only dashboard.
- Business-scoped products, categories, customers, suppliers, sales, expenses,
  payables, inventory movements, and cash transactions.
- Product category management with rename, archive/restore, usage checks,
  searchable suggestions, and per-business category lists.
- Inventory adjustments, low-stock indicators, and stock intake from supplier
  bills. Sales snapshot each item's sale price and purchase cost.
- Receipt-assisted stock intake with an explicit review step. OCR is attempted
  only through a supported local browser API; otherwise receipt details can be
  entered manually. Images are not uploaded or saved. Restocks update stock and
  future product cost, while their cash/payment records remain separately
  recorded to avoid duplicates.
- Multi-line sales, payment methods, receipts, voids, and automatic stock/cash
  updates for cash sales.
- Supplier payment history, partial payments, overdue indicators, and optional
  product stock intake. Recording a supplier payment automatically creates a
  business-scoped payment receipt containing supplier and invoice details,
  payment method, reference, amount, and before/after balances. Receipts open
  for review immediately, can be printed or saved as PDF, and remain available
  from the bill's payment history and the Receipt Maker. Initial payments
  entered while recording a bill also generate receipts.
- Investor profiles and agreements with fixed-term, simple monthly, or custom
  earnings calculations, due dates, and payment history. Principal and investor
  payouts are not treated as sales or operating expenses; actual cash funding
  and cash payments are recorded separately.
- Business-scoped due reminders for unpaid expenses, supplier bills, investor
  agreements, and scheduled obligations. Cash scheduled payments are recorded
  once when marked paid.
- Cash flow, profit summaries, date-range reports, CSV export, and print-to-PDF
  through the browser's print dialog.
- Monthly and custom-period earnings summaries, business-specific expense and
  payment lists, product custom fields, and configurable receipt preview and
  printing.
- JSON backup export/import.

Supplier payment receipts document payments recorded in LedgerLeaf; they are
not supplier-issued official receipts or tax invoices.

Older local business records remain readable with defaults for the added
collections. Export a backup before using a newer version.

## Data and security

Records are saved in this browser's local storage and are not sent to a server.
Use **Export backup** regularly; clearing browser site data removes the local
records. A JSON backup can be imported from **Import backup**.

This standalone version has no server database, login, multi-user access,
permission system, or cross-device synchronization. Browser-local storage is
not suitable as the only copy of critical financial records or as an access
control boundary. For production use, move persistence and authorization to a
secured backend and take regular backups.
