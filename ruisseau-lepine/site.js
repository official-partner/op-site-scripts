/* ═══════════════════════════════════════════════
   SETUP
═══════════════════════════════════════════════ */
gsap.registerPlugin(CustomEase, ScrollTrigger);
history.scrollRestoration = "manual";

// ── State
let lenis           = null;
let nextPage        = document;
let onceFunctions   = false;
let swiperInstances = [];
let activeObservers = []; // MutationObservers — disconnected on every transition
let ctaMM           = null; // gsap.matchMedia for the desktop-only CTA reveal
let ctaResizeBound  = false; // guard: the CTA resize listener is bound only once
let navHideTo       = null; // gsap quickTo writer for nav hide/reveal on scroll — persists across Barba navs
let navOpacityTo    = null; // gsap quickTo writer for the nav container's opacity, paired with navHideTo
let navBkOpacityTo  = null; // gsap quickTo writer for .nav-bk opacity, paired with navHideTo

// ── Popup state — lives outside initPopup so re-init never resets it.
// Namespaced in one object so it can't collide with a leftover Webflow embed.
const popupState = { tl: null, isOpen: false, bottomST: null, bottomVisible: false };

// ── Feature detection
const hasLenis         = typeof window.Lenis        !== "undefined";
const hasScrollTrigger = typeof window.ScrollTrigger !== "undefined";

// ── Reduced motion (stays reactive if the user changes OS setting mid-session)
const rmMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = rmMQ.matches;
rmMQ.addEventListener?.("change", e => (reducedMotion = e.matches));

// ── Query helper — always scoped to the incoming container
const has = (s) => !!nextPage.querySelector(s);

// ── Eases defined once globally
CustomEase.create("osmo",     "0.625, 0.05, 0, 1");
CustomEase.create("parallax", "0.7, 0.05, 0.13, 1");
CustomEase.create("energy",   "M0,0 C0.32,0.72 0,1 1,1"); // snappy ease-out — popup entrance
gsap.defaults({ ease: "osmo", duration: 0.6 });


/* ═══════════════════════════════════════════════
   LENIS
═══════════════════════════════════════════════ */
function initLenis() {
  if (lenis || !hasLenis || isSafari()) return;

  lenis = new Lenis({ lerp: 0.15, wheelMultiplier: 1 });

  if (hasScrollTrigger) lenis.on("scroll", ScrollTrigger.update);

  gsap.ticker.add(lenisRaf);
  gsap.ticker.lagSmoothing(0);
}

function lenisRaf(time) {
  if (lenis) lenis.raf(time * 1000);
}

// OP rule: no smooth scroll on a page that shows an iframe (Planpoint on Le village),
// so the embed scrolls and clicks natively. The Salesforce form's hidden iframe
// (.lead_iframe) doesn't count. Runs on first load and on every Barba page.
function syncLenis(container) {
  const hasIframe = [...(container || document).querySelectorAll("iframe")]
    .some(f => !f.classList.contains("lead_iframe") && !f.closest(".lead_wrap"));
  if (hasIframe) {
    if (lenis) {
      gsap.ticker.remove(lenisRaf);
      lenis.destroy();
      lenis = null;
    }
  } else {
    initLenis();
  }
}

// Show Grid
(function() {
  if (!window.location.hostname.includes('webflow.io')) return;
  var wrap = document.querySelector('.guide_wrap');
  if (!wrap) return;
  wrap.style.display = 'none';
  document.addEventListener('keydown', function(e) {
    if (e.key === 'g' || e.key === 'G') {
      wrap.style.display = wrap.style.display === 'none' ? 'block' : 'none';
    }
  });
})();


/* ═══════════════════════════════════════════════
   FUNCTION REGISTRY
═══════════════════════════════════════════════ */
function initOnceFunctions() {
  // initLenis always runs (has its own singleton guard)
  initLenis();

  // Everything below runs exactly once across the session
  if (onceFunctions) return;
  onceFunctions = true;

  initFsCallbacks(); // register Finsweet lifecycle hooks once
}

function initBeforeEnterFunctions(next) {
  nextPage = next || document;
  // Add page-specific before-enter setup here
  // if (has("[data-something]")) initSomething();
}

function initAfterEnterFunctions(data) {
  nextPage = data.next.container;
  syncLenis(nextPage); // smooth scroll off on pages with an iframe

  // Pass next.html so Webflow picks up the correct data-wf-page id
  resetWebflow(data.next.html);
  allpages(); // init all page components
}


/* ═══════════════════════════════════════════════
   PAGE TRANSITIONS
═══════════════════════════════════════════════ */
function runPageOnceAnimation(next) {
  const tl = gsap.timeline();
  tl.call(() => resetPage(next), null, 0);
  // beforeEnter hides the container (autoAlpha 0) on once too — reveal it,
  // since the enter transition that normally reveals it doesn't run on load.
  tl.set(next, { autoAlpha: 1, clearProps: "opacity,visibility" }, 0);
  return tl;
}




/* ═══════════════════════════════════════════════
   BARBA HOOKS
═══════════════════════════════════════════════ */
/* Kill everything page-scoped — runs once the cover is fully over the page */
function teardownPage() {
  activeObservers.forEach(obs => obs.disconnect());
  activeObservers = [];
  if (hasScrollTrigger) ScrollTrigger.getAll().forEach(t => t.kill());
  destroySwipers();
  destroyFsAttributes();
}

/* ── Transition cover — opacity fade on .transition__dark (lives outside Barba).
   Singleton: primed hidden, reused for every navigation.
   to(1) darkens over the page, to(0) dissolves to reveal the next page. ── */
let _txCover = null;
function getTransitionCover() {
  if (_txCover) return _txCover;
  const host = document.querySelector(".transition__dark");
  if (!host) return null;
  if (getComputedStyle(host).position === "static") host.style.position = "fixed";
  host.style.pointerEvents = "none";
  gsap.set(host, { autoAlpha: 0 }); // primed hidden — CSS should also start it at opacity 0
  _txCover = {
    to: (p, dur) => new Promise(res =>
      gsap.to(host, { autoAlpha: p, duration: reducedMotion ? 0 : dur, ease: "parallax", onComplete: res })),
  };
  return _txCover;
}

barba.hooks.before(() => {
  if (lenis?.stop) lenis.stop(); // freeze scroll during the fade
  // Any Barba navigation marks the html — the CSS nav entrance animation is
  // scoped to html:not(.barba-navigated), so it only ever plays on the very
  // first page load, never again after a transition.
  document.documentElement.classList.add("barba-navigated");
});

barba.hooks.beforeEnter((data) => {
  // Next container hidden + fixed so the build/refresh happens off-screen
  // (behind the cover) before it's revealed
  gsap.set(data.next.container, {
    autoAlpha: 0, position: "fixed", top: 0, left: 0, right: 0, zIndex: 3
  });
  initBeforeEnterFunctions(data.next.container);
  applyTheme(data.next.container);
});

barba.hooks.afterLeave(() => {
  // Current container has faded behind the cover and been removed — safe to tear down now
  teardownPage();
});

barba.hooks.enter((data) => {
  updateNavState(data);
});

barba.hooks.afterEnter(() => {
  if (lenis) lenis.resize();
});


/* ═══════════════════════════════════════════════
   BARBA INIT
═══════════════════════════════════════════════ */
barba.init({
  debug: false,
  timeout: 7000,
  preventRunning: true,

  transitions: [{
    name: "fade",
    sync: false, // sequential — cover fades over the page, swap happens covered, then dissolves

    async once(data) {
      initOnceFunctions();
      initAfterEnterFunctions(data);       // build first load (resetWebflow + allpages)
      if (hasScrollTrigger) ScrollTrigger.refresh();
      return runPageOnceAnimation(data.next.container);
    },

    async leave(data) {
      // Fade the dark cover over the whole page, then drop the current container.
      // Teardown is deferred to the afterLeave hook (page already covered).
      const cover = getTransitionCover();
      if (cover) await cover.to(1, 0.6);
      else await new Promise(res => gsap.to(data.current.container, {
        autoAlpha: 0, duration: reducedMotion ? 0 : 0.4, ease: "parallax", onComplete: res }));
      data.current.container.remove();
    },

    async enter(data) {
      const next  = data.next.container;
      const cover = getTransitionCover();

      // Build the page while it's still hidden + behind the cover, refresh ST,
      // THEN reveal — so nothing pops in after it's visible.
      resetPage(next);                       // clears the fixed overlay positioning; still hidden
      initAfterEnterFunctions(data);         // resetWebflow + allpages — creates ST
      if (hasScrollTrigger) ScrollTrigger.refresh();

      if (cover) {
        gsap.set(next, { autoAlpha: 1, clearProps: "opacity,visibility" }); // reveal behind cover
        await cover.to(0, reducedMotion ? 0 : 0.8);                          // dissolve to show it
      } else {
        await new Promise(res => gsap.to(next, {
          autoAlpha: 1, duration: reducedMotion ? 0 : 0.5, ease: "parallax",
          clearProps: "opacity,visibility", onComplete: res }));
      }
    }
  }]
});


/* ═══════════════════════════════════════════════
   GLOBAL HELPERS
═══════════════════════════════════════════════ */
function resetPage(container) {
  window.scrollTo({ top: 0, behavior: "instant" });

  gsap.set(container, { clearProps: "position,top,left,right,zIndex" });

  if (lenis) {
    lenis.scrollTo(0, { immediate: true });
    lenis.resize();
    lenis.start();
  }
}

function resetWebflow(nextHtml) {
  try {
    const nextDoc = new DOMParser().parseFromString(nextHtml, "text/html");
    const pageId  = nextDoc.documentElement.getAttribute("data-wf-page");
    if (pageId) document.documentElement.setAttribute("data-wf-page", pageId);

    // No Webflow Interactions on this site: Webflow.require("ix2") is undefined,
    // so calling .init() on it threw on every page load and transition.
    window.Webflow?.destroy();
    window.Webflow?.ready();
  } catch (e) {
    console.warn("[resetWebflow]", e);
  }
}

function destroySwipers() {
  swiperInstances.forEach(s => s.destroy?.(true, true));
  swiperInstances = [];
}

// Call .destroy() on Finsweet instances before navigating away
function destroyFsAttributes() {
  try {
    window.fsAttributes?.cmsfilter?.destroy?.();
    window.fsAttributes?.cmsload?.destroy?.();
  } catch (_) { /* not present on all pages — safe to ignore */ }
}

// Re-init Finsweet on the new page
async function reinitFsAttributes() {
  try {
    if (window.fsAttributes?.cmsfilter?.init) await window.fsAttributes.cmsfilter.init();
    if (window.fsAttributes?.cmsload?.init)   await window.fsAttributes.cmsload.init();
  } catch (_) { /* not present on all pages — safe to ignore */ }
}

// Register Finsweet lifecycle event listeners — called once only
function initFsCallbacks() {
  window.fsAttributes = window.fsAttributes || [];

  window.fsAttributes.push(["cmsload", (instances) => {
    instances.forEach(inst => {
      inst.on("afterload", () => { if (hasScrollTrigger) ScrollTrigger.refresh(); });
    });
  }]);

  window.fsAttributes.push(["cmsfilter", (instances) => {
    instances.forEach(inst => {
      inst.listInstance.on("renderitems", () => { if (hasScrollTrigger) ScrollTrigger.refresh(); });
    });
  }]);
}

function applyTheme(container) {
  const theme = container?.dataset?.pageTheme || "light";
  document.body.dataset.pageTheme = theme;
  const nav = document.querySelector("[data-theme-nav]");
  if (nav) nav.dataset.themeNav = theme === "dark" ? "light" : "dark";
}

function updateNavState(data) {
  const nextDoc = new DOMParser().parseFromString(data.next.html, "text/html");

  // Sync aria-current and classes on persistent nav links
  document.querySelectorAll("nav [data-barba-update]").forEach((curr, i) => {
    const next = nextDoc.querySelectorAll("[data-barba-update]")[i];
    if (!next) return;
    const ac = next.getAttribute("aria-current");
    ac ? curr.setAttribute("aria-current", ac) : curr.removeAttribute("aria-current");
    curr.setAttribute("class", next.getAttribute("class") || "");
  });

  // Re-execute page-specific embed scripts in the new container
  data.next.container.querySelectorAll("script[data-page-script]").forEach(s => {
    const el = document.createElement("script");
    el.textContent = s.textContent;
    document.body.appendChild(el);
  });
}

function isSafari() {
  return /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
}

function clearStyles(el) {
  (typeof el === "string" ? [...document.querySelectorAll(el)] : [el])
    .forEach(e => e?.removeAttribute("style"));
}


/* ═══════════════════════════════════════════════
   PAGE FUNCTIONS
═══════════════════════════════════════════════ */

/* ── Year ── */
function initYear() {
  document.querySelectorAll(".current-year").forEach(el => {
    el.textContent = new Date().getFullYear();
  });
}

/* ── Nav menu — clip-mask reveal, top → bottom ── */
function initMobileMenu() {
  const navMenu = document.querySelector(".nav-menu");
  const navBk   = document.querySelector(".nav-menu-bk");
  if (!navMenu || navMenu.dataset.menuInit) return; // nav rebuilds per page — guard within a page
  navMenu.dataset.menuInit = "true";

  const burgers = document.querySelectorAll(".burger-btn"); // base bar + inside-menu duplicate
  let menuOpen = false;

  // Paused open timeline — reversed to close.
  // clipPath bottom inset 100% → 0% wipes the panel down from the top.
  const tl = gsap.timeline({
    paused: true,
    defaults: { duration: reducedMotion ? 0 : 0.8, ease: "expo.inOut" },
    onReverseComplete: () => {
      gsap.set(navMenu, { display: "none" });
      if (lenis) lenis.start();
    },
  })
    .set(navMenu, { display: "block" }, 0)
    .set(navBk,   { pointerEvents: "auto", cursor: "pointer" }, 0) // clickable backdrop while open
    .fromTo(navBk,   { autoAlpha: 0 }, { autoAlpha: 1, duration: reducedMotion ? 0 : 0.6 }, 0)
    .fromTo(navMenu, { clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)" }, 0)
    // burger → X, synced with the reveal (reverses back to hamburger on close)
    .to(".burger-lines",          { y: "0.75rem" }, 0)
    .to(".burger-line.is-top",    { marginBottom: "-1px", rotate: "-45deg" }, 0)
    .to(".burger-line.is-bottom", { marginTop: "-1px",  rotate: "45deg"  }, 0);

  function toggleMenu() {
    menuOpen = !menuOpen;
    if (menuOpen) {
      if (lenis) lenis.stop(); // lock scroll behind the menu
      tl.play();
    } else {
      tl.reverse(); // lenis.start + display:none handled in onReverseComplete
    }
  }

  burgers.forEach(btn => btn.addEventListener("click", toggleMenu));
  if (navBk) navBk.addEventListener("click", () => { if (menuOpen) toggleMenu(); });

  // Current-page links inside the menu don't trigger a Barba navigation
  // (same URL), so nothing would ever close the menu — close it explicitly.
  navMenu.addEventListener("click", (e) => {
    if (e.target.closest("a.w--current") && menuOpen) toggleMenu();
  });

  // Escape closes — namespaced + off/on so re-init across Barba never stacks on document
  $(document)
    .off("keydown.navmenu")
    .on("keydown.navmenu", e => { if (e.key === "Escape" && menuOpen) toggleMenu(); });
}

/* ── Nav hide/reveal on scroll direction — scroll down hides it, scroll up reveals it ──
   The transform targets the nav's inner .u-container, NOT .nav itself: a
   persistent transform on .nav (even translateY(0)) would make it the
   containing block for its fixed children — .nav-menu-bk would then size
   against the nav bar instead of the viewport and never show. It also leaves
   .nav > .nav-spacer free for the CSS entrance animation, so neither system
   fights the other. */
function initNavHide() {
  const nav       = document.querySelector(".nav");
  const navTarget = document.querySelector(".nav > .nav-spacer .u-container"); // the moving part
  const navBk     = document.querySelector(".nav-bk");
  if (!nav || !navTarget || !hasScrollTrigger) return;

  // Re-bound on every call rather than guarded as a singleton — if the nav
  // isn't the exact same persistent DOM node across a Barba transition (e.g.
  // resetWebflow or the container re-render touches it), a stale singleton
  // would keep writing to a detached element and nothing would visibly move.
  // Hide = slide up 4rem + fade out (instead of a full yPercent slide)
  navHideTo        = gsap.quickTo(navTarget, "y", { duration: reducedMotion ? 0 : 0.4, ease: "power3.out" });
  navOpacityTo     = gsap.quickTo(navTarget, "opacity", { duration: reducedMotion ? 0 : 0.4, ease: "power3.out" });
  navBkOpacityTo   = navBk ? gsap.quickTo(navBk, "opacity", { duration: reducedMotion ? 0 : 0.4, ease: "power3.out" }) : null;
  const remPx      = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const hideY      = -4 * remPx; // -4rem in px (gsap "y" is px-based)

  // Each new page starts scrolled at the top, but the quickTo writers keep
  // whatever value they were left at on the PREVIOUS page (e.g. nav hidden
  // after scrolling down before navigating away). Since our logic below only
  // reacts to scroll deltas, nothing would fire to correct that until the
  // user scrolls again — so force an instant snap back to the top state here.
  gsap.set(navTarget, { y: 0, opacity: 1 });
  gsap.set(nav, { clearProps: "transform" }); // wipe any stale transform left by the previous .nav-targeting version
  if (navBk) gsap.set(navBk, { opacity: 0 });

  const revealAt        = 100; // nav stays visible near the very top of the page
  const navBkThreshold  = 300; // .nav-bk only shows once scrolled at least this far down
  let lastY      = window.scrollY;
  let navVisible = true;

  ScrollTrigger.create({
    start: 0,
    end: "max",
    onUpdate: (self) => {
      const y = window.scrollY;
      if (y < revealAt) {
        navHideTo(0); navOpacityTo(1);
        navVisible = true;
      } else if (self.direction === 1 && y > lastY) {
        navHideTo(hideY); navOpacityTo(0); // scrolling down → slide up 4rem + fade out
        navVisible = false;
      } else if (self.direction === -1) {
        navHideTo(0); navOpacityTo(1);     // scrolling up → reveal
        navVisible = true;
      }
      // Top of page = always 0, no matter nav position; otherwise 0.5 only while nav is visible
      navBkOpacityTo?.(y >= navBkThreshold && navVisible ? 0.5 : 0);
      lastY = y;
    },
  });
}

/* ── Current-page links → scroll to top ── */
function initCurrentLinks() {
  $(document)
    .off("click.currentLink")
    .on("click.currentLink", "a.w--current", function (e) {
      if (this.hostname !== window.location.hostname) return; // external links
      if (this.pathname !== window.location.pathname) return; // different page
      if (this.hash) return;                                  // anchor links (#section)

      e.preventDefault();
      e.stopPropagation();
      lenis
        ? lenis.scrollTo(0, { duration: 0.5 })
        : window.scrollTo({ top: 0, behavior: "smooth" });
    });
}

/* ── Custom slider ── */
function initSlider() {
  document.querySelectorAll("[data-slider='component']:not([data-slider='component'] [data-slider='component'])").forEach((component) => {
    if (component.dataset.scriptInitialized) return;
    component.dataset.scriptInitialized = "true";

    const swiperElement = component.querySelector(".slider_element");
    const swiperWrapper = component.querySelector(".slider_list");
    if (!swiperElement || !swiperWrapper) return;

    // Flatten display:contents wrappers added by Webflow
    function flattenDisplayContents(slot) {
      if (!slot) return;
      let child = slot.firstElementChild;
      while (child && child.classList.contains("u-display-contents")) {
        while (child.firstChild) slot.insertBefore(child.firstChild, child);
        slot.removeChild(child);
        child = slot.firstElementChild;
      }
    }
    flattenDisplayContents(swiperWrapper);

    // Unwrap CMS list nesting
    function removeCMSList(slot) {
      const dynList = Array.from(slot.children).find(c => c.classList.contains("w-dyn-list"));
      if (!dynList) return;
      const nestedItems = dynList?.querySelector(".w-dyn-items")?.children;
      if (!nestedItems) return;
      const staticWrapper = [...slot.children];
      [...nestedItems].forEach(el => {
        const c = [...el.children].find(c => !c.classList.contains("w-condition-invisible"));
        if (c) slot.appendChild(c);
      });
      staticWrapper.forEach(el => el.remove());
    }
    removeCMSList(swiperWrapper);

    [...swiperWrapper.children].forEach(el => el.classList.add("swiper-slide"));

    const followFinger        = swiperElement.getAttribute("data-follow-finger")      === "True";
    const freeMode            = swiperElement.getAttribute("data-free-mode")           === "True";
    const mousewheel          = swiperElement.getAttribute("data-mousewheel")          === "True";
    const slideToClickedSlide = swiperElement.getAttribute("data-slide-to-clicked")   === "True";
    const loop                = swiperElement.getAttribute("data-loop")                === "True";
    const speed               = +swiperElement.getAttribute("data-speed") || 600;

    const swiper = new Swiper(swiperElement, {
      slidesPerView:        "auto",
      followFinger,
      loopAdditionalSlides: 10,
      freeMode,
      loop,
      slideToClickedSlide,
      centeredSlides:       false,
      autoHeight:           false,
      speed,
      mousewheel:  { enabled: mousewheel, forceToAxis: true },
      keyboard:    { enabled: true, onlyInViewport: true },
      navigation: {
        nextEl: component.querySelector("[data-slider='next'] button"),
        prevEl: component.querySelector("[data-slider='previous'] button"),
      },
      pagination: {
        el:                component.querySelector(".slider_bullet_list"),
        bulletActiveClass: "is-active",
        bulletClass:       "slider_bullet_item",
        bulletElement:     "button",
        clickable:         true,
      },
      slideActiveClass:          "is-active",
      slideDuplicateActiveClass: "is-active",
    });

    // Track instance so destroySwipers() can clean it up on the next navigation
    swiperInstances.push(swiper);
  });
}

/* ── Blue popup — a blue-popup section carrying [data-popup] becomes a real,
   page-level fixed modal that auto-opens 4s after the page loads (timeline, not
   scrub). Same ingredients as the reveal — full-page overlay + slide-up — but
   fixed to the viewport instead of pinned to a section. Works on all breakpoints.
   Once dismissed (bk click, [data-popup="close"], or Escape), a sessionStorage
   flag skips the auto-open on any later visit this session — e.g. coming back
   to the homepage after closing it once. Clears when the tab/browser closes. */
function initBluePopups() {
  document.querySelectorAll(
    '[data-wf--section-template-1--variant="blue-popup"][data-popup], [data-wf--section-template-2--variant="blue-popup"][data-popup]'
  ).forEach(blue => {
    if (blue.dataset.popupInit || blue.closest(".cta-popup-inner")) return;
    blue.dataset.popupInit = "true";

    const popup = document.createElement("div");
    const bk    = document.createElement("div");
    const inner = document.createElement("div");
    popup.className = "cta-popup";
    bk.className    = "cta-popup-bk";    // full-page overlay (style the dim in CSS)
    inner.className = "cta-popup-inner"; // holds the blue, slides up

    blue.parentNode.insertBefore(popup, blue); // take blue's spot, then move blue in
    inner.appendChild(blue);
    popup.append(bk, inner);

    // popup wrapper never blocks the page; bk/inner do (bk is non-blocking while hidden via autoAlpha)
    Object.assign(popup.style, { position: "fixed", inset: "0px", zIndex: "200", pointerEvents: "none" });
    Object.assign(bk.style,    { position: "absolute", inset: "0px", pointerEvents: "auto" });
    Object.assign(inner.style, { position: "absolute", bottom: "0px", left: "0px", width: "100%", zIndex: "6", pointerEvents: "auto" });

    const tl = gsap.timeline({ paused: true })
      .fromTo(bk,    { autoAlpha: 0 },  { autoAlpha: 1, duration: reducedMotion ? 0 : 0.6, ease: "power2.out" }, 0)
      .fromTo(inner, { yPercent: 100 }, { yPercent: 0,  duration: reducedMotion ? 0 : 0.8, ease: "energy" }, 0);

    let isOpen = false;
    const open  = () => { if (!isOpen) { isOpen = true;  tl.play(); } };
    const close = () => {
      if (!isOpen) return;
      isOpen = false;
      tl.reverse();
      try { sessionStorage.setItem("cta-popup-dismissed", "1"); } catch (err) {} // private mode can throw
    };

    // Skip the auto-open entirely if the user already dismissed it this session —
    // covers coming back to the homepage after closing it once.
    let dismissed = false;
    try { dismissed = sessionStorage.getItem("cta-popup-dismissed") === "1"; } catch (err) {}
    const dc = dismissed ? null : gsap.delayedCall(4, open); // 4s after the page settles

    bk.addEventListener("click", close);  // click the overlay to dismiss
    // any element with [data-popup="close"] inside this popup also closes it
    popup.addEventListener("click", e => {
      if (e.target.closest('[data-popup="close"]')) close();
    });
    const onKey = e => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);

    // Cleaned up on the next Barba transition (afterLeave → teardownPage)
    activeObservers.push({ disconnect: () => {
      dc?.kill(); tl.kill();
      document.removeEventListener("keydown", onKey);
    }});
  });
}

/* ── Sticky CTA reveal — DESKTOP ONLY (≥992px) ──
   Tablet and below: no DOM restructure, no anim, normal scroll.
   Builds:  .cta-wrap (100vh + 1.25×Hblue)
              ├ .cta-sticky (sticky, top 0, 100vh, overflow hidden)
              │   ├ <prev section>  (.section-spacer → min-height 100svh) + .section-overlay
              └ .cta-fixed (FIXED, bottom 0, full width) — outer, toggle controls exit
                  └ .cta-reveal (scrub target) — inner, scrub controls entrance
                      └ <blue section>
   Entrance (scrub, top top → bottom bottom): .cta-reveal yPercent 100→0 — rises from the
   bottom of the SCREEN (fixed wrapper), not the section. Overlay opacity 0→1, spacer 0→-12.
   Exit (toggle): once past the section, .cta-fixed slides down (yPercent 0→100) and back.
   Two layers so the scrub (inner) and the toggle (outer) never fight over the same transform.
   Everything reverts (incl. the DOM append) off desktop. */
function initCtaSticky() {
  if (!hasScrollTrigger) return;

  // Re-evaluate on resize (breakpoint AND the taller-than-viewport check). Bound once
  // — window persists across Barba, so guard against stacking.
  if (!ctaResizeBound) {
    ctaResizeBound = true;
    let t;
    window.addEventListener("resize", () => {
      clearTimeout(t);
      t = setTimeout(initCtaSticky, 200);
    });
  }

  if (ctaMM) ctaMM.revert();   // revert-before-recreate: unwraps prior DOM + kills its STs
  ctaMM = gsap.matchMedia();

  ctaMM.add("(min-width: 992px)", () => {
    // .page_wrap.test → blue is fixed (rises from screen bottom) + disappears on exit.
    // Everywhere else → old version: absolute inside the sticky, no disappear.
    const fixedMode = !!document.querySelector(".page_wrap.test");
    const builds = []; // for the cleanup unwrap when leaving desktop

    // [data-popup] sections are handled by initBluePopups (timed fixed modal) — skip them here
    document.querySelectorAll('[data-wf--section-template-1--variant="blue-popup"]:not([data-popup]), [data-wf--section-template-2--variant="blue-popup"]:not([data-popup])').forEach(blue => {
      if (blue.dataset.ctaInit || blue.closest(".cta-reveal")) return;

      // The reveal pins the blue inside a 100vh sticky, so it can only show a section
      // that fits the viewport. Taller than the screen → skip the anim, leave it in
      // normal flow (re-evaluated on resize below).
      if (blue.offsetHeight > window.innerHeight) return;

      // Section in flow before the blue one. If blue is the lone child of a
      // wrapper (e.g. .contact-section), step up and take that wrapper's prev sibling.
      let prev = blue.previousElementSibling;
      if (!prev && blue.parentElement) prev = blue.parentElement.previousElementSibling;
      if (!prev) return;

      blue.dataset.ctaInit = "true";

      // Original positions captured so cleanup can restore them on resize down
      const prevParent = prev.parentNode, prevNext = prev.nextSibling;
      const blueParent = blue.parentNode, blueNext = blue.nextSibling;
      const prevWasFirst = prev === prevParent.firstElementChild; // first section on the page?

      const ctaWrap   = document.createElement("div");
      const ctaSticky = document.createElement("div");
      const ctaReveal = document.createElement("div");
      ctaWrap.className   = "cta-wrap";
      ctaSticky.className = "cta-sticky";
      ctaReveal.className = "cta-reveal";

      prevParent.insertBefore(ctaWrap, prev); // takes prev's spot in the flow
      ctaSticky.appendChild(prev);            // prev becomes the pinned backdrop
      ctaReveal.appendChild(blue);            // blue rides inside the reveal
      ctaWrap.appendChild(ctaSticky);

      Object.assign(ctaSticky.style, { position: "sticky", top: "0px", height: "100vh", overflow: "hidden" });

      let ctaFixed = null;
      if (fixedMode) {
        // Fixed to the viewport → blue enters from the bottom of the SCREEN.
        // Outer wrapper + inner .cta-reveal so the toggle (exit) and the scrub
        // (entrance) never fight over the same transform.
        ctaFixed = document.createElement("div");
        ctaFixed.className = "cta-fixed";
        ctaFixed.appendChild(ctaReveal);
        ctaWrap.appendChild(ctaFixed); // sibling of sticky — escapes its overflow
        // pointer-events none on the full-width wrapper so it never blocks the page;
        // re-enabled on .cta-reveal (the actual blue content).
        Object.assign(ctaFixed.style, { position: "fixed", bottom: "0px", left: "0px", width: "100%", zIndex: "100", pointerEvents: "none" });
        ctaReveal.style.pointerEvents = "auto";
      } else {
        // Old version — blue rises from the bottom of the SECTION, no disappear.
        ctaSticky.appendChild(ctaReveal);
        Object.assign(ctaReveal.style, { position: "absolute", bottom: "0px", left: "0px", width: "100%", zIndex: "10" });
      }

      const spacer = prev.querySelector(".section-spacer");
      if (spacer) spacer.style.minHeight = "100svh";

      const overlay = document.createElement("div");
      overlay.className = "section-overlay";
      Object.assign(overlay.style, { position: "absolute", inset: "0px", zIndex: "5", opacity: "0" });
      const prevHadStatic = getComputedStyle(prev).position === "static";
      if (prevHadStatic) prev.style.position = "relative"; // anchor the overlay
      prev.appendChild(overlay);

      gsap.set(ctaReveal, { yPercent: 100 }); // primed below the screen, no flash before ST inits

      // .cta-wrap height = viewport + 1.25× blue's natural height — recomputed every refresh
      const setHeight = () => { ctaWrap.style.height = "calc(100vh + " + (blue.offsetHeight * 1.25) + "px)"; };
      setHeight();

      // Entrance — inner scrubs up from the screen bottom (kept as scrub)
      ScrollTrigger.create({
        trigger: ctaWrap,
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        invalidateOnRefresh: true,
        onRefreshInit: setHeight,
        animation: gsap.fromTo(ctaReveal, { yPercent: 100 }, { yPercent: 0, ease: "none" }),
      });

      // Backdrop dim
      ScrollTrigger.create({
        trigger: ctaWrap,
        start: "top top",
        end: "bottom bottom",
        scrub: true,
        animation: gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, ease: "none" }),
      });

      // Backdrop parallax — starts earlier (top bottom) on non-test pages,
      // but a first-child section (top of the page) keeps top top.
      if (spacer) {
        ScrollTrigger.create({
          trigger: ctaWrap,
          start: (fixedMode || prevWasFirst) ? "top top" : "top bottom",
          end: "bottom bottom",
          scrub: true,
          animation: gsap.fromTo(spacer,
            { yPercent: prevWasFirst ? 0 : 10 },
            { yPercent: prevWasFirst ? -12 : -10, ease: "none" }),
        });
      }

      // Exit — TOGGLE (not scrub), test page only: once scrolled past the section,
      // the fixed wrapper slides down; reverses if you scroll back up.
      if (fixedMode) {
        const exitTween = gsap.fromTo(ctaFixed,
          { yPercent: 0 },
          { yPercent: 100, duration: reducedMotion ? 0 : 0.6, ease: "power3.in", paused: true });

        ScrollTrigger.create({
          trigger: ctaWrap,
          start: "bottom 92%", // hides shortly after the reveal completes (bottom bottom)
          onEnter: () => exitTween.play(),       // passed the section → hide
          onLeaveBack: () => exitTween.reverse(), // scrolled back up → show again
        });
      }

      builds.push({ blue, prev, spacer, overlay, ctaWrap, prevParent, prevNext, blueParent, blueNext, prevHadStatic });
    });

    // Cleanup on leaving desktop — unwrap the DOM back to its original shape.
    // matchMedia auto-kills the ScrollTriggers/tweens; we only undo the manual append + styles.
    return () => {
      builds.forEach(({ blue, prev, spacer, overlay, ctaWrap, prevParent, prevNext, blueParent, blueNext, prevHadStatic }) => {
        overlay.remove();
        if (spacer) spacer.style.minHeight = "";
        if (prevHadStatic) prev.style.position = "";

        // Restore blue then prev to their original slots (skip if DOM was torn down by Barba)
        if (blueParent.isConnected) blueParent.insertBefore(blue, blueNext);
        if (prevParent.isConnected) prevParent.insertBefore(prev, prevNext);
        ctaWrap.remove();
        delete blue.dataset.ctaInit;
      });
    };
  });
}

/* ── Parallax ── */
function initParallax() {
  // Variant-based visuals — move the .u-image/video inside the [data-parralax] wrapper
  gsap.utils.toArray('[data-parralax="True"]').forEach(section => {
    const media = section.querySelector(".u-image, video");
    if (!media) return;

    gsap.fromTo(media, { yPercent: 0 }, {
      yPercent: -15,
      ease: "none",
      scrollTrigger: {
        trigger: section,
        start: "top bottom",
        end:   "bottom top",
        scrub: true,
      }
    });
  });

  // Attribute-based images — same movement. Height + effect go on the image itself;
  // its wrapper is clipped so the drift never spills. Works whether [parralax] sits
  // on the image or on a wrapper around it.
  gsap.utils.toArray("[parralax]").forEach(el => {
    const img = el.tagName === "IMG" ? el : el.querySelector(".u-image, img, video");
    if (!img) return;

    const wrapper = img.parentElement;
    if (wrapper) gsap.set(wrapper, { overflow: "hidden" });
    gsap.set(img, { height: "120%" });

    gsap.fromTo(img, { yPercent: 0 }, {
      yPercent: -15,
      ease: "none",
      scrollTrigger: {
        trigger: wrapper || el,
        start: "top bottom",
        end:   "bottom top",
        scrub: true,
      }
    });
  });
}

/* ── Radio filter: "All" button active state ── */
function initRadioFilter() {
  const radioList = document.querySelector(".filters-coll-list");
  if (!radioList) return;

  function updateAllRadio() {
    const labels = radioList.querySelectorAll(".filter-btn.w-radio");
    const [firstLabel, ...otherLabels] = labels;
    if (!firstLabel) return;
    const anyOtherActive = otherLabels.some(l => l.classList.contains("is-active"));
    firstLabel.classList.toggle("is-active", !anyOtherActive);
  }

  updateAllRadio(); // run immediately on init

  const obs = new MutationObserver(updateAllRadio);
  obs.observe(radioList, { attributes: true, attributeFilter: ["class"], subtree: true });
  activeObservers.push(obs); // will be disconnected on next transition
}

/* ── Bullets → .list — reformat every .bullets-rt richtext as a .list structure ──
   <li>7 <strong>Modèles</strong></li>  →  .list-item.u-grid-2 [ left "7" | right "Modèles" ] */
function initBulletsToList() {
  document.querySelectorAll(".bullets-rt").forEach(rt => {
    const list = document.createElement("div");
    list.className = "list";

    rt.querySelectorAll("li").forEach(li => {
      const strong = li.querySelector("strong");
      const right  = strong ? strong.textContent.trim() : "";

      const clone = li.cloneNode(true);                       // left = everything that isn't <strong>
      clone.querySelectorAll("strong").forEach(s => s.remove());
      const left = clone.textContent.trim();

      const item = document.createElement("div");
      item.className = "list-item u-grid-2";

      const l = document.createElement("div");
      l.className = "list-item-txt-left u-text-style-main u-font-secondary";
      l.textContent = left;

      const r = document.createElement("div");
      r.className = "list-item-txt-right u-text-style-main";
      r.textContent = right;

      item.append(l, r);
      list.appendChild(item);
    });

    rt.replaceWith(list); // swap the richtext for the formatted list
  });
}

/* ── Popup — slide-up modal, opened by [popup-open="id"] ──
   .popup-contain lives outside the Barba container, so it persists across
   navigations; delegated listeners are namespaced + off/on so they never stack. */
function initPopup() {
  const container = document.querySelector(".popup-contain");
  if (!container) return;

  // Force-close instantly if somehow still open during a transition
  if (popupState.isOpen) closePopup(true);

  // Always query live DOM — never cache across Barba transitions
  function ui() {
    return {
      $contain: $(".popup-contain"),
      $wrap:    $(".popup-contain .popup-wrap"),
      $bk:      $(".popup-contain .popup-bk"),
      $blur:    $(".popup-contain .popup-blur"),
      $bottom:  $(".popup-contain .popup-bottom"),
    };
  }

  function killBottomST() {
    if (popupState.bottomST) popupState.bottomST.kill();
    popupState.bottomST      = null;
    popupState.bottomVisible = false;
  }

  // Tracks whether the popup is scrolled to its bottom, so closing exits
  // in the direction the user came from
  function setupBottomST() {
    killBottomST();
    const { $bottom, $wrap } = ui();
    if (!$bottom.length || !hasScrollTrigger) return;

    popupState.bottomST = ScrollTrigger.create({
      trigger:   $bottom[0],
      scroller:  $wrap[0],
      start:     "top bottom",
      end:       "top top",
      onToggle:  self => (popupState.bottomVisible = self.isActive),
      onRefresh: self => (popupState.bottomVisible = self.isActive),
    });
    popupState.bottomST.refresh();
  }

  function buildPopupTl() {
    const { $contain, $wrap, $bk, $blur } = ui();

    if (popupState.tl) popupState.tl.kill();
    gsap.killTweensOf([$wrap, $bk, $blur]);

    gsap.set($contain, { display: "block" });
    gsap.set($bk,      { opacity: 0 });
    gsap.set($blur,    { backdropFilter: "blur(0rem)", WebkitBackdropFilter: "blur(0rem)" });
    gsap.set($wrap,    { y: "100vh" });

    popupState.tl = gsap.timeline({ paused: true, defaults: { ease: "power3.out" } })
      .to($bk,   { opacity: 1, duration: reducedMotion ? 0 : 0.5 }, 0)
      .to($blur, { backdropFilter: "blur(0.25rem)", WebkitBackdropFilter: "blur(0.25rem)",
                   duration: reducedMotion ? 0 : 0.5, ease: "power2.out" }, 0)
      .to($wrap, { y: "0vh", duration: reducedMotion ? 0 : 0.65, ease: "energy" }, 0);

    popupState.tl.eventCallback("onComplete", setupBottomST);
    return popupState.tl;
  }

  function openPopup(id) {
    if (popupState.isOpen) return;
    const { $wrap } = ui();

    $(".popup-contain .popup").hide();
    const $target = $('.popup-contain .popup[popup-id="' + id + '"]');
    if (!$target.length) return;
    $target.show();

    popupState.isOpen = true;
    $wrap[0].scrollTop = 0;
    if (lenis) lenis.stop();
    buildPopupTl().play(0);
  }

  function closePopup(immediate) {
    if (!popupState.isOpen) return;
    popupState.isOpen = false;

    const { $contain, $wrap, $bk, $blur } = ui();
    const closeY = popupState.bottomVisible ? "-100vh" : "100vh";
    killBottomST();
    gsap.killTweensOf([$wrap, $bk, $blur]);

    if (immediate || reducedMotion) {
      $contain.hide();
      gsap.set([$wrap, $bk, $blur], { clearProps: "all" });
      if (popupState.tl) { popupState.tl.kill(); popupState.tl = null; }
      if (lenis) lenis.start();
      return;
    }

    gsap.timeline({
      defaults: { ease: "power3.in" },
      onComplete: () => {
        $wrap[0].scrollTop = 0;
        $contain.hide();
        gsap.set([$wrap, $bk, $blur], { clearProps: "all" });
        if (popupState.tl) { popupState.tl.kill(); popupState.tl = null; }
        if (lenis) lenis.start();
      },
    })
      .to($blur, { backdropFilter: "blur(0rem)", WebkitBackdropFilter: "blur(0rem)", duration: 0.45, ease: "power2.in" }, 0)
      .to($bk,   { opacity: 0, duration: 0.45 }, 0)
      .to($wrap, { y: closeY, duration: 0.32, ease: "power3.in" }, 0);
  }

  // Namespace = 'popup' — .off() before .on() so re-init never stacks listeners
  $(document).off("click.popup keydown.popup");

  $(document).on("click.popup", "[popup-open], [open-popup]", function (e) {
    e.preventDefault();
    openPopup($(this).attr("popup-open") || $(this).attr("open-popup"));
  });

  $(document).on("click.popup", '[data-popup="close"], .popup-bk, .popup-blur', function (e) {
    e.preventDefault();
    closePopup(false);
  });

  $(document).on("click.popup", ".popup-wrap", function (e) {
    if ($(e.target).closest(".popup").length) return;
    closePopup(false);
  });

  $(document).on("keydown.popup", function (e) {
    if (e.key === "Escape") closePopup(false);
  });

  ui().$contain.hide(); // hidden on load
}

/* ── Inclusions — click a category to show its accordion items ── */
function initInclusions() {
  const cats  = document.querySelectorAll(".map-coll-item[inclu-category]");
  const items = document.querySelectorAll(".accordion_item[inclu-category]");
  if (!cats.length || !items.length) return;

  function show(cat) {
    cats.forEach(c => c.classList.toggle("is-active", c.getAttribute("inclu-category") === cat));

    const shown = [];
    items.forEach(it => {
      const on = it.getAttribute("inclu-category") === cat;
      it.style.display = on ? "" : "none";
      if (on) shown.push(it);
    });

    if (shown.length) {
      gsap.fromTo(shown, { opacity: 0, y: 8 },
        { opacity: 1, y: 0, duration: reducedMotion ? 0 : 0.45, ease: "power3.out",
          stagger: reducedMotion ? 0 : 0.04, overwrite: "auto" });
    }

    if (hasScrollTrigger) ScrollTrigger.refresh(); // list height changed
  }

  cats.forEach(c => c.addEventListener("click", () => show(c.getAttribute("inclu-category"))));

  show(cats[0].getAttribute("inclu-category")); // default → first category
}

/* ── Photo carousel — auto crossfade between the .u-visual slides every 3s ── */
function initPhotoCarousel() {
  document.querySelectorAll(".photo-caroussel-slot").forEach(slot => {
    const visuals = [...slot.querySelectorAll(".u-visual")];
    if (visuals.length < 2) return;

    // First visible, the rest hidden
    gsap.set(visuals, { autoAlpha: 0 });
    gsap.set(visuals[0], { autoAlpha: 1 });

    let i = 0;
    const advance = () => {
      const cur = visuals[i];
      i = (i + 1) % visuals.length;
      const nxt = visuals[i];
      const d = reducedMotion ? 0 : 1;
      gsap.to(nxt, { autoAlpha: 1, duration: d, ease: "power2.inOut" }); // crossfade in
      gsap.to(cur, { autoAlpha: 0, duration: d, ease: "power2.inOut" }); // …out
    };

    // Hold 3s, advance, repeat
    const tl = gsap.timeline({ repeat: -1 }).to({}, { duration: 3 }).call(advance);
    activeObservers.push({ disconnect: () => tl.kill() });
  });
}

/* ── Model colours — click a swatch to cross-fade to its image (paired by index) ── */
function initModelColors() {
  document.querySelectorAll(".model-color").forEach(gallery => {
    // Parent holds both the images and the swatches — scoping here keeps each
    // CMS card independent (closest section would collect every card's swatches)
    const scope = gallery.parentElement;
    const imgs  = gallery.querySelectorAll(".model-color-opt-img");
    const opts  = scope ? scope.querySelectorAll(".model-color-opt") : [];
    if (!imgs.length || !opts.length) return;

    let current = -1;

    function show(i, instant) {
      if (i === current) return;
      const prev = current;
      current = i;

      opts.forEach((o, n) => o.classList.toggle("is-active", n === i));

      const next = imgs[i];
      next.style.display = ""; // visible before it fades in

      if (instant || reducedMotion) {
        imgs.forEach((img, n) => {
          gsap.set(img, { opacity: n === i ? 1 : 0 });
          img.style.display = n === i ? "" : "none";
        });
        return;
      }

      // Both stay visible for the duration — the outgoing one is hidden only after
      gsap.to(next, { opacity: 1, duration: 0.45, ease: "power2.out", overwrite: "auto" });

      if (prev > -1) {
        const out = imgs[prev];
        gsap.to(out, {
          opacity: 0, duration: 0.45, ease: "power2.out", overwrite: "auto",
          onComplete: () => { if (current !== prev) out.style.display = "none"; },
        });
      }
    }

    opts.forEach((o, i) => o.addEventListener("click", () => show(i)));

    show(0, true); // default → first option
  });
}

/* ── Mapbox — custom interactive map (replaces NoCodeFlow on the custom page) ──
   Minimal base for now: load the lib, drop a marker per lieu, fit to bounds, and
   remove the instance cleanly on Barba teardown (WebGL context must be released).
   Filter / hover / tooltips / zoom buttons come next. */
// Public Mapbox token (pk.) set in Webflow's footer as window.OP_MAPBOX_TOKEN,
// so no token lives in this repo. Restrict it to the site's domains in Mapbox.
const MAPBOX_TOKEN   = window.OP_MAPBOX_TOKEN || "";
const MAPBOX_STYLE   = "mapbox://styles/marketing2026/cms6i8g2q001o01sx3zipgg19";
const MAPBOX_VERSION = "v3.9.0";

let mapboxLoading = null;
let mapInstance   = null;

function loadMapbox() {
  if (window.mapboxgl) return Promise.resolve(window.mapboxgl);
  if (mapboxLoading)   return mapboxLoading;

  mapboxLoading = new Promise((resolve, reject) => {
    if (!document.querySelector("link[data-mapbox-gl]")) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = `https://api.mapbox.com/mapbox-gl-js/${MAPBOX_VERSION}/mapbox-gl.css`;
      link.setAttribute("data-mapbox-gl", "");
      document.head.appendChild(link);
    }
    const script = document.createElement("script");
    script.src = `https://api.mapbox.com/mapbox-gl-js/${MAPBOX_VERSION}/mapbox-gl.js`;
    script.onload  = () => resolve(window.mapboxgl);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return mapboxLoading;
}

function initMapbox() {
  const host = document.querySelector(".cru-ncf-map");
  if (!host || !MAPBOX_TOKEN) return;

  // Read every lieu + its coords. Two [mapitemidentifyer] per item (unresolved
  // {{wf}} tokens + real numbers) — keep the one whose lat/long parse as numbers.
  const points = [...document.querySelectorAll(".lieux-item[lieu]")].map(item => {
    let lat = NaN, lng = NaN;
    item.querySelectorAll('[ncf="mapitemidentifyer"]').forEach(id => {
      const la = parseFloat(id.getAttribute("data-ncf-lat"));
      const ln = parseFloat(id.getAttribute("data-ncf-long"));
      if (!isNaN(la) && !isNaN(ln)) { lat = la; lng = ln; }
    });
    return { item, slug: item.getAttribute("lieu"), lat, lng };
  }).filter(p => !isNaN(p.lat) && !isNaN(p.lng));

  if (!points.length) return;

  // Dedicated GL canvas inside .cru-ncf-map (absolute, above the loading spinner)
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  let canvas = host.querySelector(".map-gl");
  if (!canvas) {
    canvas = document.createElement("div");
    canvas.className = "map-gl";
    Object.assign(canvas.style, { position: "absolute", inset: "0px", zIndex: "10" });
    host.appendChild(canvas);
  }

  loadMapbox().then(mapboxgl => {
    if (!canvas.isConnected) return; // Barba navigated away before the lib finished loading

    mapboxgl.accessToken = MAPBOX_TOKEN;
    const map = new mapboxgl.Map({
      container: canvas,
      style: MAPBOX_STYLE,
      center: [points[0].lng, points[0].lat],
      zoom: 12,
      bearing: 180, // flipped — north points down, so the river reads at the bottom
      scrollZoom: false, // don't hijack page scroll — custom zoom buttons come later
      attributionControl: false, // hide the bottom-right Mapbox/OSM credit
    });
    mapInstance = map;

    map.on("load", () => {
      const spinner = host.querySelector(".ncf-map-loading-state");
      if (spinner) spinner.style.display = "none";

      // Stewart Village zone — filled polygon + outline (brand Pin)
      const STEWART_ZONE = [
        [-75.3041188, 45.532582], [-75.3031512, 45.5300588], [-75.3003748, 45.5307408],
        [-75.2985359, 45.5267244], [-75.2883517, 45.5289434], [-75.2882436, 45.5294847],
        [-75.2888565, 45.5307224], [-75.2905282, 45.5332752], [-75.2908581, 45.5337835],
        [-75.2875265, 45.5347309], [-75.2875265, 45.5349851], [-75.2879883, 45.5353779],
        [-75.2889119, 45.5357014], [-75.2920816, 45.5360954], [-75.2962679, 45.5352624],
        [-75.300519, 45.5339486], [-75.3041188, 45.532582],
      ];
      map.addSource("stewart-zone", {
        type: "geojson",
        data: { type: "Feature", geometry: { type: "Polygon", coordinates: [STEWART_ZONE] } },
      });
      map.addLayer({ id: "stewart-zone-fill", type: "fill", source: "stewart-zone",
        paint: { "fill-color": "#40322F", "fill-opacity": 0.18 } });
      map.addLayer({ id: "stewart-zone-line", type: "line", source: "stewart-zone",
        paint: { "line-color": "#40322F", "line-width": 1 } });

      // Logo "Village Stewart" at a fixed GPS point — an HTML Marker with the
      // SVG inlined (fetched once), fills swapped to currentColor so the
      // wrapper's CSS `color` drives the tint. Replaces the old text label.
      const logoEl = document.createElement("div");
      Object.assign(logoEl.style, { width: "120px", color: "#40322F", pointerEvents: "none" });
      fetch("https://cdn.prod.website-files.com/6a258509bd49a0c0bc32849b/6a6cd5e5e317d4ecf94aded7_Calque_1.svg")
        .then(r => r.text())
        .then(svgText => {
          // hex fills → currentColor (leaves fill="none" on the root untouched)
          logoEl.innerHTML = svgText.replace(/fill="#[0-9a-fA-F]{3,8}"/g, 'fill="currentColor"');
          const svg = logoEl.querySelector("svg");
          if (svg) {
            svg.removeAttribute("width");
            svg.removeAttribute("height");
            Object.assign(svg.style, { width: "100%", height: "auto", display: "block" });
          }
        })
        .catch(() => { logoEl.textContent = "Village Stewart"; }); // fetch failed → plain text fallback
      new mapboxgl.Marker({ element: logoEl, anchor: "center" })
        .setLngLat([-75.2946181, 45.53257])
        .addTo(map);

      const pinTemplate = document.querySelector('[ncf="mapicon"].cru-ncf-pin');
      const tooltips    = [...document.querySelectorAll('[ncf="mapoverlays"]')]; // same order as lieux

      let activePoint = null;

      // Tooltip show/hide — quick fade + tiny slide. overwrite:true so fast hover
      // in/out never stacks half-finished tweens.
      const showTip = tip => { if (!tip) return;
        gsap.fromTo(tip, { autoAlpha: 0, y: 4 }, { autoAlpha: 1, y: 0, duration: 0.2, ease: "power2.out", overwrite: true }); };
      const hideTip = tip => { if (!tip) return;
        gsap.to(tip, { autoAlpha: 0, y: -4, duration: 0.15, ease: "power2.in", overwrite: true }); };

      // Focus = the active pin, else the hovered one. It stays at opacity 1; the rest
      // fade to 0.5 — applied directly (JS) on both pins AND list items, as before.
      let hoverPoint = null;
      const refreshDim = () => {
        const focus = activePoint || hoverPoint;
        points.forEach(p => {
          const on = !focus || p === focus;
          gsap.to(p.pin,  { opacity: on ? 1 : 0.5, duration: 0.25, ease: "power2.out", overwrite: "auto" });
          gsap.to(p.item, { opacity: on ? 1 : 0.5, duration: 0.25, ease: "power2.out", overwrite: "auto" });
        });
      };

      const hover = (p, on) => {
        if (p === activePoint) return;            // don't fight the active state
        hoverPoint = on ? p : (hoverPoint === p ? null : hoverPoint);
        p.pin.classList.toggle("hover", on);
        p.item.classList.toggle("hover", on);     // list item reflects hover too
        if (on) showTip(p.tip); else hideTip(p.tip);
        refreshDim();
      };

      const setActive = p => {
        if (activePoint && activePoint !== p) {
          activePoint.pin.classList.remove("active");
          activePoint.item.classList.remove("is-active");
          activePoint.pin.style.zIndex = "";
          hideTip(activePoint.tip);
        }
        hoverPoint = null;
        activePoint = p;
        p.pin.classList.remove("hover");
        p.item.classList.remove("hover");
        p.pin.classList.add("active");
        p.item.classList.add("is-active"); // list item reflects active too
        p.pin.style.zIndex = "10";  // active pin above the others
        showTip(p.tip);
        refreshDim();               // dim the rest to 0.5
        map.flyTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14) });
      };

      const clearActive = () => {
        if (!activePoint) return;
        activePoint.pin.classList.remove("active");
        activePoint.item.classList.remove("is-active");
        activePoint.pin.style.zIndex = "";
        hideTip(activePoint.tip);
        activePoint = null;
        refreshDim(); // everything back to full opacity
      };

      points.forEach((p, i) => {
        // The pin IS the marker element (as in the working base) so Mapbox's own
        // .mapboxgl-marker positioning is untouched. Tooltip is nested inside it —
        // it anchors to the pin (position:absolute from .mapboxgl-marker) and, being
        // out of flow, doesn't shift the marker.
        const pin = pinTemplate ? pinTemplate.cloneNode(true) : document.createElement("div");
        pin.classList.add("cru-ncf-pin");
        pin.classList.remove("hover", "active");
        pin.style.display = "block";
        pin.style.cursor  = "pointer";

        let tip = null;
        if (tooltips[i]) {
          tip = tooltips[i].cloneNode(true);
          tip.removeAttribute("ncf"); // escape the site's [ncf=mapoverlays]{display:none} rule
          Object.assign(tip.style, {
            position: "absolute", bottom: "100%", left: "50%",
            pointerEvents: "none", width: "max-content",
            whiteSpace: "nowrap", textAlign: "center",
          });
          // nowrap on the inner text too — a nested white-space:normal was re-wrapping it
          tip.querySelectorAll("*").forEach(n => { n.style.whiteSpace = "nowrap"; });
          gsap.set(tip, { xPercent: -50, autoAlpha: 0 }); // centred + hidden; y animates on show/hide
          pin.appendChild(tip);
        }

        p.pin = pin;
        p.tip = tip;
        p.marker = new mapboxgl.Marker({ element: pin }).setLngLat([p.lng, p.lat]).addTo(map);

        const enter = () => hover(p, true);
        const leave = () => hover(p, false);
        pin.addEventListener("mouseenter", enter);
        pin.addEventListener("mouseleave", leave);
        pin.addEventListener("click", () => setActive(p));
        p.item.addEventListener("mouseenter", enter);
        p.item.addEventListener("mouseleave", leave);
        p.item.addEventListener("click", () => setActive(p));
      });

      // Category filter — show matching lieux/markers, fit to them.
      // cat === null → the "All" button: show everything.
      const allBtn = document.querySelector(".map-coll-item.is-all");
      const cats   = [...document.querySelectorAll(".map-coll-item[map-category]")];
      // The All button lives in the outer static list; move it INTO the categories'
      // own (CMS) list as first child so it sits inline with them.
      const list   = cats.length ? cats[0].parentElement : null;
      if (allBtn && list) list.insertBefore(allBtn, list.firstChild);

      function showCategory(cat) {
        cats.forEach(c => c.classList.toggle("is-active", cat !== null && c.getAttribute("map-category") === cat));
        if (allBtn) allBtn.classList.toggle("is-active", cat === null);

        // reset highlight state — clear hover + any pin dim from the previous view.
        // (Item opacity is left to the staggered entrance below, so it always animates.)
        hoverPoint = null;
        if (activePoint && !(cat === null || activePoint.item.getAttribute("lieu-category") === cat)) clearActive();
        points.forEach(p => {
          const focus = activePoint;
          gsap.set(p.pin, { opacity: !focus || p === focus ? 1 : 0.5 });
          p.pin.classList.remove("hover");
          p.item.classList.remove("hover");
        });

        const bounds = new mapboxgl.LngLatBounds();
        const shown = [];
        points.forEach(p => {
          const inCat    = p.item.getAttribute("lieu-category") === cat;
          const markerOn = cat === null || inCat;
          const itemOn   = cat !== null && inCat; // "All" → markers only, no list items (too many)
          p.marker.getElement().style.display = markerOn ? "" : "none";
          p.item.style.display = itemOn ? "" : "none";
          if (markerOn) bounds.extend([p.lng, p.lat]);
          if (itemOn) shown.push(p.item);
        });

        // Entrance for the items that just appeared — quick staggered fade + rise
        if (shown.length) {
          gsap.fromTo(shown, { opacity: 0, y: 16 },
            { opacity: 1, y: 0, duration: reducedMotion ? 0 : 0.5, ease: "power3.out",
              stagger: reducedMotion ? 0 : 0.05, overwrite: "auto" });
        }

        // The village polygon is always part of the frame — a category whose markers
        // sit across town must not push Stewart Village out of view.
        STEWART_ZONE.forEach(pt => bounds.extend(pt));
        const isAll = cat === null;
        if (!bounds.isEmpty()) map.fitBounds(bounds, {
          padding: isAll ? 80 : 70, // default "All" view breathes more — the whole village reads at a glance
          maxZoom: isAll ? 13.8 : 15,
          duration: 600,
          bearing: 180,
        });

        if (hasScrollTrigger) ScrollTrigger.refresh(); // list items toggled display — page height changed
      }

      cats.forEach(c => c.addEventListener("click", () => showCategory(c.getAttribute("map-category"))));
      if (allBtn) allBtn.addEventListener("click", () => showCategory(null));

      // default → All (else the marked/first category, else just fit everything)
      if (allBtn) {
        showCategory(null);
      } else if (cats.length) {
        const initial = cats.find(c => c.classList.contains("is-active")) || cats[0];
        showCategory(initial.getAttribute("map-category"));
      } else {
        const all = new mapboxgl.LngLatBounds();
        points.forEach(p => all.extend([p.lng, p.lat]));
        STEWART_ZONE.forEach(pt => all.extend(pt));
        if (!all.isEmpty()) map.fitBounds(all, { padding: 80, maxZoom: 13.8, duration: 0, bearing: 180 });
      }

      // Custom zoom buttons
      const zin  = document.querySelector('[ncf="mapzoomin"]');
      const zout = document.querySelector('[ncf="mapzoomout"]');
      if (zin)  zin.addEventListener("click",  () => map.zoomIn());
      if (zout) zout.addEventListener("click", () => map.zoomOut());
    });
  }).catch(() => {});

  // Release the WebGL context on the next Barba transition
  activeObservers.push({ disconnect: () => {
    if (mapInstance) { mapInstance.remove(); mapInstance = null; }
  }});
}

/* ── Map — category filter + lieu/dot hover pairing ──
   Lieux and dots are paired by slug: [lieu] ↔ [map-dot-lieu].
   Base state: dots + lieux hidden via display until a category is active; once
   shown, both sit at opacity 1 (never shown on All). Category switches use a
   real exit→enter crossfade — items leaving fade out and only get display:none
   once the fade completes, so nothing pops instantly; entering items fade in
   slightly delayed so the two never visually collide. Selecting a specific
   category dims the background image to 0.3 (full opacity on All). Hovering a
   lieu/dot highlights that pair at opacity 1 and dims the rest to 0.5.
   Hovering an INACTIVE category tag (while another is truly active) previews
   that category's dots at 0.3 opacity without switching the real selection. */
function initMap() {
  if (document.querySelector(".cru-ncf-map")) return; // Mapbox page → initMapbox owns filtering

  const mainImg = document.querySelector("img.is-main"); // background only
  const allBtn  = document.querySelector(".map-coll-item.is-all");
  const cats    = [...document.querySelectorAll(".map-coll-item[map-category]")];
  const lieux   = document.querySelectorAll(".lieux-item[lieu-category]");
  const dots    = document.querySelectorAll(".map-dots-item[map-dot-lieu]");
  if (!cats.length || !lieux.length) return;

  // Move the All button into the CMS category list so it sits inline (mirrors initMapbox)
  const list = cats[0].parentElement;
  if (allBtn && list) list.insertBefore(allBtn, list.firstChild);

  const lieuSlug = el => el.getAttribute("lieu");
  let activeCat  = null; // tracks the currently selected category (null = All)

  const DUR  = reducedMotion ? 0 : 0.35;
  const EASE = "power2.out";

  // ── Base state: dots visible at opacity 1 once shown (mirrors lieux), background
  //    at full opacity. dots also carry stale Webflow IX2 inline styles
  //    (opacity:0, scale:0.5) — clear those first so our own opacity control isn't fighting them.
  dots.forEach(d => gsap.set(d, { opacity: 1, display: "none", clearProps: "transform" }));
  if (mainImg) gsap.set(mainImg, { opacity: 1 });
  lieux.forEach(l => gsap.set(l, { display: "none" }));

  function setDim(activeSlug) {
    dots.forEach(d => {
      if (d.style.display === "none") return; // only touch dots visible for the current category
      const on = !activeSlug || d.getAttribute("map-dot-lieu") === activeSlug;
      gsap.to(d, { opacity: on ? 1 : 0.5, duration: DUR, ease: EASE, overwrite: "auto" });
    });
    lieux.forEach(l => {
      if (l.style.display === "none") return; // only touch items visible for the current category
      const on = !activeSlug || lieuSlug(l) === activeSlug;
      gsap.to(l, { opacity: on ? 1 : 0.5, duration: DUR, ease: EASE, overwrite: "auto" });
    });
  }

  let showGen = 0; // bumped on every showCategory call — stale exit→enter callbacks bail out

  function showCategory(cat) {
    const gen = ++showGen;
    activeCat = cat;
    cats.forEach(c => c.classList.toggle("is-active", cat !== null && c.getAttribute("map-category") === cat));
    if (allBtn) allBtn.classList.toggle("is-active", cat === null);

    const EXIT_DUR    = reducedMotion ? 0 : 0.3;
    const ENTER_DELAY = reducedMotion ? 0 : 0.15; // let the exit clear before the entrance pops in

    // ── Sort lieux into entering / leaving / staying-visible-unchanged
    const enterLieux = [], leaveLieux = [];
    lieux.forEach(l => {
      const on      = cat !== null && l.getAttribute("lieu-category") === cat;
      const visible = l.style.display !== "none";
      if (on && !visible) enterLieux.push(l);
      else if (!on && visible) leaveLieux.push(l);
    });

    // ── Same for dots, but a dot already visible + matching (e.g. left mid-preview)
    //    just needs its opacity settled to 1 rather than a full re-entrance.
    const enterDots = [], leaveDots = [];
    dots.forEach(d => {
      const on      = cat !== null && d.getAttribute("map-dot-category") === cat;
      const visible = d.style.display !== "none";
      if (on && !visible) enterDots.push(d);
      else if (!on && visible) leaveDots.push(d);
      else if (on && visible) gsap.to(d, { opacity: 1, duration: DUR, ease: EASE, overwrite: "auto" });
    });

    // ── Lieux entrance, factored out so it only ever runs once the exit
    //    (if any) has fully collapsed — never in parallel with it.
    const runLieuxEnter = () => {
      if (!enterLieux.length) return;
      enterLieux.forEach(l => l.style.display = "");
      gsap.fromTo(enterLieux, { opacity: 0, y: 16 },
        { opacity: 1, y: 0, duration: reducedMotion ? 0 : 0.5, ease: "power3.out",
          stagger: reducedMotion ? 0 : 0.02, overwrite: "auto",
          onStart: () => { if (hasScrollTrigger) ScrollTrigger.refresh(); } });
    };

    // ── Exit — fade out first, THEN hide (layout holds until the fade finishes).
    //    Lieux are in-flow list items: if the entrance ran in parallel, the
    //    leaving item (still display:block, fading) and the entering item
    //    (already display:"", fading in) would BOTH occupy layout space at
    //    once — the wrapper's height would spike then snap back down the
    //    moment the leaver gets display:none. So the lieux entrance is
    //    chained strictly after the exit collapses (or fires immediately if
    //    nothing is leaving).
    if (leaveLieux.length) {
      gsap.to(leaveLieux, {
        opacity: 0, y: -8, duration: EXIT_DUR, ease: "power2.in",
        stagger: reducedMotion ? 0 : 0.015, overwrite: "auto",
        onComplete: () => {
          if (gen !== showGen) return; // a newer showCategory took over — don't finish this one
          leaveLieux.forEach(l => l.style.display = "none");
          if (hasScrollTrigger) ScrollTrigger.refresh();
          runLieuxEnter();
        },
      });
    } else {
      runLieuxEnter();
    }

    // Dots are absolutely positioned on the map image — no layout impact,
    // so a parallel, slightly-delayed crossfade is safe here.
    if (leaveDots.length) {
      gsap.to(leaveDots, {
        opacity: 0, duration: EXIT_DUR, ease: "power2.in",
        stagger: reducedMotion ? 0 : 0.01, overwrite: "auto",
        onComplete: () => { if (gen === showGen) leaveDots.forEach(d => d.style.display = "none"); },
      });
    }
    if (enterDots.length) {
      enterDots.forEach(d => d.style.display = "");
      gsap.fromTo(enterDots, { opacity: 0 },
        { opacity: 1, duration: reducedMotion ? 0 : 0.5, ease: "power2.out",
          delay: leaveDots.length ? ENTER_DELAY : 0,
          stagger: reducedMotion ? 0 : 0.015, overwrite: "auto" });
    }

    if (hasScrollTrigger) ScrollTrigger.refresh(); // immediate pass; exit/enter chain refreshes again as it settles

    // Background dims as soon as a specific category is active, full opacity on All
    if (mainImg) gsap.to(mainImg, { opacity: cat !== null ? 0.3 : 1, duration: DUR, ease: EASE, overwrite: "auto" });
  }

  // Hovering an inactive category (while another is truly active) previews its
  // dots at 0.3 opacity, without switching the actual selection.
  function previewCategory(hoverCat) {
    if (hoverCat === null) {
      // Mouse left — hide anything that isn't part of the real active category
      dots.forEach(d => {
        if (activeCat !== null && d.getAttribute("map-dot-category") === activeCat) return; // leave active dots alone
        if (d.style.display === "none") return;
        gsap.to(d, {
          opacity: 0, duration: DUR, ease: EASE, overwrite: "auto",
          onComplete: () => {
            if (d.getAttribute("map-dot-category") !== activeCat) d.style.display = "none";
          },
        });
      });
      return;
    }
    if (activeCat === null || hoverCat === activeCat) return; // nothing to preview on All or on the active tag itself
    dots.forEach(d => {
      if (d.getAttribute("map-dot-category") !== hoverCat) return;
      d.style.display = "";
      gsap.fromTo(d, { opacity: 0 }, { opacity: 0.3, duration: DUR, ease: EASE, overwrite: "auto" });
    });
  }

  cats.forEach(c => {
    const catSlug = c.getAttribute("map-category");
    c.addEventListener("click", () => showCategory(catSlug));
    c.addEventListener("mouseenter", () => previewCategory(catSlug));
    c.addEventListener("mouseleave", () => previewCategory(null));
  });
  if (allBtn) allBtn.addEventListener("click", () => showCategory(null));

  // Hover either side of the pair → highlight that dot marker, dim the rest
  lieux.forEach(l => {
    l.addEventListener("mouseenter", () => setDim(lieuSlug(l)));
    l.addEventListener("mouseleave", () => setDim(null));
  });
  dots.forEach(d => {
    d.addEventListener("mouseenter", () => setDim(d.getAttribute("map-dot-lieu")));
    d.addEventListener("mouseleave", () => setDim(null));
  });

  // ── Map place blocks (homepage) — the zones drawn over the map image.
  //    .map-place-block.<slug> ↔ .map-coll-item[map-category=<slug>] ↔ .map-dots-item[map-dot-category=<slug>]
  //    HOVER = lightweight preview (tag reads active, zone dots fade in, background
  //    dims). The lieux list is NOT touched — that transition is async and must stay
  //    click-only. CLICK = commit (real showCategory).
  //    Feel: a preview is sticky. Leaving a zone does nothing by itself — the preview
  //    only changes when another zone is entered (crossfade) or when the mouse leaves
  //    the whole map (slow fade after a grace period). No fade-out/fade-in ping-pong
  //    on quick out/in, and no flashing while sweeping across the map.
  const placeBlocks = document.querySelectorAll(".map-place-block");
  const mapWrap     = placeBlocks.length ? (placeBlocks[0].closest(".map-img-wrap") || placeBlocks[0].parentElement) : null;
  if (placeBlocks.length && mapWrap) {
    const slugOf = el => [...el.classList].find(c =>
      c !== "map-place-block" && !c.startsWith("w-") && !c.startsWith("is-") && c !== "hover");

    const ENTER_DELAY = 0.05; // s — a zone the mouse merely crosses never paints
    const MAP_GRACE   = 0.35; // s — leaving the map: wait this long before reverting
    const IN_DUR      = reducedMotion ? 0 : 0.3;
    const OUT_DUR     = reducedMotion ? 0 : 0.6; // reverting is deliberately slower than painting

    let previewSlug = null;
    let enterCall   = null;
    let mapLeave    = null;

    const dotsOf = slug => [...dots].filter(d => d.getAttribute("map-dot-category") === slug);
    const tagOf  = slug => cats.find(c => c.getAttribute("map-category") === slug);
    const zoneOf = slug => [...placeBlocks].find(b => slugOf(b) === slug);

    // Undo the preview for `slug`, back to whatever activeCat says.
    // Crossfade (dur > 0) or snap (dur = 0). Dots that belong to the real selection stay.
    function clearPreview(slug, dur) {
      if (previewSlug === slug) previewSlug = null;
      zoneOf(slug)?.classList.remove("hover");
      const tag = tagOf(slug);
      tag?.classList.remove("hover");
      if (slug !== activeCat) tag?.classList.remove("is-active");
      dotsOf(slug).forEach(d => {
        d.classList.remove("hover");
        if (d.getAttribute("map-dot-category") === activeCat) return;
        gsap.to(d, {
          opacity: 0, duration: dur, ease: "power2.inOut", overwrite: "auto",
          onComplete: () => {
            // only hide if nothing re-claimed this dot while it was fading
            if (previewSlug !== slug && d.getAttribute("map-dot-category") !== activeCat) d.style.display = "none";
          },
        });
      });
    }

    // Paint the preview for `slug` on top of the real selection. Never touches activeCat.
    function paintPreview(slug) {
      if (previewSlug === slug) return;
      if (previewSlug) clearPreview(previewSlug, IN_DUR); // zone → zone = crossfade, same duration
      previewSlug = slug;
      zoneOf(slug)?.classList.add("hover");
      const tag = tagOf(slug);
      tag?.classList.add("hover");
      if (slug !== activeCat) tag?.classList.add("is-active");
      dotsOf(slug).forEach(d => {
        d.classList.add("hover");
        if (d.style.display === "none") { d.style.display = ""; gsap.set(d, { opacity: 0 }); }
        // .to (not fromTo): a dot still mid-fade-out just reverses from where it is
        gsap.to(d, { opacity: 1, duration: IN_DUR, ease: "power2.out", overwrite: "auto" });
      });
      if (mainImg) gsap.to(mainImg, { opacity: 0.3, duration: IN_DUR, ease: "power2.out", overwrite: "auto" });
    }

    function revertPreview() {
      if (!previewSlug) return;
      clearPreview(previewSlug, OUT_DUR);
      if (mainImg) gsap.to(mainImg, { opacity: activeCat !== null ? 0.3 : 1, duration: OUT_DUR, ease: "power2.inOut", overwrite: "auto" });
    }

    placeBlocks.forEach(block => {
      const slug = slugOf(block);
      if (!slug || !tagOf(slug)) return; // no matching category tag — inert

      block.addEventListener("mouseenter", () => {
        mapLeave?.kill();  mapLeave  = null; // back on a zone → the map-leave revert is off
        enterCall?.kill(); enterCall = null;
        if (previewSlug === slug) return;
        enterCall = gsap.delayedCall(ENTER_DELAY, () => { enterCall = null; paintPreview(slug); });
      });

      // Leaving a zone does NOT revert — the preview stays until another zone or the map edge.
      block.addEventListener("mouseleave", () => { enterCall?.kill(); enterCall = null; });

      block.addEventListener("click", () => {
        enterCall?.kill(); enterCall = null;
        mapLeave?.kill();  mapLeave  = null;
        if (previewSlug) clearPreview(previewSlug, 0); // showCategory owns the state from here
        block.classList.add("hover");
        if (activeCat !== slug) showCategory(slug);
      });
    });

    // Leaving the map as a whole → grace, then slow revert. Re-entering a zone within the grace cancels it.
    mapWrap.addEventListener("mouseleave", () => {
      enterCall?.kill(); enterCall = null;
      mapLeave?.kill();
      mapLeave = gsap.delayedCall(MAP_GRACE, () => { mapLeave = null; revertPreview(); });
    });

    // Mirror: hovering a tag lights its zone (visual only, no state change)
    cats.forEach(c => {
      const zone = zoneOf(c.getAttribute("map-category"));
      if (!zone) return;
      c.addEventListener("mouseenter", () => zone.classList.add("hover"));
      c.addEventListener("mouseleave", () => { if (previewSlug !== c.getAttribute("map-category")) zone.classList.remove("hover"); });
    });

    // Clicking a tag or All while a preview is painted → drop the preview first (capture runs before showCategory)
    [...cats, ...(allBtn ? [allBtn] : [])].forEach(el => el.addEventListener("click", () => {
      enterCall?.kill(); enterCall = null;
      mapLeave?.kill();  mapLeave  = null;
      if (previewSlug) clearPreview(previewSlug, 0);
    }, true));

    // A real selection change made elsewhere must not leave a stale preview behind
    activeObservers.push({ disconnect: () => { enterCall?.kill(); mapLeave?.kill(); } });
  }

  showCategory(allBtn ? null : cats[0].getAttribute("map-category")); // default → All (else first category)
}

/* ── Étages — click a floor to show its bullets + image (one at a time) ── */
/* ── Vision materials — hover an item, reveal the matching bg visual ──
   Items (direct children of .vision-materials-flex) pair BY INDEX with the
   visuals (direct children of .section-bg-hover-img-slot) in the same
   section. Hover in: slot + that index's visual + the hover overlay all go
   to opacity 1. Hover out: everything reverts to 0. overwrite:"auto"
   everywhere so rapid hover switches never stack tweens.
   ASSUMPTION: items are the flex's direct children and visuals the slot's
   direct children — adjust selectors if the markup nests differently. */
function initVisionMaterials() {
  const run = () => {
    document.querySelectorAll(".vision-materials-flex").forEach(flex => {
      const section = flex.closest(".section");
      if (!section) return;
      const slot    = section.querySelector(".section-bg-hover-img-slot");
      const overlay = section.querySelector(".section-bg-hover-img-overlay");
      if (!slot) return;

      const items   = Array.from(flex.children);
      const visuals = Array.from(slot.children);
      if (!items.length || !visuals.length) return;

      const DUR  = reducedMotion ? 0 : 0.4;
      const EASE = "power2.out";

      // Theme Collector: dark-2's variable values to tween TOWARD on hover,
      // and the section's own resting values (captured now, before any
      // hover) to tween BACK to — animated colors instead of a class snap.
      const darkTheme = window.colorThemes.getTheme("dark-2");
      const restTheme = {};
      const sectionStyle = getComputedStyle(section);
      Object.keys(darkTheme).forEach(v => { restTheme[v] = sectionStyle.getPropertyValue(v); });

      // Base state — everything hidden until a hover pairs them up
      gsap.set(slot, { autoAlpha: 0 });
      gsap.set(visuals, { autoAlpha: 0 });
      if (overlay) gsap.set(overlay, { opacity: 0 });

      let pendingHide = null; // delayedCall for the revert — killed by any hover in

      items.forEach((item, i) => {
        const visual = visuals[i];
        if (!visual) return; // more items than visuals — that index just has no image

        item.addEventListener("mouseenter", () => {
          // Cancel any pending revert BEFORE it exists as tweens — item→item
          // moves therefore never fight the hide (a delayed hide tween would
          // otherwise overwrite the hover-in when its delay elapsed).
          pendingHide?.kill();
          pendingHide = null;
          gsap.to(slot,   { autoAlpha: 1, duration: DUR, ease: EASE, overwrite: "auto" });
          gsap.to(visual, { autoAlpha: 1, duration: DUR, ease: EASE, overwrite: "auto" });
          // Other visuals snap out so a fast hover switch never cross-fades two images
          visuals.forEach(v => { if (v !== visual) gsap.to(v, { autoAlpha: 0, duration: DUR, ease: EASE, overwrite: "auto" }); });
          if (overlay) gsap.to(overlay, { opacity: 1, duration: DUR, ease: EASE, overwrite: "auto" });
          gsap.to(section, { ...darkTheme, duration: DUR, ease: EASE, overwrite: "auto" }); // theme colors fade to dark-2 in sync
        });

        item.addEventListener("mouseleave", () => {
          // 0.15s grace before reverting. The tweens are only CREATED once the
          // delay elapses — so cancelling is a clean kill of the call itself.
          pendingHide?.kill();
          pendingHide = gsap.delayedCall(0.15, () => {
            pendingHide = null;
            gsap.to(slot,   { autoAlpha: 0, duration: DUR, ease: EASE, overwrite: "auto" });
            gsap.to(visual, { autoAlpha: 0, duration: DUR, ease: EASE, overwrite: "auto" });
            if (overlay) gsap.to(overlay, { opacity: 0, duration: DUR, ease: EASE, overwrite: "auto" });
            gsap.to(section, { ...restTheme, duration: DUR, ease: EASE, overwrite: "auto" }); // back to the section's own theme
          });
        });
      });
    });
  };

  // Theme Collector fetches the stylesheet async — wait for it on first load
  if (window.colorThemes && Object.keys(window.colorThemes.themes || {}).length) run();
  else document.addEventListener("colorThemesReady", run, { once: true });
}

function initEtages() {
  const section = document.querySelector('[data-section="etages"]');
  if (!section) return;

  const items   = section.querySelectorAll(".map-coll-item[etage]");
  const bullets = section.querySelectorAll(".etage-bullet[etage]");
  const imgs    = section.querySelectorAll(".etage-img-item[etage]");
  if (!items.length) return;

  function show(etage) {
    items.forEach(it  => it.classList.toggle("is-active", it.getAttribute("etage") === etage));
    bullets.forEach(b => { b.style.display  = b.getAttribute("etage")  === etage ? "" : "none"; });
    imgs.forEach(im   => { im.style.display = im.getAttribute("etage") === etage ? "" : "none"; });
    if (hasScrollTrigger) ScrollTrigger.refresh(); // layout height changed
  }

  items.forEach(it => it.addEventListener("click", () => show(it.getAttribute("etage"))));

  // Images that finish loading AFTER the initial show() change the layout
  // height under ScrollTrigger's feet — refresh once per image as it lands.
  imgs.forEach(im => {
    im.querySelectorAll("img").forEach(pic => {
      if (pic.complete) return;
      pic.addEventListener("load", () => { if (hasScrollTrigger) ScrollTrigger.refresh(); }, { once: true });
    });
  });

  show(items[0].getAttribute("etage")); // default → first floor
}

/* ── Salesforce lead form (embed .lead_wrap) ──
   The embed has no inline <script>: Barba injects the next page via innerHTML so
   inline scripts never run after a transition. Init lives here, from allpages().
   Submit: the form targets a hidden iframe (target="lead_target"), so the POST to
   Salesforce lands there and the page never leaves — Salesforce then redirects the
   iframe to retURL, which fires its `load`. That load is our "sent" signal: hide
   the form, show .lead_success_wrap (mirrors Webflow's .w-form-done).
   Salesforce gives no readable response (cross-origin), so "sent" means the POST
   left the browser, not that the lead was accepted — same as Web-to-Lead everywhere. */
function initLeadForm() {
  document.querySelectorAll(".lead_wrap").forEach(component => {
    if (component.dataset.scriptInitialized) return;
    component.dataset.scriptInitialized = "true";

    const form    = component.querySelector(".lead_form_wrap");
    const iframe  = component.querySelector(".lead_iframe");
    const success = component.querySelector(".lead_success_wrap");
    const button  = component.querySelector(".lead_button_wrap");
    const select  = component.querySelector(".lead_field_input.is-select");

    if (select) {
      const sync = () => select.classList.toggle("is-empty", select.value === "");
      select.addEventListener("change", sync);
      sync(); // bfcache / autofill can restore a value before we bind
    }
    if (!form || !iframe || !success) return;

    let submitted = false;

    const showSuccess = () => {
      if (!submitted) return;
      submitted = false;
      const d = reducedMotion ? 0 : 0.35;
      gsap.to(form, { autoAlpha: 0, duration: d, ease: "power2.out", onComplete: () => {
        form.style.display = "none";
        gsap.fromTo(success, { display: "block", autoAlpha: 0, y: 8 },
          { autoAlpha: 1, y: 0, duration: d, ease: "power3.out",
            onComplete: () => { success.focus?.(); if (hasScrollTrigger) ScrollTrigger.refresh(); } });
      }});
    };

    form.addEventListener("submit", () => {
      submitted = true;                 // the iframe fires load on about:blank too — only react after a real submit
      if (button) button.disabled = true;
      // Safety net — some retURL hosts refuse to be framed (X-Frame-Options) and the
      // iframe may never fire load. The POST has already left the browser by then.
      gsap.delayedCall(4, showSuccess);
    });

    iframe.addEventListener("load", showSuccess);
  });
}

/* ── Finsweet CMS observer: refresh ST when list mutates ── */
function initFsObserver() {
  const cmsList = document.querySelector('[fs-cmsfilter-element="list"]');
  if (!cmsList) return;

  const obs = new MutationObserver(() => {
    if (hasScrollTrigger) ScrollTrigger.refresh();
  });
  obs.observe(cmsList, { childList: true, subtree: true, attributes: true, attributeFilter: ["style"] });
  activeObservers.push(obs);
}

/* ── Accordions ── */
function initAccordions() {
  document.querySelectorAll(".accordion_wrap").forEach((component, listIndex) => {
    if (component.dataset.scriptInitialized) return;
    component.dataset.scriptInitialized = "true";

    const closePrevious      = component.getAttribute("data-close-previous")       !== "False";
    const closeOnSecondClick = component.getAttribute("data-close-on-second-click")!== "False";
    const openOnHover        = component.getAttribute("data-open-on-hover")         === "True";
    const animateContent     = component.getAttribute("data-animate-content")       === "True";
    const openByDefault      = (() => {
      const v = component.getAttribute("data-open-by-default");
      return v !== null && !isNaN(+v) ? +v : false;
    })();

    const list = component.querySelector(".accordion_list");
    let previousIndex = null;
    const closeFunctions = [];

    function flattenDisplayContents(slot) {
      if (!slot) return;
      let child = slot.firstElementChild;
      while (child && child.classList.contains("u-display-contents")) {
        while (child.firstChild) slot.insertBefore(child.firstChild, child);
        slot.removeChild(child);
        child = slot.firstElementChild;
      }
    }
    flattenDisplayContents(list);

    function removeCMSList(slot) {
      const dynList = Array.from(slot.children).find(c => c.classList.contains("w-dyn-list"));
      if (!dynList) return;
      const nestedItems = dynList?.querySelector(".w-dyn-items")?.children;
      if (!nestedItems) return;
      const staticWrapper = [...slot.children];
      [...nestedItems].forEach(el => {
        const c = [...el.children].find(c => !c.classList.contains("w-condition-invisible"));
        if (c) slot.appendChild(c);
      });
      staticWrapper.forEach(el => el.remove());
    }
    removeCMSList(list);

    const syncedDuration = 0.5;
    const syncedEase     = "power4.inOut";
    const doRefresh      = () => { if (hasScrollTrigger) ScrollTrigger.refresh(); };

    component.querySelectorAll(".accordion_component").forEach((card, cardIndex) => {
      const button  = card.querySelector(".accordion_toggle_button");
      const content = card.querySelector(".accordion_content_wrap");
      const inner   = content?.querySelector(".accordion_content_padding");
      if (!button || !content) return console.warn("Accordion: missing elements in", card);

      button.setAttribute("aria-expanded",  "false");
      button.setAttribute("id",             `accordion_button_${listIndex}_${cardIndex}`);
      content.setAttribute("id",            `accordion_content_${listIndex}_${cardIndex}`);
      button.setAttribute("aria-controls",  content.id);
      content.setAttribute("aria-labelledby", button.id);

      gsap.set(content, { height: 0, display: "none", overflow: "hidden" });
      if (animateContent && inner) gsap.set(inner, { opacity: 0, y: 16 });

      const closeAccordion = () => {
        if (!card.classList.contains("is-active")) return;
        card.classList.remove("is-active");
        button.setAttribute("aria-expanded", "false");
        gsap.set(content, { overflow: "hidden" });

        if (animateContent && inner) {
          gsap.to(inner, {
            opacity: 0, y: closePrevious ? 16 : 10,
            duration: closePrevious ? syncedDuration * 0.4 : 0.2,
            ease:    closePrevious ? syncedEase : "power2.in",
            overwrite: true,
          });
        }

        gsap.to(content, {
          height: 0,
          duration: closePrevious ? syncedDuration : 0.45,
          ease:    closePrevious ? syncedEase : "power4.inOut",
          delay:   closePrevious ? 0 : 0.05,
          overwrite: true,
          onComplete: () => { gsap.set(content, { display: "none" }); doRefresh(); },
        });
      };
      closeFunctions[cardIndex] = closeAccordion;

      const openAccordion = (instant = false) => {
        if (closePrevious && previousIndex !== null && previousIndex !== cardIndex)
          closeFunctions[previousIndex]?.();
        previousIndex = cardIndex;
        button.setAttribute("aria-expanded", "true");
        card.classList.add("is-active");

        if (instant) {
          gsap.set(content, { display: "block", height: "auto", overflow: "visible" });
          if (animateContent && inner) gsap.set(inner, { opacity: 1, y: 0 });
          return;
        }

        gsap.set(content, { display: "block", overflow: "hidden" });
        gsap.fromTo(content, { height: 0 }, {
          height: "auto",
          duration: closePrevious ? syncedDuration : 0.6,
          ease:    closePrevious ? syncedEase : "expo.out",
          overwrite: true,
          onComplete: () => { gsap.set(content, { overflow: "visible" }); doRefresh(); },
        });

        if (animateContent && inner) {
          gsap.fromTo(inner, { opacity: 0, y: 16 }, {
            opacity: 1, y: 0,
            duration: closePrevious ? syncedDuration : 0.5,
            ease:    closePrevious ? syncedEase : "power3.out",
            delay:   closePrevious ? 0 : 0.1,
            overwrite: true,
          });
        }
      };

      if (openByDefault === cardIndex + 1) openAccordion(true);

      button.addEventListener("click", () =>
        card.classList.contains("is-active") && closeOnSecondClick
          ? (closeAccordion(), (previousIndex = null))
          : openAccordion()
      );

      if (openOnHover) button.addEventListener("mouseenter", () => openAccordion());
    });
  });
}



/* ═══════════════════════════════════════════════
   ALLPAGES — orchestrator
   Called by afterEnter on every navigation,
   including the initial once load.
   Do NOT call this separately at the bottom.
═══════════════════════════════════════════════ */
function allpages() {
  initYear();
  initBulletsToList();   // reformat .bullets-rt → .list before anything measures heights
  initMobileMenu();
  initNavHide();          // hide on scroll down, reveal on scroll up
  initCurrentLinks();
  initSlider();
  initAccordions();
  initBluePopups();      // [data-popup] blue sections → timed fixed modal (all breakpoints)
  initCtaSticky();       // restructures blue sections into sticky reveals (before parallax)
  initParallax();        // ScrollTrigger-based, killed in before hook, rebuilt here
  initRadioFilter();     // MutationObserver, tracked in activeObservers
  initEtages();          // floor selector — show/hide + ScrollTrigger.refresh
  initVisionMaterials(); // vision materials — hover item ↔ bg visual by index
  initMap();             // map category filter + lieu/dot hover pairing
  initMapbox();          // custom Mapbox map — base: markers + fitBounds + teardown
  initModelColors();     // colour swatch click → cross-fade image
  initPhotoCarousel();   // auto crossfade photo carousel (3s)
  initInclusions();      // inclusions category → matching accordion items
  initPopup();           // modal — persistent DOM, namespaced delegated listeners
  initLeadForm();        // Salesforce embed — hidden-iframe submit + inline success state
  initFsObserver();      // MutationObserver, tracked in activeObservers
  reinitFsAttributes();  // async — ST.refresh handled internally by its own callbacks

}