# Phase 11 — Licensing Decisions Required Before Distribution

Date: 2026-11-20. Prepared during the pre-11F verification. This is a technical inventory, **not legal advice**. Having notices in the package does not by itself make the distribution compliant. Every item marked **REQUIRES USER APPROVAL** needs a decision by the project owner, and legal review where the owner wants it.

Sources inspected: `portable/licenses/README.txt`, `portable/licenses/MONGODB-SOURCE-OFFER.txt`, the licence files in the official MongoDB 8.0.38 and Node.js 26.13.1 archives, the generated `npm-server-licenses.txt` / `npm-client-licenses.txt` (staged 2026-11-20), `client/src/assets/fonts/LICENSES`, `docs/PHASE-11A-PACKAGING-ARCHITECTURE.md`, `README.md`, the repository root, and all three `package.json` files.

## A. MongoDB Community Server 8.0.38

**Current model (owner decision, 2026-11-23): MongoDB is no longer distributed.** The rows below the first one record the earlier bundled model and are kept as history.

| Item | Finding |
|---|---|
| **Distribution model from v1.0.0** | The supervisor ZIP and the repository contain **no MongoDB files**. On first start the launcher (`portable/scripts/mongoRuntime.mjs`) downloads `mongodb-windows-x86_64-8.0.38.zip` from MongoDB's own server (`fastdl.mongodb.org`). It refuses the archive unless its SHA-256 is `85147ae3…3d3de`, and refuses the extracted `mongod.exe` unless its SHA-256 is `33f04b3c…bca68`. It keeps `mongod.exe`, `vc_redist.x64.exe` and MongoDB's licence and notice files unchanged in `%LOCALAPPDATA%\SmartMeterPlatform\runtime\mongodb-8.0.38`. **SSPL reassessment** (from the SSPL v1 text in the archive; owner's reading, not legal advice): §0 defines "convey" as propagation that lets other parties make or receive copies. "Propagate" means acts that would infringe copyright without permission, and excludes running a program. Here each copy goes from MongoDB, Inc. straight to the user's computer; no copy passes through, or is made by, the project owner. §9 says that receiving and running a copy does not require accepting the licence. §2 allows running unmodified copies without conditions. On that reading the owner does not convey MongoDB, so the §4 notice and §6 Corresponding Source duties, which attach to conveying, are not triggered by the ZIP. §13 (offering as a service) is not triggered either: `mongod` binds to 127.0.0.1 and serves only the local application. The obligations still apply to anyone who passes on the downloaded `mongod.exe` or the `runtime` folder. What the package still does: `licenses\MONGODB.txt` says MongoDB is not included and is licensed by MongoDB, Inc. under SSPL v1, links to the official licence and to MongoDB's public source repository, and names the installed licence files. MongoDB's own `LICENSE-Community.txt`, `MPL-2` and `THIRD-PARTY-NOTICES` are installed next to `mongod.exe`. The unverified source archive `mongodb-src-r8.0.38.tar.gz` is **not** distributed and is not described as Corresponding Source anywhere. The open `gitVersion` question (row "Blocker found 2026-11-23") no longer blocks the release, because the owner does not supply MongoDB's source. Residual point: whether automating a download counts as propagation is a legal question. The reading above is the owner's own assessment, not a lawyer's opinion. |
| What is shipped | `runtime\mongodb\bin\mongod.exe` only, unmodified, from `mongodb-windows-x86_64-8.0.38.zip` (SHA-256 `85147ae32f9bb9a2e5a0a3875b0ffcc4423ab7a49bc4f75cb4bbc9811883d3de`). No other MongoDB tools and no debug symbols. |
| Licence | Server Side Public License v1 (`LICENSE-Community.txt`), plus `MPL-2` and `THIRD-PARTY-NOTICES`, copied unchanged from the archive into `runtime\mongodb\`. |
| Source | Tag `r8.0.38` at https://github.com/mongodb/mongo/tree/r8.0.38. `git ls-remote`: tag object `2c373b049dbafc60686f1353c9de6e724d7a1f97`, which points to commit `11d6674e73e4b36060314e68d7a12656d6a12aab` (corrected on 2026-11-23; earlier text called `2c373b0` the commit). |
| SSPL obligations relevant to giving the package to a supervisor | SSPL follows GPLv3's structure. Conveying unmodified copies requires keeping the licence and notices intact (§4). Conveying object code (`mongod.exe`) requires making the Corresponding Source available by one of the §6 methods: accompanying the package, or a written offer valid for at least three years, among others. §13 (offering the program as a network service) is the SSPL-specific clause. The package runs mongod on 127.0.0.1 only and does not offer it to third parties as a service. Whether §13 is engaged is a legal interpretation for the owner, not a technical fact. |
| Existing source offer | `portable/licenses/MONGODB-SOURCE-OFFER.txt`: exact version, archive hash, source tag, a 3-year written offer, "no modifications", local-only use, and a release hold. |
| Missing | **Distributor contact details.** The offer still reads `[TO BE FILLED IN BY THE DISTRIBUTOR BEFORE RELEASE]`. These were not filled in, and must not be invented. |
| Must be in the package | `runtime\mongodb\LICENSE-Community.txt`, `MPL-2`, `THIRD-PARTY-NOTICES`, `README`, and `licenses\MONGODB-SOURCE-OFFER.txt` with a real contact. Alternative to the written offer: ship the r8.0.38 source archive alongside the package. |
| Outstanding approval | **REQUIRES USER APPROVAL**: the owner accepts the SSPL obligations above, chooses a written offer or bundled source, and supplies the contact. Until then MongoDB is not distributed (release hold in place). |
| Owner decision 2026-11-23 | The owner **accepts the SSPL obligations for giving one copy to the internship supervisor**, and chose to supply the source archive alongside the ZIP. |
| **Blocker found 2026-11-23** | `mongod.exe` reports `gitVersion` `b2f7afe3a6838999fd375c7a7ea678189f795568`. MongoDB's official release feed (`downloads.mongodb.org/full.json`) lists the same hash for 8.0.38, but that commit **does not exist in the public `mongodb/mongo` repository** (GitHub API: "No commit found"). Tag `r8.0.38` points to `11d6674e…`; its archive `mongodb-src-r8.0.38.tar.gz` (89,030,692 bytes, SHA-256 `b117fc0d05b80a579f5d393b7d0f7e170752a4a7d68f1e120653e9f296bf6658`) embeds `11d6674e…`. The feed hash and the public tag commit differ for **every** recent 8.0.x release checked (8.0.21 to 8.0.38). The archive's `distsrc/` notice files are byte-identical to the shipped notices. Exact correspondence between the published source and the binary therefore **cannot be verified**. **Owner decision: publish nothing until MongoDB confirms** that tag r8.0.38 is the Corresponding Source of the 8.0.38 Windows build. |
| Owner decision 2026-11-22 | **SSPL redistribution is not authorised.** Any package that contains `mongod.exe` stays marked NOT FOR DISTRIBUTION until the owner separately approves the obligations and supplies the contact details. |

## B. The project's own source code

| Item | Finding |
|---|---|
| Licence file | **None.** No `LICENSE`/`COPYING` in the repository root. No `license` field in any of the three `package.json` files. `README.md` states no licence. All three manifests are `"private": true`. |
| Current status | No licence is granted. `portable/licenses/README.txt` says so explicitly: "no licence to redistribute the application code is granted by this folder". |
| Choices and practical consequences for a supervisor-only distribution | 1. **Proprietary / all rights reserved, with written use terms for the supervisor**: the owner keeps control, and the supervisor may use but not redistribute. Needs a short terms text in `licenses\`. 2. **Permissive open source (for example MIT or Apache-2.0)**: anyone who receives it may copy, change and redistribute; Apache-2.0 adds a patent grant. 3. **Copyleft (for example GPL-3.0 or AGPL-3.0)**: recipients get source rights, and redistributors must pass the same rights on. Whether choice 1 is compatible with shipping SSPL `mongod.exe` alongside, as a separate program, is part of the legal review in A. |
| Decision needed | **REQUIRES USER APPROVAL**: choose the terms, then add the text to the repository and to `portable/licenses/`. No licence was chosen in this phase. |
| Owner decision 2026-11-23 | **Resolved by the owner, 2026-11-23.** Copyright (c) 2026 Vipul Ojha, a personal internship project. Copies go to the internship supervisor and Indus University solely for evaluation and academic assessment. No redistribution or commercial rights; no transfer of ownership; subject to any written internship agreement that actually applies. Texts: `portable/licenses/APPLICATION-TERMS.txt` (in the ZIP) and the root `NOTICE.md`. |
| Owner decision 2026-11-22 | **Keep the code proprietary for now. No MIT or Apache licence.** Draft wording for a repository notice and a supervisor-use notice is in `docs/PROPOSED-PROPRIETARY-NOTICE.md`, **for review only**: the wording, copyright holder and contact have not been approved, and the draft is not part of the proposed commit. |

## C. Third-party dependencies, fonts and runtime files

| Component | Inventory (staged 2026-11-20) | Gaps |
|---|---|---|
| Server npm production tree | 147 packages: 125 MIT, 6 ISC, 6 Apache-2.0, 2 BSD-3-Clause, 2 BSD-2-Clause, 1 MIT-0, 1 0BSD, 1 (MIT AND Zlib). Two packages (busboy, streamsearch) declared MIT in a legacy `licenses` array. png-js declares none (its LICENSE file is MIT). The staging tool printed these three as `undefined`; fixed in this phase. | 5 MIT packages ship **no licence text**: brotli 1.3.3, dfa 1.2.0, fontkit 2.0.4, sift 17.1.3, worker-f 0.1.20. MIT requires the copyright and permission notice. The text must be taken from each project's source repository at the exact version, not invented. The 6 Apache-2.0 packages (@swc/helpers, bson, ecdsa-sig-formatter, kareem, mongodb-connection-string-url, mongodb) ship **no NOTICE files**, so there is no NOTICE text to reproduce. |
| Client bundle (compiled into `app\client\dist`) | 83 packages: 68 MIT, 12 ISC, 2 BSD-3-Clause, 1 MIT AND ISC. | 3 packages ship no licence text: agent-base 6.0.2, https-proxy-agent 5.0.1, victory-vendor 37.3.6. victory-vendor bundles d3 modules whose ISC `LICENSE` files are under `lib-vendor/*/`. The inventory reads only package-root licence files, so those d3 texts are **not collected**. |
| Fonts and icons | Inter and JetBrains Mono (SIL OFL 1.1) and Material Symbols (Apache-2.0); full texts in `licenses\fonts\`. | None found. |
| PDFKit AFM metrics | Adobe Core 14 metrics; notice in `licenses\pdfkit-afm.txt`; AFM headers intact. | None found. |
| Node.js 26.13.1 | `runtime\node\LICENSE` (MIT plus bundled components) from the official archive. `node.exe` carries a valid OpenJS Foundation Authenticode signature. | None found. |

Status: the inventory is **IMPLEMENTED AND TESTED** (regenerated at every staging run). The 8 missing MIT texts and the vendored d3 texts are **BLOCKED BY EXTERNAL REQUIREMENT**: their exact upstream texts must be collected before a release.

**Update 2026-11-22 (GitHub refresh).** The gaps above were worked through. Each collected text is stored in `portable/licenses/upstream/<package>@<version>.txt`, with a header that records exactly where it came from. The staging tool uses that file when a package ships no licence file of its own. No text was written or edited by hand.

| Package | Result |
|---|---|
| agent-base 6.0.2, https-proxy-agent 5.0.1 | Full MIT text (Copyright (c) 2013 Nathan Rajlich), taken from the "License" section of the README inside the shipped package. **Resolved.** |
| sift 17.1.3 | `MIT-LICENSE.txt` at upstream tag `v17.1.3` (Copyright (c) 2015 Craig Condon). **Resolved.** |
| fontkit 2.0.4 | Upstream added a `LICENSE` file (MIT, Copyright (c) 2014-present Devon Govett) on 2026-11-02 in commit `d65a577e`, after 2.0.4 was released. That text is included and labelled as added later. **Resolved, with that note.** |
| worker-f 0.1.20 | Upstream added a `LICENSE` file (MIT, Copyright (c) 2018 gitlab.com/catamphetamine) on 2026-11-17 in commit `5c43fa5c`, after 0.1.20 was released. That text is included and labelled as added later. **Resolved, with that note.** |
| victory-vendor 37.3.6 | The MIT text is taken from `LICENSE.txt` at upstream tag `v37.3.6`. The 13 vendored d3 and internmap ISC licences are now collected automatically from `lib-vendor/*/LICENSE`. **Resolved.** |
| brotli 1.3.3, dfa 1.2.0 | No licence text exists upstream. **Owner approved (2026-11-23)** factual notes, `portable/licenses/upstream/brotli@1.3.3.txt` and `dfa@1.2.0.txt`: declared MIT, author-published metadata, no upstream licence file, links to the open issues. The Google Apache-2.0 headers in brotli are kept. The notes are labelled "not a licence text". |
| daisyui (client, newly found) | The old inventory missed it, because npm installs it under `client\node_modules` and the old staging filter skipped workspace-local packages. Its MIT licence file is now included. Client inventory: **84** packages (was 83). |

The staging tool also had a defect: npm masks UUID-like path segments as `***` in `npm ls` output. When the repository path contained such a segment, staging produced an app with **0** server packages. This is fixed: paths are now taken relative to npm's own first output line, and staging stops with an error if no server packages are found. It was verified with a fresh clone under a UUID path.

### brotli and dfa: evidence and options (2026-11-22)

The owner's instruction: do not silently accept the missing texts.

| Evidence | brotli 1.3.3 | dfa 1.2.0 |
|---|---|---|
| `package.json` | `"license": "MIT"`, author `Devon Govett <devongovett@gmail.com>`, repository `devongovett/brotli.js` (now `foliojs/brotli.js`) | `"license": "MIT"`, author `Devon Govett`, repository `devongovett/dfa` (now `foliojs/dfa`) |
| Files in the package | No licence file; README "## License / MIT" | No licence file; README "## License / MIT" |
| Upstream repository (GitHub API, 2026-11-22) | No licence file, `license: null`, not archived | No licence file, `license: null`, not archived |
| File headers | 7 decoder files (`dec/bit_reader.js`, `context.js`, `decode.js`, `dictionary-data.js`, `dictionary.js`, `prefix.js`, `transform.js`) carry **"Copyright 2013 Google Inc. All Rights Reserved. Licensed under the Apache License, Version 2.0"**. They are shipped unmodified, so the headers are kept. | No headers |
| Upstream issues | #26 "Missing LICENSE file" (open since 2019-06-20); #57 and #58 (2026) ask for the complete notice and for the provenance of the generated encoder. Several downstream users have commented. **No maintainer reply.** | #3 "Missing LICENSE file" (open since 2019-06-20); #7 (2026). Several downstream users have commented. **No maintainer reply.** |
| How it is used here | Server only: pdfkit, then fontkit, then brotli/dfa (font decoding). Not in the browser bundle. | Same chain |

Findings:
- For both packages, the only author statement is the one-word "MIT" in package.json and README, by the author of record.
- No copyright line or permission text exists to reproduce, so none was written.
- brotli also contains Google's Apache-2.0 decoder code. Its obligations are separate: keep the file headers (done, as the files are unmodified), and include a copy of the Apache License 2.0. The full Apache-2.0 text is already in `npm-server-licenses.txt` through other Apache-2.0 packages, and in `licenses\fonts\`. A clearer option is to name it explicitly in brotli's entry.

Possible resolutions, for the owner to choose:
1. **Ask upstream.** Comment on brotli.js #26/#57 and dfa #3/#7, or contact the author, asking for a LICENSE file or a written confirmation. This is outward-facing, so the owner does it; it has not been done. Wait for, or set a deadline on, the reply.
2. **Document the declared licence without reproducing a notice.** Add a factual attribution note for each package to the inventory: name, version, author, "declared MIT in package.json; no licence text published upstream", and the links to the open issues. For brotli, add an explicit note of the Google Apache-2.0 files. This is a risk-acceptance decision: the MIT condition to include "the above copyright notice" cannot be met to the letter, because no notice exists.
3. **Remove the dependency chain.** Avoid fontkit, and so brotli and dfa. This would need a pdfkit configuration or replacement that does not load fontkit. pdfkit imports fontkit at load time, so this means a dependency change, which needs separate approval and testing of every PDF export. Not recommended for this release.
4. **Seek legal advice** on whether a package-metadata licence declaration by the author is enough, then pick 1 or 2.

Recommendation, not a decision: 1 together with 2. Ask upstream now. If the owner accepts the risk, ship with the factual attribution note, and replace it with the real text if the author publishes one.

## D. Microsoft Visual C++ Redistributable

- `mongod.exe` imports `MSVCP140.dll`, `MSVCP140_1.dll`, `VCRUNTIME140.dll` and `VCRUNTIME140_1.dll`. Node.js needs none of them.
- The DLLs are **not bundled**, because the right to redistribute them inside this ZIP has not been confirmed. Those terms are tied to the licence under which the distributor holds Visual Studio, and nobody has checked them for this project.
- Supervisor instructions point to Microsoft's official page, https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist (`README-FIRST.txt`, `PORTABLE-INSTALLATION.md`, troubleshooting code 15). The launcher detects missing DLLs and stops with exit 15. It never downloads or installs anything.
- Status: **NOT APPLICABLE** for bundling. A change would need verified redistribution rights and owner approval.

## Summary of open decisions

| # | Decision | Status | Blocks release |
|---|---|---|---|
| 1 | Accept the MongoDB SSPL obligations; written offer or bundled source; supply the contact details | REQUIRES USER APPROVAL | Yes |
| 2 | Licence/terms for the project's own code | REQUIRES USER APPROVAL | Yes |
| 3 | Collect the 8 missing MIT texts and the vendored d3 ISC texts | IMPLEMENTED AND TESTED for 6 of 8 packages and all d3 texts (2026-11-22). brotli and dfa: REQUIRES USER APPROVAL, because upstream has no licence text; see the evidence and options above | Only brotli and dfa remain |
| 5 | Code signing | Deferred by the owner (2026-11-22) | No (recommended) |
| 4 | VC++ DLL bundling | NOT APPLICABLE (not bundled) | No |
