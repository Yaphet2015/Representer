(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNarrow = () => window.matchMedia('(max-width: 899px)').matches;
  const motionOK = () => !reduceMotion && !isNarrow();

  const demoTrack = document.getElementById('demo');
  const demoBrowser = document.getElementById('demoBrowser');
  const copies = [
    document.getElementById('demoCopy0'),
    document.getElementById('demoCopy1'),
    document.getElementById('demoCopy2'),
  ];
  const stepButtons = Array.from(document.querySelectorAll('#demoSteps button[data-step]'));

  // Scroll progress at the middle of each beat's hold zone.
  const BEAT_MIDS = [0.12, 0.45, 0.85];

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function demoProgress() {
    if (!demoTrack) return 1;
    if (!motionOK()) return 1;
    const rect = demoTrack.getBoundingClientRect();
    const trackH = demoTrack.offsetHeight;
    const viewH = window.innerHeight;
    const scrolled = -rect.top;
    const max = trackH - viewH;
    if (max <= 0) return 0;
    return clamp(scrolled / max, 0, 1);
  }

  /** Map scroll progress to beat 0 / 1 / 2 with hold zones. */
  function progressToBeat(p) {
    if (p < 0.28) return 0;
    if (p < 0.62) return 1;
    return 2;
  }

  let currentBeat = -1;

  function syncSteps(beat) {
    stepButtons.forEach((btn, i) => {
      if (i === beat) btn.setAttribute('aria-current', 'step');
      else btn.removeAttribute('aria-current');
      btn.setAttribute('aria-pressed', String(i === beat));
    });
  }

  function applyBeat(beat) {
    if (!demoBrowser) return;
    beat = clamp(beat, 0, 2);
    if (beat === currentBeat) return;
    currentBeat = beat;
    demoBrowser.dataset.beat = String(beat);
    copies.forEach((el, i) => {
      if (!el) return;
      el.classList.toggle('is-active', i === beat);
    });
    syncSteps(beat);
  }

  function onScroll() {
    if (window.__demoLockBeat != null) {
      applyBeat(window.__demoLockBeat);
      return;
    }
    if (!motionOK()) {
      applyBeat(2);
      return;
    }
    applyBeat(progressToBeat(demoProgress()));
  }

  let ticking = false;
  function schedule() {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      ticking = false;
      onScroll();
    });
  }

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule);
  onScroll();

  /** Document positions where the demo is pinned: from trackTop (progress 0) to trackEnd (progress 1). */
  function trackRange() {
    const trackTop = demoTrack.getBoundingClientRect().top + window.scrollY;
    const max = Math.max(1, demoTrack.offsetHeight - window.innerHeight);
    return { trackTop, max, trackEnd: trackTop + max };
  }

  function scrollToProgress(p) {
    const { trackTop, max } = trackRange();
    window.scrollTo({ top: trackTop + max * clamp(p, 0, 1), left: 0, behavior: 'instant' });
  }

  function lockBeat(beat) {
    window.__demoLockBeat = beat;
    applyBeat(beat);
    clearTimeout(window.__demoLockT);
    window.__demoLockT = setTimeout(() => {
      window.__demoLockBeat = null;
    }, 250);
  }

  window.__demo = {
    setProgress(p) {
      p = clamp(p, 0, 1);
      if (!motionOK() || !demoTrack) {
        applyBeat(progressToBeat(p));
        return;
      }
      scrollToProgress(p);
      lockBeat(progressToBeat(p));
    },
    setBeat(beat) {
      beat = clamp(beat | 0, 0, 2);
      // Map beat to a progress mid-point of that zone
      this.setProgress(BEAT_MIDS[beat]);
    },
    scrollTo(id) {
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant', block: 'start' });
      schedule();
    },
    progress: demoProgress,
    beat: () => currentBeat,
  };

  stepButtons.forEach((btn, i) => {
    btn.addEventListener('click', () => {
      if (!motionOK()) return;
      window.__demo.setBeat(i);
    });
  });

  /* —— Wheel step-gating for the pinned demo (desktop, motion allowed) ——
     The 300vh track maps scroll position straight to beats 0 / 1 / 2, so one fast wheel flick or a
     trackpad's inertial tail can sweep through all three beats. While the demo is pinned, a vertical
     wheel gesture moves at most one beat; the rest of that gesture (including decaying inertia) is
     swallowed until the gesture ends. Leaving at either end is never blocked. */
  const COOLDOWN_MS = 620; // covers the 560ms panel transition
  const GESTURE_GAP_MS = 140; // a pause this long ends a gesture
  const NEW_FLICK_RATIO = 1.6; // after the cooldown, a jump this large over the decaying tail = new flick
  const NEW_FLICK_MIN = 4; // px
  const STEP_DISTANCE = 24; // px of wheel travel that triggers a step once the previous gesture ended
  const LINE_PX = 16;

  let gActive = false; // a gesture that has been consumed or is being accumulated
  let gConsumed = false; // this gesture already stepped / entered / was handed off
  let gMode = null; // 'step' | 'enter-above' | 'enter-below' | 'exit-down' | 'exit-up'
  let gDir = 0;
  let gLockUntil = 0;
  let gLastTime = -Infinity;
  let gLastMag = 0;
  let gAccum = 0;
  let gLastY = window.scrollY;

  function resetGesture() {
    gActive = false;
    gConsumed = false;
    gMode = null;
    gDir = 0;
    gAccum = 0;
  }

  function goToBeat(beat) {
    beat = clamp(beat, 0, 2);
    scrollToProgress(BEAT_MIDS[beat]);
    applyBeat(beat);
    gLastY = window.scrollY;
  }

  /** Beat shown for the current scroll position, preferring the beat actually rendered. */
  function shownBeat() {
    if (currentBeat >= 0) return currentBeat;
    return progressToBeat(demoProgress());
  }

  function onWheel(e) {
    if (!demoTrack || !motionOK()) return;
    if (e.ctrlKey || e.metaKey) return; // pinch-zoom / browser zoom
    if (e.defaultPrevented) return;
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? window.innerHeight : 1;
    const dy = e.deltaY * unit;
    const dx = e.deltaX * unit;
    if (dy === 0 || Math.abs(dx) > Math.abs(dy)) return; // horizontal scrolling stays native

    const now = performance.now();
    const y = window.scrollY;
    const { trackTop, trackEnd } = trackRange();
    const dir = dy > 0 ? 1 : -1;
    const mag = Math.abs(dy);
    const gap = now - gLastTime;
    const movedElsewhere = Math.abs(y - gLastY) > 2; // scrollbar drag, keyboard, anchor links…

    // Where the page is, and where this wheel event would take it.
    const inside = y >= trackTop - 1 && y <= trackEnd + 1;
    const above = y < trackTop - 1;
    const below = y > trackEnd + 1;
    const crossesInFromAbove = above && dir > 0 && y + dy >= trackTop - 1;
    const crossesInFromBelow = below && dir < 0 && y + dy <= trackEnd + 1;

    const newGesture = gap > GESTURE_GAP_MS || movedElsewhere || (gActive && dir !== gDir);
    if (newGesture) resetGesture();

    let handled = false;
    if (gActive && gConsumed) {
      // Continuation of a gesture that already did its one step.
      const decaying = mag <= gLastMag;
      const newFlick =
        now >= gLockUntil && mag >= gLastMag * NEW_FLICK_RATIO && mag - gLastMag >= NEW_FLICK_MIN;
      if (newGesture || (!decaying && newFlick)) {
        resetGesture(); // fall through and treat this event as the start of a new gesture
      } else {
        handled = true;
        // Inertial tail: keep swallowing while inside the demo or while it would re-enter the demo.
        const wantsHold =
          inside ||
          (gMode === 'enter-above' && above && dir > 0) ||
          (gMode === 'enter-below' && below && dir < 0) ||
          (gMode === 'exit-down' && above && dir > 0 && y + dy >= trackTop - 1) ||
          (gMode === 'exit-up' && below && dir < 0 && y + dy <= trackEnd + 1);
        if (gMode === 'exit-down' || gMode === 'exit-up') {
          // Released at an end: let the page scroll on, but don't let a bounce/reversal matter.
          if ((gMode === 'exit-down' && crossesInFromAbove) || (gMode === 'exit-up' && crossesInFromBelow)) {
            e.preventDefault();
          } else if (inside && ((gMode === 'exit-up' && dir > 0) || (gMode === 'exit-down' && dir < 0))) {
            e.preventDefault();
          }
        } else if (wantsHold) {
          e.preventDefault();
          // Keep the landing beat exact in case something nudged the scroll position.
          if (inside && (gMode === 'enter-above' || gMode === 'enter-below')) {
            const want = gMode === 'enter-above' ? 0 : 2;
            if (Math.abs(demoProgress() - BEAT_MIDS[want]) > 0.01 && shownBeat() !== want) goToBeat(want);
          }
        } else if (!inside) {
          resetGesture();
        }
      }
    }

    if (!handled) {
      if (inside) {
        const beat = shownBeat();
        if ((dir > 0 && beat >= 2) || (dir < 0 && beat <= 0)) {
          // At an end, scrolling outward: release to native scrolling and remember the hand-off.
          gActive = true;
          gConsumed = true;
          gMode = dir > 0 ? 'exit-down' : 'exit-up';
          gDir = dir;
          gLockUntil = now + COOLDOWN_MS;
        } else {
          e.preventDefault();
          gAccum += dy;
          gActive = true;
          gDir = dir;
          if (Math.abs(gAccum) >= STEP_DISTANCE || e.deltaMode !== 0) {
            goToBeat(beat + dir);
            gConsumed = true;
            gMode = 'step';
            gLockUntil = now + COOLDOWN_MS;
            gAccum = 0;
          }
        }
      } else if (crossesInFromAbove) {
        e.preventDefault();
        goToBeat(0);
        gActive = true;
        gConsumed = true;
        gMode = 'enter-above';
        gDir = dir;
        gLockUntil = now + COOLDOWN_MS;
      } else if (crossesInFromBelow) {
        e.preventDefault();
        goToBeat(2);
        gActive = true;
        gConsumed = true;
        gMode = 'enter-below';
        gDir = dir;
        gLockUntil = now + COOLDOWN_MS;
      } else if (gActive && !gConsumed) {
        resetGesture();
      }
    }

    gLastTime = now;
    gLastMag = mag;
    gLastY = window.scrollY;
  }

  window.addEventListener('wheel', onWheel, { passive: false });
  window.addEventListener('scroll', () => {
    // Keep the reference position fresh when nothing is being gated.
    if (performance.now() - gLastTime > GESTURE_GAP_MS) gLastY = window.scrollY;
  }, { passive: true });
})();
