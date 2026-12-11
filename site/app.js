(() => {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNarrow = () => window.matchMedia('(max-width: 899px)').matches;

  const demoTrack = document.getElementById('demo');
  const demoBrowser = document.getElementById('demoBrowser');
  const copies = [
    document.getElementById('demoCopy0'),
    document.getElementById('demoCopy1'),
    document.getElementById('demoCopy2'),
  ];

  function clamp(n, a, b) {
    return Math.max(a, Math.min(b, n));
  }

  function demoProgress() {
    if (!demoTrack) return 1;
    if (reduceMotion || isNarrow()) return 1;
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
  }

  function onScroll() {
    if (window.__demoLockBeat != null) {
      applyBeat(window.__demoLockBeat);
      return;
    }
    if (reduceMotion || isNarrow()) {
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

  window.__demo = {
    setProgress(p) {
      p = clamp(p, 0, 1);
      if (reduceMotion || isNarrow() || !demoTrack) {
        applyBeat(progressToBeat(p));
        return;
      }
      const trackTop = demoTrack.getBoundingClientRect().top + window.scrollY;
      const max = Math.max(1, demoTrack.offsetHeight - window.innerHeight);
      window.scrollTo({ top: trackTop + max * p, left: 0, behavior: 'instant' });
      const beat = progressToBeat(p);
      window.__demoLockBeat = beat;
      applyBeat(beat);
      clearTimeout(window.__demoLockT);
      window.__demoLockT = setTimeout(() => {
        window.__demoLockBeat = null;
      }, 250);
    },
    setBeat(beat) {
      beat = clamp(beat | 0, 0, 2);
      // Map beat to a progress mid-point of that zone
      const mids = [0.12, 0.45, 0.85];
      this.setProgress(mids[beat]);
    },
    scrollTo(id) {
      document.getElementById(id)?.scrollIntoView({ behavior: 'instant', block: 'start' });
      schedule();
    },
    progress: demoProgress,
    beat: () => currentBeat,
  };
})();
