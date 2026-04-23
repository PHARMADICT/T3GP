/*
 * Main application logic for the Pharmacy Expiry Tracker PWA.
 *
 * This script loads a master product list, allows users to scan barcodes
 * (including GS1 DataMatrix with GTIN, expiry and batch data) using the
 * device camera, or manually look up a product by its internal code or
 * GTIN. Scan results are parsed and matched against the product list,
 * displaying details such as name, description, batch and expiry information.
 */

// Dynamically import the ZXing library. Using a dynamic import ensures the
// module is downloaded only when needed and makes the file cacheable by the
// service worker.
import { BrowserMultiFormatReader } from 'https://unpkg.com/@zxing/library@0.21.0?module';

// DOM elements
const startBtn = document.getElementById('start-scan');
const stopBtn = document.getElementById('stop-scan');
const manualInput = document.getElementById('manual-code');
const manualSubmit = document.getElementById('manual-submit');
const videoEl = document.getElementById('video');
const resultEl = document.getElementById('result');

// Application state
// Product list loaded from products.json or fallback to the embedded array below.
let products = [];

// Fallback embedded product list. In case fetching products.json fails (for
// example when running the app directly from a file:// URL), this array will
// ensure that manual lookups still work. The data here mirrors the contents
// of products.json.
const embeddedProducts = [
  {
    gtin: '08901234567890',
    internal_code: 'RMS123456',
    name: 'Paracetamol 500 mg Tablet',
    description:
      'Analgesic and antipyretic used to relieve mild to moderate pain and reduce fever.',
    expiry: '2026-12-31',
    batch: 'BATCH123',
    supplier: 'HealthPharma Co.'
  },
  {
    gtin: '08901234567901',
    internal_code: 'RMS987654',
    name: 'Amoxicillin 250 mg Capsule',
    description:
      'Broad-spectrum antibiotic used to treat a variety of bacterial infections.',
    expiry: '2025-08-20',
    batch: 'BATCH567',
    supplier: 'MedPlus Pharmaceuticals'
  },
  {
    gtin: '08901234567891',
    internal_code: 'RMS456789',
    name: 'Ibuprofen 400 mg Tablet',
    description:
      'Non‑steroidal anti‑inflammatory drug (NSAID) used to reduce inflammation and pain.',
    expiry: '2024-07-15',
    batch: 'BATCH999',
    supplier: 'MediCare Supplies'
  },
  {
    gtin: '08901234567892',
    internal_code: 'RMS112233',
    name: 'Cetirizine 10 mg Tablet',
    description:
      'Second‑generation antihistamine used to treat allergy symptoms such as sneezing and runny nose.',
    expiry: '2027-01-30',
    batch: 'BATCH321',
    supplier: 'PharmaOne Industries'
  }
];
let reader = null;
let scanning = false;

// Load the master product list from the JSON file
async function loadProducts() {
  try {
    const response = await fetch('products.json');
    if (response.ok) {
      products = await response.json();
    } else {
      throw new Error('Non-OK response');
    }
  } catch (err) {
    // If fetching the JSON fails (e.g. due to running from file://),
    // use the embedded fallback list.
    console.warn('Failed to load products.json; using embedded products.');
    products = embeddedProducts;
  }
}

// Helper: format ISO date string to a friendly format (YYYY-MM-DD)
function formatDate(dateStr) {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (isNaN(date)) return dateStr;
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Helper: compute expiry status relative to current date
function getExpiryStatus(expiryDateStr) {
  if (!expiryDateStr) return { status: 'unknown', label: 'Unknown' };
  const today = new Date();
  const expiry = new Date(expiryDateStr);
  const diff = expiry - today;
  const days = diff / (1000 * 60 * 60 * 24);
  if (days < 0) return { status: 'expired', label: 'Expired' };
  if (days <= 90) return { status: 'expiring-soon', label: 'Expiring soon' };
  return { status: 'valid', label: 'Valid' };
}

// Parse GS1 strings containing AI codes such as 01 (GTIN), 17 (expiration) and
// 10 (batch/lot). This function attempts to extract those values from a raw
// string as defined in the GS1 specification. It supports both human-readable
// forms (e.g. (01)09521101530001(17)210119(10)AB-123) and raw strings where
// separator characters (ASCII GS) are used between variable length fields.
function parseGs1(raw) {
  const result = {};
  if (!raw) return result;
  // Remove parentheses and whitespace for easier parsing
  let data = raw.replace(/[()\s]/g, '');
  // Replace the group separator (ASCII 29) with a placeholder for splitting
  const GS = String.fromCharCode(29);
  data = data.replace(new RegExp(GS, 'g'), GS);
  let i = 0;
  const len = data.length;
  while (i < len - 1) {
    // Skip non-digit characters
    if (data[i] < '0' || data[i] > '9') {
      i++;
      continue;
    }
    const ai = data.substr(i, 2);
    i += 2;
    switch (ai) {
      case '01':
        // GTIN is 14 digits long
        result.gtin = data.substr(i, 14);
        i += 14;
        break;
      case '17':
        // Expiration date in YYMMDD
        const yymmdd = data.substr(i, 6);
        i += 6;
        const yy = parseInt(yymmdd.substr(0, 2), 10);
        const mm = parseInt(yymmdd.substr(2, 2), 10);
        const dd = parseInt(yymmdd.substr(4, 2), 10);
        const year = yy < 50 ? 2000 + yy : 1900 + yy;
        // Construct ISO date string
        result.expiry = `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
        break;
      case '10':
        // Batch/lot number: variable length up to 20 characters. Read until
        // reaching a group separator or another AI.
        let batch = '';
        while (i < len) {
          const ch = data[i];
          // Stop at group separator
          if (ch === GS) {
            i++;
            break;
          }
          // Look ahead for a 2-digit AI (starting with a digit) to terminate
          const nextAi = data.substr(i, 2);
          if (/^\d{2}$/.test(nextAi) && ['01','17','21','11','15'].includes(nextAi)) {
            break;
          }
          batch += ch;
          i++;
        }
        result.batch = batch;
        break;
      default:
        // For other application identifiers, skip characters until next GS or AI
        while (i < len) {
          const ch = data[i];
          if (ch === GS) {
            i++;
            break;
          }
          // If two digits ahead look like another AI, break
          const nextAi2 = data.substr(i, 2);
          if (/^\d{2}$/.test(nextAi2) && ['01','17','10','21','11','15'].includes(nextAi2)) {
            break;
          }
          i++;
        }
        break;
    }
  }
  return result;
}

// Display product information in the result section
function displayResult({ product, scannedCode, expiry, batch }) {
  let html = '';
  if (!product) {
    html += `<h2>Unknown Product</h2>`;
    html += `<p>Code: <strong>${scannedCode}</strong></p>`;
    if (expiry) {
      html += `<p>Expiry date encoded: ${formatDate(expiry)}</p>`;
    }
    if (batch) {
      html += `<p>Batch number encoded: ${batch}</p>`;
    }
    html += `<p>This code was not found in the master database.</p>`;
  } else {
    html += `<h2>${product.name}</h2>`;
    html += `<p>${product.description}</p>`;
    html += `<table>`;
    html += `<tr><td><strong>Internal code:</strong></td><td>${product.internal_code}</td></tr>`;
    html += `<tr><td><strong>GTIN:</strong></td><td>${product.gtin}</td></tr>`;
    // Determine expiry: prefer encoded expiry if present, otherwise stored expiry
    const expiryDate = expiry || product.expiry;
    const status = getExpiryStatus(expiryDate);
    html += `<tr><td><strong>Expiry date:</strong></td><td>${formatDate(expiryDate)} <span class="status-label ${status.status}">${status.label}</span></td></tr>`;
    // Determine batch: prefer encoded batch if present
    const batchNo = batch || product.batch;
    html += `<tr><td><strong>Batch number:</strong></td><td>${batchNo || 'N/A'}</td></tr>`;
    html += `<tr><td><strong>Supplier:</strong></td><td>${product.supplier}</td></tr>`;
    html += `</table>`;
    if (scannedCode && scannedCode !== product.gtin && scannedCode !== product.internal_code) {
      // If scanned code was GS1 or other, show raw code
      html += `<p>Scanned code: <strong>${scannedCode}</strong></p>`;
    }
  }
  resultEl.innerHTML = html;
}

// Handle a scanned or manually entered code
function handleCode(code) {
  if (!code) return;
  // Try to parse GS1 DataMatrix or QR if contains parentheses or AI codes
  const gs1 = parseGs1(code);
  let gtin = gs1.gtin || '';
  let expiry = gs1.expiry;
  let batch = gs1.batch;
  let product = null;
  if (gtin) {
    product = products.find((p) => p.gtin === gtin);
  } else {
    // Not GS1; look up by GTIN or internal code
    product = products.find((p) => p.gtin === code || p.internal_code === code);
    gtin = code;
  }
  displayResult({ product, scannedCode: code, expiry, batch });
}

// Start scanning using ZXing. Uses the rear-facing camera if available.
async function startScanning() {
  if (scanning) return;
  scanning = true;
  startBtn.disabled = true;
  stopBtn.disabled = false;
  resultEl.innerHTML = '<p>Scanning… Point the camera at a barcode or QR/GS1 code.</p>';
  try {
    if (!reader) reader = new BrowserMultiFormatReader();
    // Start decoding from video stream; facingMode 'environment' selects rear camera on mobile
    await reader.decodeFromConstraints(
      {
        audio: false,
        video: { facingMode: 'environment' }
      },
      videoEl,
      (result, error) => {
        if (result) {
          handleCode(result.getText());
          // After a successful scan, stop scanning automatically
          stopScanning();
        }
        // Errors are ignored here; ZXing will continue scanning
      }
    );
  } catch (err) {
    console.error(err);
    resultEl.innerHTML = '<p>Unable to access camera. Please grant permission or try manually entering a code.</p>';
    scanning = false;
    startBtn.disabled = false;
    stopBtn.disabled = true;
  }
}

// Stop scanning and release the camera
function stopScanning() {
  if (!scanning) return;
  scanning = false;
  startBtn.disabled = false;
  stopBtn.disabled = true;
  if (reader) {
    reader.reset();
  }
  // Hide the video preview when not scanning
  videoEl.srcObject = null;
}

// Register service worker on page load
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('service-worker.js')
      .catch((err) => console.error('Service worker registration failed', err));
  });
}

// Event listeners
startBtn.addEventListener('click', () => startScanning());
stopBtn.addEventListener('click', () => stopScanning());
manualSubmit.addEventListener('click', () => {
  const code = manualInput.value.trim();
  if (code) handleCode(code);
});
manualInput.addEventListener('keypress', (e) => {
  if (e.key === 'Enter') {
    manualSubmit.click();
  }
});

// Load products on initialisation
loadProducts();