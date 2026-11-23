# Supervisor-Only Internship Submission — Licensing Reassessment

Prepared 2026-11-23. **Technical reading of the licence texts, not legal advice. No SSPL approval has been given or assumed.** The package stays labelled NOT FOR DISTRIBUTION until the owner completes the items in §5.

> **Superseded for MongoDB (owner decision, 2026-11-23).** The v1.0.0 ZIP does **not** contain `mongod.exe`. The launcher downloads MongoDB from MongoDB's official server on first start and verifies its SHA-256 (see `PHASE-11-LICENSING-DECISIONS.md` §A, first row, and `portable/licenses/MONGODB.txt`). Situation B below, and the source-archive options in §2, describe the earlier bundled model. They no longer apply to the ZIP. No MongoDB source archive is distributed. Sections 3 onwards (brotli and dfa, the project's own terms) still apply.

Scope set by the owner: one Windows 11 x64 ZIP, given to one internship supervisor for evaluation. Private repository, no public GitHub Release, not commercial, no paid code signing.

## 1. MongoDB Community Server 8.0.38 (SSPL v1)

The full text ships in `runtime\mongodb\LICENSE-Community.txt`; the quotations below are taken from it. The SSPL has **no exemption for academic, non-commercial or free use.** What matters is the *act*: running, copying to someone else, publishing, or offering as a service.

| Situation | What SSPL says | Obligations |
|---|---|---|
| **A. Private evaluation**: you run the app on your own computer | Running is excluded from "propagate" (§0: "except executing it on a computer or modifying a private copy"). §2 lets you run unmodified copies. | None beyond accepting the licence for your own use. |
| **B. Giving the ZIP to your supervisor** | This is **conveying** (§0: "any kind of propagation that enables other parties to make or receive copies"). `mongod.exe` is object code, so §4 and §6 apply. | (1) §4: keep the copyright, licence and no-warranty notices intact, and give the recipient a copy of the licence. (2) §6: make the **Corresponding Source** available by one of the methods §6a-e (see §2 below). (3) Downstream recipients automatically receive the licence from MongoDB (§10); you may not add further restrictions on *MongoDB's* code. |
| **C. Publishing the ZIP publicly** (public Release, website, public repository) | Still conveying, to everyone. | The same §4 and §6 duties, toward every recipient. The owner has ruled this out. |
| **D. Making MongoDB available to others over a network** | §13 applies if "the functionality of the Program … [is made] available to third parties as a service", including "enabling third parties to interact with the functionality … remotely through a computer network". | Release the **Service Source Code** to everyone at no charge under SSPL. That covers the source of *all* programs used to offer the service (management software, UIs, APIs, backup software and so on), so it could reach this application's own code. **This package is designed not to do this:** `mongod` and the app listen on `127.0.0.1` only, with authentication, and nothing is reachable from other computers (0 non-loopback connections measured). The supervisor running it on their own computer for themselves is situation B, not D. If anyone changed it to serve other users over a network, §13 would need separate review. |

Whether shipping the proprietary application next to SSPL `mongod.exe` affects the application's terms is a legal interpretation: they are separate programs that talk over a local connection. I make no conclusion on it here.

## 2. Source availability options for situation B (§6)

| Method | Text in §6 | Fit for a ZIP given to the supervisor |
|---|---|---|
| **6d: access from the same place**, with source possibly "on a different server (operated by you or a third party) … provided you maintain clear directions next to the object code" and "you remain obligated to ensure that it is available" | Fits a downloaded or copied ZIP. MongoDB, Inc. publishes the exact source at tag `r8.0.38` (tag object `2c373b049dbafc60686f1353c9de6e724d7a1f97`, commit `11d6674e73e4b36060314e68d7a12656d6a12aab`; source archive `https://github.com/mongodb/mongo/archive/refs/tags/r8.0.38.tar.gz`, reachable on 2026-11-23). | **Recommended.** Put clear directions next to `mongod.exe` (the source file below). Keep your own saved copy of the source archive, so that you can still provide it if MongoDB's copy ever disappeared. |
| **Hand the source over with the ZIP**: the source archive given to the supervisor together with the ZIP (same share, USB drive or email link) | The most self-contained option; satisfies §6 directly. | Optional. Adds a file of more than 100 MB. |
| **6b/6c: written offer** (the current `MONGODB-SOURCE-OFFER.txt`) | 6b is for "a physical product"; 6c is only for people who themselves *received* an offer. | Weaker fit for a ZIP; it needs a contact valid for 3 years. **Not recommended any more.** |

No modification was made to MongoDB, so there are no §5 "modified version" duties. Debug symbols and the other MongoDB tools are left out; `mongod.exe` is the unmodified official file (SHA-256 checked).

### Proposed replacement for `portable/licenses/MONGODB-SOURCE-OFFER.txt` (draft, not applied)

```
MongoDB Community Server - licence and Corresponding Source
============================================================
This package contains an unmodified copy of mongod.exe from MongoDB Community
Server 8.0.38 for Windows x64, taken from MongoDB's official archive
mongodb-windows-x86_64-8.0.38.zip
(SHA-256 85147ae32f9bb9a2e5a0a3875b0ffcc4423ab7a49bc4f75cb4bbc9811883d3de).
Debug symbols and the other MongoDB tools are not included.

Licence: Server Side Public License, version 1. The licence text and MongoDB's
notices (MPL-2, THIRD-PARTY-NOTICES) are in runtime\mongodb\ and apply to that
software only. The terms of the Smart Meter Platform itself are in
licenses\APPLICATION-TERMS.txt.

Corresponding Source for this exact version (published by MongoDB, Inc.):
    https://github.com/mongodb/mongo/tree/r8.0.38
    https://github.com/mongodb/mongo/archive/refs/tags/r8.0.38.tar.gz
    (tag r8.0.38: tag object 2c373b049dbafc60686f1353c9de6e724d7a1f97, commit 11d6674e73e4b36060314e68d7a12656d6a12aab)
If these links stop working, Vipul Ojha will provide the same source on request.

The database runs only on this computer (127.0.0.1) and is not offered to
other people as a network service.
```

## 3. brotli 1.3.3 and dfa 1.2.0

| Evidence | brotli 1.3.3 | dfa 1.2.0 |
|---|---|---|
| npm registry metadata | `"license": "MIT"`, author Devon Govett, maintainer and publisher `devongovett` | Same |
| Released source | gitHead `e36051345f6d27a56e5f39ea70d2f789b8574046` (commit exists) | gitHead `3f5e603e5082caedabefefdf53e8a6ca3111e966` (commit exists) |
| Repository | `devongovett/brotli.js`, now `foliojs/brotli.js` (only branch `master`) | `devongovett/dfa`, now `foliojs/dfa` (only branch `master`) |
| Licence file at the release commit or on `master` | None (`LICENSE`, `LICENSE.md`, `license` all 404) | None |
| README in the package | "## License / MIT" | "## License / MIT" |
| Other notices in the files | 7 `dec/*.js` files: "Copyright 2013 Google Inc. … Licensed under the Apache License, Version 2.0". Kept unmodified. | None |
| Upstream issues | #26 (2019), #57 and #58 (2026) asking for a licence file; no maintainer reply | #3 (2019), #7 (2026); no maintainer reply |
| Use here | Server only (pdfkit, then fontkit, then brotli/dfa for font handling); not in the browser bundle | Same |

What the evidence shows:
- The author, publishing under his own npm account, declared MIT in package metadata and the README.
- No copyright line or MIT permission text was ever published.
- The metadata is a declaration, not a licence file, and must not be presented as one. No text was manufactured.

**Recommended resolution for a supervisor-only submission:**
1. Add a factual attribution note (draft below) as `portable/licenses/upstream/brotli@1.3.3.txt` and `dfa@1.2.0.txt`.
2. Keep the Google Apache-2.0 headers. Name the Apache-2.0 text already in the package.
3. Optionally, comment on the upstream issues asking for a licence file; that is public, so only the owner should do it.

Removing the dependency (replacing pdfkit or fontkit) is disproportionate for this scope.

Draft note (brotli; dfa is the same without the Google paragraph):
```
brotli 1.3.3 - licence information (no licence file is published upstream)
Declared licence: MIT, in the package.json and README published to npm by the
author, Devon Govett (npm user devongovett). Source: https://github.com/foliojs/brotli.js
at commit e36051345f6d27a56e5f39ea70d2f789b8574046. The author has not published a
copyright and permission notice; see the open request
https://github.com/foliojs/brotli.js/issues/26. No licence text has been
reproduced here because none exists upstream.
The files dec/*.js are "Copyright 2013 Google Inc." and licensed under the Apache
License, Version 2.0; their headers are kept unchanged, and the Apache License 2.0
text is included in licenses\fonts\MaterialSymbols-Apache-2.0.txt.
```

## 3a. Update 2026-11-23: owner decisions and the source verification blocker

The owner accepted the SSPL obligations for one supervisor copy, chose to supply the source archive with the ZIP, and approved the brotli/dfa notes. Applied: `portable/licenses/MONGODB-SOURCE-OFFER.txt`, `upstream/brotli@1.3.3.txt` and `upstream/dfa@1.2.0.txt`. **Blocker:** the shipped `mongod.exe` build hash `b2f7afe3…` is not in MongoDB's public repository, while the r8.0.38 tag commit is `11d6674e…`. See `PHASE-11-LICENSING-DECISIONS.md` §A. The owner chose to publish nothing until MongoDB confirms the source.

## 4. Items no longer needed for this scope

- Paid code signing: not needed. SmartScreen will show "Windows protected your PC"; `README-FIRST.txt` already explains "More info" and then "Run anyway".
- Public GitHub Release, tag, release notes and public checksum page: not needed.
- Clean-VM acceptance: optional, recommended. A real missing-Visual C++ run has not been done.

## 5. What the owner must supply or decide

See the final summary in the session reply. The same items are drafted in `PROPOSED-PROPRIETARY-NOTICE.md` and §2 and §3 above.
