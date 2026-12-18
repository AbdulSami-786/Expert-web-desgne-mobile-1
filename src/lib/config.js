// ============================================================================
// App configuration
// ============================================================================
//
// backend: 'local'  — runs entirely in the browser (localStorage), no setup.
//                     Use this to explore/demo the dashboard immediately.
//
//          'sheets' — talks to your deployed Google Apps Script Web App,
//                     which reads/writes your Google Sheet (the real database
//                     described in the PRD).
//
// TO GO LIVE ON GOOGLE SHEETS:
//   1. Follow apps-script/SETUP.md (creates the Sheet + deploys the Web App).
//   2. Paste the deployment URL into appsScriptUrl below.
//   3. Change backend to 'sheets'.
//
// Nothing else in the app changes — every screen calls the same api methods.
// ============================================================================

// True inside the Windows desktop app (Electron), false in a normal browser.
export const IS_DESKTOP =
  typeof navigator !== 'undefined' && /\bElectron\//.test(navigator.userAgent || '');

// Your deployed Apps Script Web App URL (the Google Sheet backend) for THIS customer.
// Open this link in a browser: it must show version 1.17.0 and list "notes", "lossSupplier", "transferService", "mobileBalance", "bulkCleanup", "addOldSales" and "deleteAsset" among the features. If it shows an older version the Sheet script is still the old Code.gs: paste apps-script/Code.gs into Apps Script and deploy a NEW version first.
// (The previous customer's deployment URLs were removed from here so the two shops cannot be mixed up.)
const SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzFVxymRYRcDrhlFxGnBTBeBkhyvmk0q3yXOxriI0u0OHZ-vMi3oSCduG3KScETiq-R/exec';

// Subscription control. The license server is a standalone Apps Script Web App (see
// scratchpad/license-server.gs); it answers { found, locked, expiresAt, warnDays, ... } for the
// Client ID below. To stop or reopen this shop: open that Apps Script project, flip `locked` for
// this Client ID, then Deploy -> Manage deployments -> pencil -> Version: New version -> Deploy.
const LICENSE_URL =
  'https://script.google.com/macros/s/AKfycbzv39-rC09806VULB8p4FSgz_oTHYpcaWvjPIbQYBe7ek6UpG5Ap7SVCEiXb7dnd2mE/exec';
const LICENSE_CLIENT_ID = 'expertwebs-clientA';

// Google Sheets sync login. Leave both empty to keep offline-first sync off.
// Anything written here is compiled into the program, so anyone who has the
// program or the website can read it.
const SYNC_USERNAME = '';
const SYNC_PASSWORD = '';

// Offline-first desktop mode needs a stored sync login (see above).
const HAS_SYNC_AUTH = Boolean(SYNC_USERNAME);

export const CONFIG = {
  // 'sheets' — reads and writes the Google Sheet directly. Everyone signs in
  //            with their own dashboard login, and the website and the desktop
  //            program share the same data and the same users. Bills and
  //            payments still survive a brief outage (api.js queues those two
  //            and replays them).
  //
  // 'local'  — everything is saved on this computer / browser. Used when:
  //              - SCRIPT_URL above is empty (there is no Sheet to talk to), or
  //              - this is the desktop program AND a sync login is set above:
  //                it then works with no internet at all and sync.js uploads
  //                and downloads in the background.
  backend: (!SCRIPT_URL || (IS_DESKTOP && HAS_SYNC_AUTH)) ? 'local' : 'sheets',

  appsScriptUrl: SCRIPT_URL,

  // Monthly-maintenance subscription (admin-dashboard/ controls it).
  //   licenseUrl      — the deployed LICENSE SERVER Web App (admin-dashboard/license-server/Code.gs)
  //   licenseClientId — this shop's Client ID, shown in the Admin Dashboard after you add the client
  // Leave either one empty and the dashboard is never locked (no subscription check at all).
  licenseUrl: LICENSE_URL,
  licenseClientId: LICENSE_CLIENT_ID,

  // Google Sheets sync credentials (empty = sync off).
  sheetsAuth: {
    username: SYNC_USERNAME,
    password: SYNC_PASSWORD,
  },

  // Shown in the sidebar/top bar before Settings is saved.
  defaultShopName: 'Expert Webs Designs',

  // Where the dashboard is deployed, used to build shareable party links.
  //
  // Hard-coded on purpose. A share link is pasted into WhatsApp and opened on
  // someone else's phone, so it has to point at the live site no matter where
  // it was generated. Built from window.location instead, a link copied while
  // running locally would read "http://localhost:5173/..." and open nothing on
  // the customer's phone.
  //
  // Set to the live site so a link made ANYWHERE opens: in the desktop program (whose own address is
  // a file:// path, no use to anyone else), on localhost while developing, or on the website itself.
  //
  // No trailing slash. Leave empty to fall back to the current address (only sensible for a site
  // that is itself reachable from the customer's phone).
  publicUrl: 'https://expert-webs-designe-1.vercel.app',

  // Seed the local backend with demo data so the dashboard is not empty
  // on first run. Set false for a clean start with your own data.
  seedDemoData: false,
};

// Payment methods available out of the box. Custom methods are added in
// Settings and merged with these at runtime (FR-7 / FR-54).
export const DEFAULT_METHODS = ['Cash', 'JazzCash', 'EasyPaisa', 'HBL Bank', 'Cheque'];

// Units offered when creating an item (Plan 3.3).
export const UNITS = ['Piece', 'KG', 'Carton', 'Box', 'Dozen', 'Litre', 'Bag', 'Packet'];

export const EXPENSE_CATEGORIES = [
  'Rent', 'Utilities', 'Electricity', 'Transport', 'Salaries', 'Stock Loss',
  'Supplies', 'Maintenance', 'Tea & Food', 'Miscellaneous',
];

export const STOCK_LOSS_REASONS = ['Damaged', 'Expired', 'Lost', 'Other'];

export default CONFIG;
