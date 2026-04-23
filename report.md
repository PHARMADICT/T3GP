# Pharmacy Expiry Tracker PWA

## Overview

Pharmacies routinely track the expiry dates and batch/lot numbers of medicines.  A **progressive web app (PWA)** can provide these features without requiring users to install a native application.  A pharmacy employee can use the app on any modern browser to scan barcodes or QR codes, look up products in a local database, and view expiry information.  Because a PWA uses service‑worker caching, it continues to work offline – ideal for hospitals or storerooms with limited connectivity.

### Why a PWA?

* **Cross‑platform:** PWAs run on any device with a modern browser.  There is no need to build separate iOS, Android and desktop apps.
* **Offline capable:** Service workers cache the app shell and data.  Once loaded, the app works offline and synchronises data when connectivity returns.
* **Easy deployment:** A PWA is just a set of static files that can be hosted on GitHub Pages or any web server.  Updates are delivered instantly when the files are updated.

## Barcode and GS1 DataMatrix scanning

### Supported barcode formats

Pharmaceutical packages typically include one or more of the following symbologies:

* **Linear (1D) barcodes** – for example Code 128 or GS1‑128.  They often encode an internal product code or a Global Trade Item Number (GTIN).  The Scanbot blog notes that libraries like ZXing support many 1D symbologies, including UPC/EAN variants, Code 39 and Code 128【680434816950996†L158-L200】.
* **QR codes / DataMatrix (2D)** – GS1 DataMatrix or GS1 QR Code encode multiple data elements in one symbol.  A GS1 code includes application identifiers such as **01** (GTIN), **17** (expiry date) and **10** (batch/lot number).  A Microsoft learn article explains that a GS1 bar code containing `(01) 09521101530001 (17) 210119 (10) AB-123` holds the GTIN, expiry date and batch number respectively【117988149729749†L115-L132】.  The same article notes that each element has either a fixed length (GTIN and expiry) or variable length (batch), and variable‑length elements must be separated by a special group separator character【117988149729749†L115-L139】.

### Choosing a scanning library

There are two ways to read barcodes in the browser:

1. **Barcode Detection API (native, Fugu project).**  Modern Chromium browsers expose `window.BarcodeDetector` for decoding codes directly from video frames.  However, the API has limited support (mainly Chromium on Android/macOS) and is experimental【22550664348018†L30-L71】.  For cross‑platform support, a fallback library is needed.
2. **JavaScript barcode libraries (ZXing, Quagga2, html5‑qrcode, etc.).**  These libraries process frames from a camera stream and decode multiple 1D/2D formats.  The Scanbot blog compares popular options and observes that **ZXing** and its ports support a wide range of barcodes but are no longer actively developed【680434816950996†L109-L139】.  **Quagga2** focuses on 1D codes and offers basic UI support【680434816950996†L158-L199】.  **html5‑qrcode** provides a ready‑made UI but is also in maintenance mode【680434816950996†L203-L254】.  For this project, we use **ZXing’s browser port** (`@zxing/library`) because it supports both 1D and 2D codes and exposes a simple API for scanning from a video stream.

### Parsing GS1 DataMatrix codes

GS1 DataMatrix codes begin with a Function 1 (FNC1) character that signals the start of GS1 data.  Data elements follow as pairs of **Application Identifiers (AI)** and values.  The Microsoft article explains that AI 01 is always 14 digits long and identifies the GTIN【117988149729749†L115-L132】.  AI 17 holds a 6‑digit expiry date in *YYMMDD* format【117988149729749†L118-L132】, while AI 10 holds a variable‑length batch/lot number, up to 20 alphanumeric characters【117988149729749†L123-L132】.  Variable‑length elements are terminated either by a group‑separator (ASCII 29) or by the start of another AI【117988149729749†L134-L139】.  Our parser therefore scans the raw data string, recognising AI 01, AI 17 and AI 10 and extracting the corresponding fields.

## PWA implementation

### Folder structure

The PWA consists of static files that can be hosted on any web server or GitHub Pages:

```
pharmacy-expiry-pwa/
├── index.html        # main HTML page
├── style.css         # styles for layout and responsiveness
├── app.js            # application logic (barcode scanning & lookup)
├── products.json     # master product database (sample data)
├── manifest.json     # PWA manifest (name, icons, theme colour)
├── service-worker.js # service worker for offline caching
└── icon.png          # app icon displayed on home screen
```

### User interface

The user interface provides:

* A **Start Scan** button to open the camera and scan a barcode or GS1 DataMatrix.
* A **Stop Scan** button to stop the camera stream.
* A **manual entry field** to enter an internal product code (RMS) or GTIN when a camera is unavailable.
* A **video preview** area showing the camera feed with a hint reminding the user to align the code within the frame.
* A **results section** that displays the product name, description, GTIN, internal code, expiry date (with status: valid, expiring soon, expired), batch number and supplier.  If the scanned code is not in the database, the app still shows any embedded expiry/batch information.

### Barcode scanning logic

1.  On load, the app registers a service worker (if supported) and loads the product list from `products.json`.  When running directly from a `file://` URL, browsers often disallow fetching local JSON files due to security policies.  To avoid blank results, a **fallback list** embedded in the `app.js` file is used when loading the external JSON fails.
2.  When the user clicks **Start Scan**, the app creates a `BrowserMultiFormatReader` from `@zxing/library` and requests the rear‑facing camera via `decodeFromConstraints()`.  ZXing continuously decodes frames from the video stream and calls the callback with a result whenever a code is detected【101197285151425†L115-L145】.
3.  When a code is detected, the callback stops scanning and passes the decoded text to a handler.  The handler:
   * Checks whether the string contains GS1 AI codes (01/17/10).  If so, it extracts the GTIN, expiry and batch using the parser described earlier.
   * Searches the product list for a matching GTIN or internal code.  If found, it combines the stored product information with any expiry or batch values parsed from the code.  If not found, the app still displays the scanned code and any expiry/batch information.
   * Calculates the expiry status by comparing the expiry date with the current date: expired (past date), expiring soon (within 90 days) or valid, and displays a colour‑coded label.
4.  Users can also manually enter a code and press **Lookup**.  This triggers the same lookup logic without activating the camera.

### Offline support

A **service worker** caches the app shell and static assets during the install phase.  Subsequent visits load the app from the cache, even when offline.  Network requests are performed for external resources (e.g., the ZXing module on unpkg.com) to ensure the latest version when online.  Because the product database is a static JSON file and a fallback list is embedded, the app remains functional offline.

### Deployment to GitHub Pages

1.  Create a new GitHub repository (for example `pharmacy-expiry-pwa`) and add the files listed above.
2.  Commit and push to the `main` branch.
3.  In the repository’s settings under **Pages**, choose the **main** branch and the root directory (`/`) as the source.  GitHub will build and serve the PWA at `https://<username>.github.io/pharmacy-expiry-pwa/` after a few minutes.
4.  When the PWA loads, browsers such as Chrome and Edge will offer an **Install** button in the address bar or menu.  Installing the app adds it to the device’s home screen and enables offline use.

### Customising the product database and policies

The sample `products.json` file contains four medicines with dummy codes, names, expiry dates, batch numbers and suppliers.  In a real deployment, replace these entries with your pharmacy’s master inventory.  Each product should have:

* **gtin:** 14‑digit Global Trade Item Number, matching the AI 01 value encoded in GS1 DataMatrix or printed under linear barcodes.
* **internal_code:** your internal RMS or stock code printed on the label.
* **name / description:** product name and optional description for staff reference.
* **expiry:** ISO 8601 date (`YYYY-MM-DD`) representing the product’s expiry.  If the code itself encodes a different expiry (for example if it has changed after repackaging), the encoded value takes precedence.
* **batch:** batch or lot number.
* **supplier:** name of the supplier.

Optionally, you can add other fields (for example manufacturer or storage conditions) and extend the UI accordingly.

## References

* **GS1 Application Identifiers:** The GS1 standard uses application identifiers to encode data such as GTIN (AI 01), expiration date (AI 17) and batch number (AI 10).  The Microsoft Dynamics 365 documentation shows that `(01) 09521101530001 (17) 210119 (10) AB-123` encodes a GTIN, expiry date and batch number, and notes that variable‑length elements like the batch must be separated by a group separator or placed last【117988149729749†L115-L139】.
* **ZXing scanning API:** A guide on scanning barcodes in React applications demonstrates how to use `BrowserMultiFormatReader` from `@zxing/library` and its `decodeFromConstraints` method to continuously decode frames from the video stream【101197285151425†L115-L145】.
* **Barcode library comparison:** Scanbot’s overview compares ZXing, QuaggaJS and html5‑qrcode, noting the range of supported symbologies and the maintenance status of each library【680434816950996†L109-L139】【680434816950996†L158-L200】.  These insights helped select ZXing for this project.
* **GS1 DataMatrix guidelines:** The GS1 DataMatrix guideline lists the standard application identifiers used in healthcare supply chains – including AI (01) for GTIN, AI (17) for expiry date and AI (10) for batch number – and emphasises that GTIN combined with expiry and batch enables traceability and ensures expired products are not administered【979309627676717†L4367-L4396】.

---

This PWA demonstrates how a pharmacist can quickly implement an expiry tracking tool using web technologies.  By leveraging open standards (GS1 barcodes), open source libraries (ZXing) and PWA capabilities, the app provides a modern, offline‑capable alternative to proprietary scanners and desktop software.