(() => {
  'use strict';

  // Only activate on pages that define the Rune Dictionary scanner (index.html)
  if (typeof window.scanRuneImages !== 'function') return;

  const origScanRuneImages = window.scanRuneImages;

  // ==================== English Text Tesseract Worker (PSM 6 for 2-line names) ====================
  async function ssGetEngRuneOcrWorker() {
    const T = await ssLoadTesseractScript();
    if (!SS_SCANNER.ocrWorkerEngText) {
      setScannerProgress(
        18,
        'Preparing English Rune OCR engine (first-time only)...',
        'Cached in browser for instant scans next time'
      );
      const w = await T.createWorker('eng');
      await w.setParameters({
        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789:'- ",
        tessedit_pageseg_mode: '6',
      });
      SS_SCANNER.ocrWorkerEngText = w;
    }
    return SS_SCANNER.ocrWorkerEngText;
  }

  // ==================== Official English Rune Name Lookup ====================
  let engLookupCache = null;

  function buildEngLookup() {
    if (engLookupCache) return engLookupCache;
    const map = new Map();
    const enBundles = window.__SHK_GLOSSARY_BY_LANG__?.en;
    if (Array.isArray(enBundles)) {
      for (const data of enBundles) {
        if (!data || typeof data !== 'object') continue;
        const entries = data.entries && typeof data.entries === 'object' ? data.entries : data;
        for (const [k, rawVal] of Object.entries(entries)) {
          if (k.startsWith('_') || k === 'patterns' || k === 'entries') continue;
          const val = typeof rawVal === 'string'
            ? rawVal
            : (rawVal && typeof rawVal === 'object' && typeof rawVal.en === 'string' ? rawVal.en : null);
          if (val) map.set(k.trim(), val);
        }
      }
    }
    engLookupCache = map;
    return map;
  }

  function getRuneCandidateNames(rune) {
    const names = [];
    const seen = new Set();
    const add = (s) => {
      if (!s || typeof s !== 'string') return;
      const t = s.trim();
      if (t && !seen.has(t)) {
        seen.add(t);
        names.push(t);
      }
    };

    // 1. Active i18n translation (official English in EN/PT-BR via shared/entities.json)
    if (window.__SHK_I18N__ && typeof window.__SHK_I18N__.translate === 'function') {
      try {
        add(window.__SHK_I18N__.translate(rune.name));
      } catch (_) {}
    }

    // 2. Direct English glossary bundle lookup (works even if UI is switched to KO)
    const engMap = buildEngLookup();
    if (engMap.has(rune.name)) {
      add(engMap.get(rune.name));
    }

    // 3. Original Korean name
    add(rune.name);
    return names;
  }

  function getRuneDisplayName(rune, useEng) {
    if (!useEng) return rune.name;
    const engMap = buildEngLookup();
    if (engMap.has(rune.name)) return engMap.get(rune.name);
    if (window.__SHK_I18N__ && typeof window.__SHK_I18N__.translate === 'function') {
      try {
        return window.__SHK_I18N__.translate(rune.name) || rune.name;
      } catch (_) {}
    }
    return rune.name;
  }

  // ==================== Enhanced Rune List Bounds Detector (EN + KO) ====================
  function ssDetectRuneListBoundsPatched(imgObj, tb) {
    const { data, w, h } = imgObj;

    // 1. Top-left gold [ALL] filter pill (x: 34%~56%, y: 10%~30%)
    const ax1 = tb.x1 + Math.floor(tb.w * 0.34);
    const ax2 = tb.x1 + Math.floor(tb.w * 0.56);
    const ay1 = tb.y1 + Math.floor(tb.h * 0.10);
    const ay2 = tb.y1 + Math.floor(tb.h * 0.30);
    const isGoldPill = (x, y) => {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      return r >= 155 && g >= 130 && b >= 70 && b <= 185 && (r - b) >= 24;
    };

    const yGoldCnt = new Int32Array(h);
    for (let y = ay1; y <= ay2; y++) {
      let c = 0;
      for (let x = ax1; x <= ax2; x += 2) if (isGoldPill(x, y)) c++;
      yGoldCnt[y] = c * 2;
    }

    const minGoldW = Math.round(tb.w * 0.030);
    let allLeft = -1, allBot = -1;
    let gTop = -1;
    for (let y = ay1; y <= ay2; y++) {
      if (yGoldCnt[y] >= minGoldW) { gTop = y; break; }
    }
    if (gTop !== -1) {
      let gBot = gTop;
      const maxPillH = Math.round(tb.h * 0.082);
      for (let y = gTop; y <= Math.min(ay2, gTop + maxPillH); y++) {
        if (yGoldCnt[y] >= minGoldW) gBot = y;
      }
      if (gBot - gTop >= Math.max(10, Math.round(tb.h * 0.024))) {
        allBot = gBot;
        let minGX = ax2;
        for (let y = gTop; y <= gBot; y += 2) {
          for (let x = ax1; x <= ax2; x++) {
            if (isGoldPill(x, y)) { if (x < minGX) minGX = x; break; }
          }
        }
        if (minGX < ax2 - 10) allLeft = minGX;
      }
    }

    // 2. Top-right modal close yellow X button (modal right edge anchor)
    let modalXRight = -1;
    const xbx1 = tb.x1 + Math.floor(tb.w * 0.80);
    const xbx2 = tb.x1 + Math.floor(tb.w * 0.94);
    const xby1 = tb.y1 + Math.floor(tb.h * 0.03);
    const xby2 = tb.y1 + Math.floor(tb.h * 0.14);
    for (let x = xbx2; x >= xbx1; x--) {
      let hits = 0;
      for (let y = xby1; y <= xby2; y += 2) {
        const i = (y * w + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if (r >= 195 && g >= 155 && b <= 135 && (r - b) >= 75) hits++;
      }
      if (hits >= 3) { modalXRight = x; break; }
    }

    // 3. Bottom-right tier filter dropdown ([Ancient or more] cyan/slate split or KO slate border)
    const dx1 = tb.x1 + Math.floor(tb.w * 0.68);
    const dx2 = modalXRight !== -1
      ? Math.min(tb.x1 + Math.floor(tb.w * 0.96), modalXRight + 8)
      : (tb.x1 + Math.floor(tb.w * 0.96));
    const dy1 = tb.y1 + Math.floor(tb.h * 0.78);
    const dy2 = tb.y1 + Math.floor(tb.h * 0.96);

    const isDropBorder = (x, y) => {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      return b >= r + 10 && b >= 95 && b <= 185 && g >= 72 && g <= 155 && r >= 52 && r <= 140;
    };
    const isDropCyan = (x, y) => {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      return g >= 140 && b >= 160 && r <= 120 && (b - r) >= 50;
    };
    const isDropPx = (x, y) => isDropBorder(x, y) || isDropCyan(x, y);

    const yDropCnt = new Int32Array(h);
    for (let y = dy1; y <= dy2; y++) {
      let c = 0;
      for (let x = dx1; x <= dx2; x += 2) if (isDropPx(x, y)) c++;
      yDropCnt[y] = c * 2;
    }
    let dropTop = -1, dropRight = -1;
    const minDropW = Math.round(tb.w * 0.08);
    for (let y = dy1; y <= dy2; y++) {
      if (yDropCnt[y] >= minDropW) {
        dropTop = y;
        let rx = dx2;
        while (rx > dx1 && !isDropPx(rx, y)) rx--;
        dropRight = rx;
        break;
      }
    }

    const roiX1 = allLeft !== -1 ? Math.max(tb.x1, allLeft - 2) : (tb.x1 + Math.floor(tb.w * 0.405));
    let roiX2 = (dropRight !== -1 && dropRight > roiX1 + tb.w * 0.36) ? (dropRight + 2) : -1;
    if (modalXRight !== -1 && modalXRight > roiX1 + tb.w * 0.36) {
      if (roiX2 === -1 || roiX2 > modalXRight + 10) {
        roiX2 = modalXRight + 4;
      }
    }
    if (roiX2 === -1) roiX2 = tb.x1 + Math.floor(tb.w * 0.908);

    const roiY1 = allBot !== -1 ? (allBot + 4) : (tb.y1 + Math.floor(tb.h * 0.225));
    const roiY2 = (dropTop !== -1 && dropTop > roiY1 + tb.h * 0.35) ? (dropTop - 10) : (tb.y1 + Math.floor(tb.h * 0.84));
    return {
      roiX1: roiX1 / w,
      roiX2: Math.min(w - 1, roiX2) / w,
      roiY1: roiY1 / h,
      roiY2: Math.min(h - 1, roiY2) / h,
    };
  }

  // ==================== Patched Rune Dictionary Scanner (EN + KO) ====================
  window.scanRuneImages = async function scanRuneImagesPatched(imgObjs) {
    const lang = window.__SHK_I18N__?.getLang?.() || 'en';
    const useEng = lang !== 'ko';

    // In Korean mode, delegate directly to the original Korean scanner
    if (!useEng) {
      return origScanRuneImages(imgObjs);
    }

    const foundMap = new Map();
    const debugCanvases = [];
    const ocrWorker = await ssGetEngRuneOcrWorker();

    // Exact in-game [Rune Dictionary > ALL tab] order:
    // Tier (ancient -> eternal -> immortal) > Part (armor -> ring -> neck -> emblem -> abyss -> weapon)
    const RUNE_TIER_ORDER = ['ancient', 'eternal', 'immortal'];
    const RUNE_PART_ORDER = ['armor', 'ring', 'neck', 'emblem', 'abyss', 'weapon'];
    const RUNE_SCAN_SEQ = [];
    RUNE_TIER_ORDER.forEach(t => {
      RUNE_PART_ORDER.forEach(p => {
        RUNE_DB.forEach(r => { if (r.tier === t && r.part === p) RUNE_SCAN_SEQ.push(r); });
      });
    });

    const runeNameClean = (s) => (s || '')
      .replace(/\r?\n/g, ' ')
      .replace(/[^가-힣A-Za-z0-9]/g, '')
      .toLowerCase();

    // Precompute cleaned candidate names (English + Korean) for every rune in RUNE_DB
    const runeCandMap = new Map();
    for (const r of RUNE_DB) {
      const cleaned = getRuneCandidateNames(r)
        .map(runeNameClean)
        .filter(Boolean);
      runeCandMap.set(r.id, cleaned);
    }

    const matchRuneNameInTier = (ocrTxt, tier) => {
      const q = runeNameClean(ocrTxt);
      if (!q || q.length < 2) return null;
      const pool = RUNE_DB.filter(r => !tier || tier === 'other' || r.tier === tier);
      let best = null, bestScore = -1;
      for (const r of pool) {
        const cands = runeCandMap.get(r.id) || [];
        for (const rn of cands) {
          if (rn === q) return { rune: r, score: 1.0 };
          const dist = ssLevenshtein(q, rn);
          const sim = 1 - dist / Math.max(q.length, rn.length);
          if (sim > bestScore) {
            bestScore = sim;
            best = r;
          }
        }
      }
      const minThresh = q.length <= 3 ? 0.55 : 0.40;
      return bestScore >= minThresh ? { rune: best, score: bestScore } : null;
    };

    for (let fi = 0; fi < imgObjs.length; fi++) {
      setScannerProgress(
        22 + (fi / imgObjs.length) * 72,
        `Analyzing Rune Dictionary (${fi + 1}/${imgObjs.length})`,
        '[ALL]·[Tier Filter] 8-col lock-on + 6-anchor English OCR'
      );
      const imgObj = imgObjs[fi];
      const tb = ssTrimLetterbox(imgObj);
      const isFullLandscape = (tb.w / Math.max(1, tb.h)) >= 1.20;
      const rb = isFullLandscape
        ? ssDetectRuneListBoundsPatched(imgObj, tb)
        : { roiX1: 0.01, roiX2: 0.99, roiY1: 0.01, roiY2: 0.99 };

      const grid = ssDetectPeriodicGrid(imgObj, {
        roiX1: rb.roiX1, roiX2: rb.roiX2, roiY1: rb.roiY1, roiY2: rb.roiY2,
        nCols: 8, cardFillRatio: 0.86, rowThresh: 0.22,
        minH_ratio: 0.82, maxH_ratio: 1.52, squareCard: true, squareAspect: 1.0, estRowH_ratio: 1.26,
      });
      if (!grid.cells.length) continue;

      const obs = grid.cells.map(cell => {
        const border = ssSampleBorderStats(imgObj.data, imgObj.w, cell);
        const botGlow = ssSampleRegionStats(
          imgObj.data, imgObj.w,
          cell.x + cell.w * 0.12, cell.y + cell.h * 0.72,
          cell.x + cell.w * 0.88, cell.y + cell.h * 0.93,
          2
        );
        const center = ssSampleRegionStats(
          imgObj.data, imgObj.w,
          cell.x + cell.w * 0.34, cell.y + cell.h * 0.22,
          cell.x + cell.w * 0.66, cell.y + cell.h * 0.58,
          1
        );
        const overall = ssSampleRegionStats(
          imgObj.data, imgObj.w,
          cell.x + cell.w * 0.1, cell.y + cell.h * 0.1,
          cell.x + cell.w * 0.9, cell.y + cell.h * 0.9,
          2
        );
        const tier = ssClassifyRuneTier(border, botGlow);
        const isWeapRed = (center.r > 135 && center.r - center.b > 45 && center.r - center.g > 35);
        // Locked runes have a bright white center padlock and dimmed frame across Ancient, Eternal, and Immortal
        const isLocked = !SS_SCANNER.opts.runeOwnedOnly &&
          (overall.v < 0.44 || (overall.v < 0.54 && center.whiteRatio > 0.045));
        return { cell, tier, isWeapRed, owned: !isLocked };
      });

      const dbgBoxes = [];
      if (SS_SCANNER.opts.runeOwnedOnly) {
        for (const o of obs) {
          if (o.tier === 'other') continue;
          const labelH = Math.round(o.cell.h * 0.36);
          const nameCv = ssCropTextForOcr(
            imgObj,
            o.cell.x - 4,
            o.cell.y + o.cell.h + 1,
            o.cell.w + 8,
            labelH,
            3,
            140
          );
          const { data: { text } } = await ocrWorker.recognize(nameCv);
          const matched = matchRuneNameInTier(text, o.tier);
          if (matched) {
            foundMap.set(matched.rune.id, { rune: matched.rune, owned: true, conf: matched.score });
            const disp = getRuneDisplayName(matched.rune, true);
            dbgBoxes.push({ ...o.cell, color: '#34d399', label: disp.slice(0, 7) });
          } else {
            dbgBoxes.push({ ...o.cell, color: '#f59e0b', label: '?' });
          }
        }
      } else {
        const validObs = obs.filter(o => o.tier !== 'other');
        // Sample up to 6 evenly-spaced anchors for English OCR
        const anchorIndices = [];
        if (validObs.length > 0) {
          const sampleN = Math.min(6, validObs.length);
          for (let k = 0; k < sampleN; k++) {
            const idx = Math.round((k / Math.max(1, sampleN - 1)) * (validObs.length - 1));
            if (!anchorIndices.includes(idx)) anchorIndices.push(idx);
          }
        }
        const anchorMatches = [];
        for (const ai of anchorIndices) {
          const o = validObs[ai];
          const labelH = Math.round(o.cell.h * 0.36);
          // Locked runes have dimmed gray text below the card, so lower whiteMin for crisp binarization
          const whiteMin = o.owned ? 140 : 108;
          const nameCv = ssCropTextForOcr(
            imgObj,
            o.cell.x - 4,
            o.cell.y + o.cell.h + 1,
            o.cell.w + 8,
            labelH,
            3,
            whiteMin
          );
          const { data: { text } } = await ocrWorker.recognize(nameCv);
          const m = matchRuneNameInTier(text, o.tier);
          if (m) {
            const seqIdx = RUNE_SCAN_SEQ.findIndex(r => r.id === m.rune.id);
            if (seqIdx !== -1) {
              anchorMatches.push({ gPos: o.cell.rIdx * 8 + o.cell.cIdx, seqIdx, score: m.score });
            }
          }
        }

        const candOffsets = new Set();
        anchorMatches.forEach(a => candOffsets.add(a.seqIdx - a.gPos));
        for (let off = -32; off < RUNE_SCAN_SEQ.length; off++) candOffsets.add(off);

        let bestOff = 0, bestScore = -1e9;
        candOffsets.forEach(off => {
          let sc = 0;
          for (const o of obs) {
            const gPos = o.cell.rIdx * 8 + o.cell.cIdx;
            const seqIdx = off + gPos;
            if (seqIdx < 0) {
              sc += (o.tier === 'other') ? 2.8 : -4.0;
              continue;
            }
            if (seqIdx >= RUNE_SCAN_SEQ.length) { sc -= 3.0; continue; }
            const r = RUNE_SCAN_SEQ[seqIdx];
            sc += (r.tier === o.tier) ? 3.4 : -3.2;
            if (r.part === 'weapon' && o.isWeapRed) sc += 2.6;
            if (r.part !== 'weapon' && o.isWeapRed) sc -= 1.2;
          }
          anchorMatches.forEach(a => {
            if (a.seqIdx - a.gPos === off) sc += 8.0 * a.score;
          });
          if (sc > bestScore) { bestScore = sc; bestOff = off; }
        });

        obs.forEach(o => {
          const seqIdx = bestOff + (o.cell.rIdx * 8 + o.cell.cIdx);
          if (seqIdx < 0 || seqIdx >= RUNE_SCAN_SEQ.length || o.tier === 'other') {
            dbgBoxes.push({ ...o.cell, color: '#64748b', label: 'SKIP' });
            return;
          }
          const r = RUNE_SCAN_SEQ[seqIdx];
          const prev = foundMap.get(r.id);
          foundMap.set(r.id, { rune: r, owned: prev ? (prev.owned || o.owned) : o.owned, conf: 0.95 });
          const disp = getRuneDisplayName(r, true);
          dbgBoxes.push({
            ...o.cell,
            color: o.owned ? '#34d399' : '#ef4444',
            label: `${disp.slice(0, 6)}${o.owned ? 'O' : '🔒'}`,
          });
        });
      }
      debugCanvases.push(ssMakeDebugCanvas(imgObj, dbgBoxes));
    }

    return { type: 'rune', items: Array.from(foundMap.values()), debugCanvases };
  };
})();
