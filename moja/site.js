/* =========================================================================
   MOJA · SITE JS
   Coming-soon site (Webflow, Lumos V2). The Webflow footer loads only the
   Barba and Lenis libraries, then this file; GSAP comes from Webflow's GSAP
   integration. This file starts them itself (section 8, which replaces the
   Lumos starter script, removed from the footer on Dec 17).

   0. MOTION     the site's motion tokens (CSS custom properties + JS)
   1. MARQUEE    the butter band loops; on computers it speeds up with the
                 scroll, turns round when the visitor scrolls up and can be
                 dragged; on touch screens it simply runs; the elephants rock
   2. JUMP       "Tell me when" scrolls to the sign-up and focuses the field
   3. BUTTONS    pointer fill (a butter circle grows from where the pointer
                 enters and leaves where it exits), slight grow, press
   4. SIGNUP     submit disabled until the email is valid; success arrives
                 with a rise and the elephants hop (the form is Webflow's
                 native form: Webflow sends it and shows its own blocks)
   6. FOLLOW US  the top bar's social links dropdown (hover with intent,
                 click, Escape, click outside)
   7. STACK      bands slide over the section before them ([data-stack])
   5. PAGE       the arriving page's top corners are rounded like the bands
                 and flatten as it lands (on top of the page slide)
   8. CORE       Lenis smooth scroll and the Barba page change (the old
                 page rises and darkens, the new one slides up over it)

   Each module returns a cleanup function. Everything starts on load and
   again after each Barba page change; cleanups run before Barba leaves.
   Phones (touch or 767 px and less) get no hover effects and no
   scroll-linked marquee. Reduced motion: nothing moves by itself, states
   still change.

   Mailchimp: the native form's Action is set in Webflow to Mailchimp's
   embedded form URL (method POST, field name EMAIL).
   ========================================================================= */

(function () {
  "use strict";

  var BUILD = "moja 2026-12-18a";
  var cleanups = [];
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  var phoneWidth = window.matchMedia("(max-width: 767px)");

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isPhone() { return !finePointer.matches || phoneWidth.matches; }
  var lenis = null;     // started in section 8 (none in Safari or on phones)
  function getLenis() { return lenis; }

  /* -----------------------------------------------------------------------
     0. MOTION TOKENS
     One vocabulary for CSS and JS. Tune values here, never in the modules.
     ----------------------------------------------------------------------- */
  var M = {
    faster: 150,          // a press, a hover leaving
    hover: 250,           // a hover, a focus
    open: 450,            // the button fill arriving
    base: 800,            // headings, arrivals
    page: 1.2,            // the page change (seconds, GSAP)
    cornerHold: 0.5,      // share of the page change before the corners flatten
    easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
    easeArrive: "cubic-bezier(0.625, 0.05, 0, 1)",
    buttonGrow: 1.05,     // scale of a button under the pointer
    buttonPress: 0.97,    // scale while pressed
    arrowNudge: "18%",    // how far the submit arrow leans on hover
    marqueeSpeed: 126,    // px per second at 1440 wide, scaled with the screen (60, then 90, then +40%, Sam, Dec 16)
    marqueeTouchEm: 2,    // touch screens and phone widths: speed in text heights per second, steady
                          // (no drag, no scroll boost or turn-round there; Sam, Dec 17)
    marqueeStartAt: 0.35, // where "Milkshakes" waits before the band starts, share of its width
    marqueeBoost: 0.035,  // extra speed per px/s of scroll
    marqueeMax: 5,        // top speed, in times the base speed
    marqueeEase: 0.08,    // how fast the speed follows the scroll (0..1)
    elephantRock: 6,      // degrees of rocking at rest
    elephantRockMax: 14,  // degrees of rocking at top speed
    hop: 0.35,            // elephant hop height, in their own height
    menuIntent: 120,      // ms the pointer rests on Follow us before it opens
    menuClose: 150,       // ms after the pointer leaves before it closes
    menuStagger: 40,      // ms between the social links arriving
    disabled: 0.35,       // opacity of the submit arrow until the email is valid
    underline: "0.08em",  // thickness of the text links' hover underline
    jumpDuration: 1.1,    // seconds of the "Tell me when" scroll
    marqueeFriction: 3,   // how fast a flick of the marquee slows down (per second)
    stackDepth: 0.2,      // how far a section sinks (share of its height) as the next band covers it
    stackDepthBand: 0.15  // same, for a band under the next band; it lands back in its place at the
                          // end, so the yellow shows as much above its text as below (Simon, Sam, Dec 15)
  };

  var css = [
    ":root{",
    "--faster-duration:" + M.faster + "ms;",
    "--hover-duration:" + M.hover + "ms;",
    "--open-duration:" + M.open + "ms;",
    "--base-duration:" + M.base + "ms;",
    "--ease-out:" + M.easeOut + ";",
    "--ease-arrive:" + M.easeArrive + ";",
    "--button-grow:" + M.buttonGrow + ";",
    "--button-press:" + M.buttonPress + ";",
    "--arrow-nudge:" + M.arrowNudge + ";",
    "--underline:" + M.underline + ";",
    "}",
    // The fill sits behind the label, inside the button (z-index 0 there).
    ".button_fill{position:absolute;z-index:-1;border-radius:50%;pointer-events:none;",
    "background:var(--swatch--butter);transform:scale(0);",
    "transition:transform var(--hover-duration) var(--ease-out);}",
    ".is-filling>.button_fill{transform:scale(1);transition-duration:var(--open-duration);}",
    // Once full, the button's own ground turns butter too, so no red hairline
    // shows at the rounded edge.
    ".is-hover-ready.is-full{background-color:var(--swatch--butter);}",
    ".is-hover-ready{transition:transform var(--hover-duration) var(--ease-out),",
    "color var(--hover-duration) var(--ease-out) 60ms;}",
    // The text turns red as the butter passes under it, not before.
    ".is-hover-ready.is-filling{color:var(--swatch--red);transform:scale(var(--button-grow));",
    "transition:transform var(--open-duration) var(--ease-out),",
    "color var(--hover-duration) var(--ease-out) 120ms;}",
    ".is-hover-ready.is-pressed{transform:scale(var(--button-press));",
    "transition-duration:var(--faster-duration);}",
    ".signup_submit .signup_arrow{transition:transform var(--hover-duration) var(--ease-out);}",
    ".signup_submit.is-filling .signup_arrow{transform:translateX(var(--arrow-nudge));",
    "transition-duration:var(--open-duration);}",
    ".marquee_track{will-change:transform;}",
    // Submit arrow disabled until the email is valid (Figma 04).
    ".signup_submit{transition:opacity var(--hover-duration) var(--ease-out);}",
    ".signup_submit:disabled{opacity:" + M.disabled + ";cursor:default;}",
    // Follow us: the panel unrolls from under the bar, links follow.
    ".topbar_chevron{transition:transform var(--hover-duration) var(--ease-out);}",
    "[aria-expanded=true]>.topbar_chevron{transform:rotate(180deg);}",
    ".topbar_menu{clip-path:inset(0 0 100% 0);transition:clip-path var(--hover-duration) var(--ease-out),",
    "opacity var(--hover-duration) var(--ease-out),visibility 0s linear var(--hover-duration);}",
    ".topbar_menu.is-open{clip-path:inset(0 0 -1px 0);transition:clip-path var(--open-duration) var(--ease-out),",
    "opacity 0s,visibility 0s;}",
    ".topbar_menu-link{opacity:0;transform:translateY(-40%);",
    "transition:opacity var(--faster-duration) var(--ease-out),transform var(--faster-duration) var(--ease-out);}",
    ".topbar_menu.is-open .topbar_menu-link{opacity:1;transform:none;",
    "transition-duration:var(--open-duration);}",
    // Text links: the underline draws in from the left and leaves to the right.
    "@media (hover:hover) and (pointer:fine){",
    ".topbar_link,.topbar_menu-link,.site-footer_link,.site-footer_social-link,.page-head_link{",
    "background:linear-gradient(currentColor,currentColor) no-repeat 100% 100%/0 var(--underline);",
    "transition:background-size var(--hover-duration) var(--ease-out);}",
    ".topbar_menu .topbar_menu-link{transition:opacity var(--faster-duration) var(--ease-out),",
    "transform var(--faster-duration) var(--ease-out),background-size var(--hover-duration) var(--ease-out);}",
    ".topbar_menu.is-open .topbar_menu-link{transition:opacity var(--open-duration) var(--ease-out),",
    "transform var(--open-duration) var(--ease-out),background-size var(--hover-duration) var(--ease-out);}",
    ".topbar_link:hover,.topbar_menu-link:hover,.site-footer_link:hover,.site-footer_social-link:hover,.page-head_link:hover,",
    ".topbar_link:focus-visible,.topbar_menu-link:focus-visible,.site-footer_link:focus-visible,.site-footer_social-link:focus-visible,.page-head_link:focus-visible{",
    "background-position:0 100%;background-size:100% var(--underline);}",
    "}",
    // The links' stagger (opacity and transform only; the underline has none).
    // --i is each link's rank, set by the Follow us module.
    ".topbar_menu.is-open .topbar_menu-link{transition-delay:calc(60ms + var(--i,0) * " + M.menuStagger + "ms),",
    "calc(60ms + var(--i,0) * " + M.menuStagger + "ms),0s;}",
    // Chrome's autofill keeps the field's own ground (no pale blue).
    ".signup_input:-webkit-autofill,.signup_input:-webkit-autofill:hover,.signup_input:-webkit-autofill:focus{",
    "-webkit-text-fill-color:var(--swatch--red);caret-color:var(--swatch--red);",
    "transition:background-color 100000s 0s,color 100000s 0s;}",
    // The marquee can be dragged (and scrolled sideways with a trackpad), on
    // computers only: on touch screens it simply runs.
    "@media (hover:hover) and (pointer:fine) and (min-width:768px){",
    ".marquee_wrap{cursor:grab;-webkit-user-select:none;user-select:none;}",
    ".marquee_wrap.is-dragging{cursor:grabbing;}}",
    // Touch screens and phone widths: the band and the elephants' rocking are
    // CSS animations, run by the browser's compositor, so a busy page (the
    // scroll, a font, a script) never makes them stutter. JS only measures
    // the loop and says when to run.
    ".marquee_wrap.is-css .marquee_track{transform:translate3d(var(--mq-from,0px),0,0);",
    "animation:moja-marquee var(--mq-dur,20s) linear infinite paused;}",
    ".marquee_wrap.is-css .marquee_icon{animation:moja-rock .82s ease-in-out calc(var(--i,0) * -.45s) infinite alternate paused;}",
    ".marquee_wrap.is-css.is-running .marquee_track,.marquee_wrap.is-css.is-running .marquee_icon{animation-play-state:running;}",
    "@keyframes moja-marquee{from{transform:translate3d(var(--mq-from,0px),0,0)}to{transform:translate3d(var(--mq-to,0px),0,0)}}",
    "@keyframes moja-rock{from{transform:rotate(-6deg)}to{transform:rotate(6deg)}}",
    "@media (prefers-reduced-motion: reduce){",
    ".marquee_wrap.is-css .marquee_icon{animation:none;}",
    ".button_fill,.is-hover-ready,.signup_submit .signup_arrow,.topbar_menu,.topbar_menu-link,.topbar_chevron{transition-duration:0s!important;transition-delay:0s!important;}",
    ".topbar_menu-link{transform:none;}",
    ".is-hover-ready.is-filling,.is-hover-ready.is-pressed{transform:none;}",
    "}"
  ].join("");

  function injectCss() {
    if (document.getElementById("moja-motion")) return;
    var style = document.createElement("style");
    style.id = "moja-motion";
    style.textContent = css;
    document.head.appendChild(style);
  }

  /* -----------------------------------------------------------------------
     1. MARQUEE
     Job: carry the brand's playful side. It runs on its own, follows the
     visitor's scroll (faster, and backwards when they scroll up), and the
     elephants rock as they pass. The visitor can also drag it or swipe it
     sideways with a trackpad to read faster. Paused off screen and in a
     hidden tab; still text with reduced motion. Phones: no scroll link.
     ----------------------------------------------------------------------- */
  function marquee(root) {
    var track = $(".marquee_track", root);
    var group = track && $(".marquee_group", track);
    if (!track || !group) return null;

    var copies = [];
    function fill(width) {
      // The CSS loop (touch) starts one group further left to show the end of
      // the previous loop, so it needs one more copy to never run out.
      var needed = Math.max(1, Math.ceil(window.innerWidth / width)) + (simple ? 1 : 0);
      while (copies.length < needed) {
        var copy = group.cloneNode(true);
        copy.setAttribute("aria-hidden", "true");
        copy.setAttribute("data-marquee-copy", "");
        track.appendChild(copy);
        copies.push(copy);
      }
      while (copies.length > needed) {
        var extra = copies.pop();
        if (extra.parentNode) extra.parentNode.removeChild(extra);
      }
    }

    var distance = 0;   // one group width = one loop
    var icons = [];
    var x = 0;          // current offset, between -distance and 0
    var rate = 1;       // current speed, in times the base speed (negative = backwards)
    var dir = 1;        // last scroll direction
    var lastY = window.scrollY;
    var lastT = 0;
    var scrollV = 0;    // px per second, smoothed
    var raf = 0;
    var visible = true;
    // Touch screens (phones, iPad) and phone widths: a steady band, nothing
    // to drag, no reaction to the scroll.
    // Reduced motion (Windows' or Android's "animation effects" off): the
    // same steady band, at half speed, without the elephants rocking. The
    // band is the brand's line, so it never stands still (Dec 18).
    var simple = isPhone() || reduceMotion.matches;
    var startTimer = 0;
    var textSize = 0;
    // The band waits at its first word ("Milkshakes") until it is fully in
    // view, so the sentence can be read from its start (Sam, Dec 16).
    var started = false;
    var userDx = 0;     // px moved by the visitor since the last frame (drag, trackpad)
    var mom = 0;        // px per second left by a flick, slowing down
    var dragging = false, lastPX = 0, lastPT = 0, dragV = 0, pointerId = null;
    var wrap = track.closest(".marquee_wrap") || track.parentElement;

    function measure() {
      var width = group.getBoundingClientRect().width;
      if (!width) return;
      fill(width);
      // The group's right padding equals its inner gap, so one group width
      // is exactly one loop.
      distance = width;
      icons = $$(".marquee_icon", track);
      var firstText = $(".marquee_text", group);
      textSize = firstText ? parseFloat(getComputedStyle(firstText).fontSize) || 0 : 0;
      if (simple) {
        // One CSS loop: from "Milkshakes" a third of the way in, one group
        // to the left, at a steady speed in text heights per second.
        var from = Math.min(wrap.clientWidth * M.marqueeStartAt, distance) - distance;
        var speed = (textSize || 40) * M.marqueeTouchEm * (reduceMotion.matches ? 0.5 : 1);
        track.style.setProperty("--mq-from", from.toFixed(1) + "px");
        track.style.setProperty("--mq-to", (from - distance).toFixed(1) + "px");
        track.style.setProperty("--mq-dur", (distance / speed).toFixed(2) + "s");
        icons.forEach(function (ic, i) { ic.style.setProperty("--i", i); });
        return;
      }
      if (!started) {
        // "Milkshakes" waits a third of the way in, so there is time to
        // read it once it moves; the end of the previous loop fills the left.
        x = Math.min(wrap.clientWidth * M.marqueeStartAt, distance) - distance;
        track.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)";
      } else {
        x = x % distance;
      }
    }

    function still() {
      return reduceMotion.matches || !visible || document.hidden;
    }

    function frame(t) {
      raf = 0;
      if (still()) { lastT = 0; return; }
      var dt = lastT ? Math.min((t - lastT) / 1000, 0.05) : 0;
      lastT = t;

      var target = 1;
      if (!simple) {
        var y = window.scrollY;
        var v = dt ? (y - lastY) / dt : 0;
        lastY = y;
        scrollV += (v - scrollV) * 0.2;
        if (Math.abs(scrollV) > 20) dir = scrollV > 0 ? 1 : -1;
        target = dir * Math.min(1 + Math.abs(scrollV) * M.marqueeBoost, M.marqueeMax);
      }
      if (!started) {
        var r = track.getBoundingClientRect();
        if (userDx || dragging || mom || (r.top >= 0 && r.bottom <= window.innerHeight)) {
          started = true;
          rate = 0; // then it eases into its pace
        } else {
          schedule();
          return;
        }
      }
      rate += (target - rate) * M.marqueeEase;

      var speed = simple && textSize
        ? textSize * M.marqueeTouchEm
        : M.marqueeSpeed * Math.max(window.innerWidth, 390) / 1440;
      // The visitor's hand comes first: a drag holds the band, a flick or a
      // trackpad swipe carries it, then it slows down into its own pace.
      x += userDx;
      userDx = 0;
      if (!dragging) {
        x += mom * dt;
        mom *= Math.exp(-M.marqueeFriction * dt);
        if (Math.abs(mom) < 4) mom = 0;
        x -= speed * rate * dt;
      }
      if (distance) {
        while (x <= -distance) x += distance;
        while (x > 0) x -= distance;
      }
      track.style.transform = "translate3d(" + x.toFixed(2) + "px,0,0)";

      // Each elephant rocks on its own beat, wider when the band runs fast.
      var amp = M.elephantRock + (M.elephantRockMax - M.elephantRock) *
        Math.min((Math.abs(rate) - 1) / (M.marqueeMax - 1), 1);
      for (var i = 0; i < icons.length; i++) {
        if (icons[i].__hopping) continue;
        var a = Math.sin(t / 260 + i * 1.7) * amp;
        icons[i].style.transform = "rotate(" + a.toFixed(2) + "deg)";
      }
      schedule();
    }

    function schedule() {
      if (!raf && !still()) raf = requestAnimationFrame(frame);
    }

    function sync() {
      if (simple) {
        wrap.classList.toggle("is-running", started && visible);
        return;
      }
      if (still()) {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        lastT = 0;
        if (reduceMotion.matches) {
          track.style.transform = "";
          icons.forEach(function (ic) { ic.style.transform = ""; });
        }
      } else {
        lastY = window.scrollY;
        schedule();
      }
    }

    var io = new IntersectionObserver(function (entries) {
      visible = entries[0].isIntersecting;
      // Never stuck waiting: once any of the band has been in view for a
      // moment, it starts even if its whole line never fits the screen
      // (a short landscape phone, a zoomed page).
      clearTimeout(startTimer);
      if (visible && !started) {
        startTimer = setTimeout(function () {
          if (started || !visible) return;
          started = true;
          rate = 0;
          sync();
        }, 1200);
      }
      if (simple) checkStart();
      sync();
    });
    io.observe(track);

    // Touch: the band starts once its line of text is fully on screen
    // (checked on scroll until then, then the check goes away).
    function checkStart() {
      if (started) return;
      var r = track.getBoundingClientRect();
      if (r.height && r.top >= 0 && r.bottom <= window.innerHeight) {
        started = true;
        window.removeEventListener("scroll", checkStart);
        sync();
      }
    }
    if (simple) {
      wrap.classList.add("is-css");
      window.addEventListener("scroll", checkStart, { passive: true });
    }

    var lastWidth = window.innerWidth;
    var timer;
    function onResize() {
      if (window.innerWidth === lastWidth) return; // phone toolbar resizes
      lastWidth = window.innerWidth;
      clearTimeout(timer);
      timer = setTimeout(measure, 150);
    }

    function onWheel(e) {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // vertical: let the page scroll
      e.preventDefault(); // no browser back-swipe
      userDx -= e.deltaX * (e.deltaMode === 1 ? 16 : 1);
      schedule();
    }
    function onDown(e) {
      if (e.button !== 0) return;
      dragging = true; pointerId = e.pointerId;
      lastPX = e.clientX; lastPT = e.timeStamp; dragV = 0; mom = 0;
      wrap.classList.add("is-dragging");
      try { wrap.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      schedule();
    }
    function onMove(e) {
      if (!dragging || e.pointerId !== pointerId) return;
      var dx = e.clientX - lastPX, dtm = Math.max(e.timeStamp - lastPT, 1);
      userDx += dx;
      dragV = dragV * 0.6 + (dx / dtm * 1000) * 0.4;
      lastPX = e.clientX; lastPT = e.timeStamp;
      schedule();
    }
    function onUp(e) {
      if (!dragging || (e && e.pointerId !== pointerId)) return;
      dragging = false; pointerId = null;
      mom = Math.max(-4000, Math.min(4000, dragV));
      wrap.classList.remove("is-dragging");
      schedule();
    }

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", sync);
    if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", sync);
    if (!simple) {
      wrap.addEventListener("wheel", onWheel, { passive: false });
      wrap.addEventListener("pointerdown", onDown);
      wrap.addEventListener("pointermove", onMove);
      wrap.addEventListener("pointerup", onUp);
      wrap.addEventListener("pointercancel", onUp);
    }

    // Wait for the fonts so the group width is final.
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
      .then(function () { measure(); if (simple) checkStart(); sync(); });

    // Lets the sign-up make the elephants hop.
    track.__hop = function () {
      if (reduceMotion.matches || !icons.length) return;
      icons.forEach(function (ic, i) {
        if (!ic.animate) return;
        var h = ic.getBoundingClientRect().height * M.hop;
        ic.__hopping = true;
        var anim = ic.animate([
          { transform: "translateY(0) rotate(0deg)" },
          { transform: "translateY(" + -h + "px) rotate(-8deg)", offset: 0.4 },
          { transform: "translateY(0) rotate(0deg)" }
        ], { duration: M.base * 0.7, delay: (i % 6) * 60, easing: M.easeOut });
        anim.onfinish = anim.oncancel = function () { ic.__hopping = false; };
      });
    };

    return function () {
      clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
      io.disconnect();
      clearTimeout(startTimer);
      window.removeEventListener("scroll", checkStart);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", sync);
      if (reduceMotion.removeEventListener) reduceMotion.removeEventListener("change", sync);
      wrap.removeEventListener("wheel", onWheel);
      wrap.removeEventListener("pointerdown", onDown);
      wrap.removeEventListener("pointermove", onMove);
      wrap.removeEventListener("pointerup", onUp);
      wrap.removeEventListener("pointercancel", onUp);
      wrap.classList.remove("is-dragging", "is-css", "is-running");
      ["--mq-from", "--mq-to", "--mq-dur"].forEach(function (k) { track.style.removeProperty(k); });
      icons.forEach(function (ic) { ic.style.removeProperty("--i"); ic.style.transform = ""; });
      copies.forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
      track.style.transform = "";
      delete track.__hop;
    };
  }

  /* -----------------------------------------------------------------------
     2. JUMP TO THE SIGN-UP
     Job: take the visitor to the form and put the cursor in the field.
     Without JS the link still jumps to #signup.
     ----------------------------------------------------------------------- */
  function jump(root) {
    var links = $$('a[href="#signup"]', root);
    var target = $("#signup", root);
    if (!links.length || !target) return null;

    function focusField() {
      var input = $(".signup_input", target);
      if (input && input.offsetParent) input.focus({ preventScroll: true });
    }

    // An even ease in and out: the page starts moving at once, without the
    // jolt of a fast start, and settles gently on the form.
    function ease(t) { return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; }
    var raf = 0;

    function onClick(e) {
      // Stop Webflow's own anchor scroll too: two scrolls at once were the lag.
      e.preventDefault();
      e.stopPropagation();
      var instant = reduceMotion.matches;
      var duration = instant ? 0 : M.jumpDuration;
      var l = getLenis();
      if (l && typeof l.scrollTo === "function") {
        l.scrollTo(target, { immediate: instant, duration: duration, easing: ease, lock: true, force: true });
      } else {
        // Safari (no Lenis): the same curve by hand.
        cancelAnimationFrame(raf);
        var from = window.scrollY;
        var to = Math.min(target.getBoundingClientRect().top + from,
          document.documentElement.scrollHeight - window.innerHeight);
        var t0 = performance.now();
        (function step(now) {
          var p = duration ? Math.min((now - t0) / (duration * 1000), 1) : 1;
          window.scrollTo(0, from + (to - from) * ease(p));
          if (p < 1) raf = requestAnimationFrame(step);
        })(t0);
      }
      setTimeout(focusField, duration * 1000 + 50);
    }

    // Capture phase, so this runs before any other click handler.
    links.forEach(function (a) { a.addEventListener("click", onClick, true); });
    return function () {
      cancelAnimationFrame(raf);
      links.forEach(function (a) { a.removeEventListener("click", onClick, true); });
    };
  }

  /* -----------------------------------------------------------------------
     3. BUTTONS
     Job: answer the pointer. A butter circle grows from the point where
     the pointer enters and leaves toward the point where it exits; the
     button grows slightly; it presses on click. Keyboard focus fills from
     the centre. One family: "Tell me when" and the submit arrow.
     ----------------------------------------------------------------------- */
  function buttons(root) {
    var els = $$(".hero_button, .signup_submit", root);
    if (!els.length) return null;
    var offs = [];

    els.forEach(function (btn) {
      var fillEl = document.createElement("span");
      fillEl.className = "button_fill";
      fillEl.setAttribute("aria-hidden", "true");
      btn.insertBefore(fillEl, btn.firstChild);
      btn.classList.add("is-hover-ready");
      var full = false;

      function place(px, py) {
        var w = btn.offsetWidth, h = btn.offsetHeight;
        var r = Math.max(
          Math.hypot(px, py), Math.hypot(w - px, py),
          Math.hypot(px, h - py), Math.hypot(w - px, h - py)
        );
        fillEl.style.width = fillEl.style.height = r * 2 + "px";
        fillEl.style.left = px - r + "px";
        fillEl.style.top = py - r + "px";
      }

      function local(e) {
        // Measured without the hover scale, so the circle starts under the pointer.
        var rect = btn.getBoundingClientRect();
        var s = rect.width / btn.offsetWidth || 1;
        return [(e.clientX - rect.left) / s, (e.clientY - rect.top) / s];
      }

      function enter(px, py) {
        fillEl.style.transition = "none";
        place(px, py);
        void fillEl.offsetWidth; // apply the new place before growing
        fillEl.style.transition = "";
        full = false;
        btn.classList.add("is-filling");
      }

      function leave(px, py) {
        if (full) {
          // Move the full circle to the exit point without a visible jump,
          // then let it shrink there.
          fillEl.style.transition = "none";
          place(px, py);
          void fillEl.offsetWidth;
          fillEl.style.transition = "";
        }
        full = false;
        btn.classList.remove("is-filling", "is-pressed", "is-full");
      }

      function onEnd(e) {
        if (e.target === fillEl && e.propertyName === "transform" && btn.classList.contains("is-filling")) {
          full = true;
          btn.classList.add("is-full");
        }
      }
      function onEnter(e) { if (!isPhone() && !btn.disabled) { var p = local(e); enter(p[0], p[1]); } }
      function onLeave(e) { if (!isPhone()) { var p = local(e); leave(p[0], p[1]); } }
      function onDown() { if (!isPhone() && !btn.disabled) btn.classList.add("is-pressed"); }
      function onUp() { btn.classList.remove("is-pressed"); }
      function onFocus() {
        if (btn.matches(":focus-visible")) enter(btn.offsetWidth / 2, btn.offsetHeight / 2);
      }
      function onBlur() { leave(btn.offsetWidth / 2, btn.offsetHeight / 2); }

      btn.addEventListener("pointerenter", onEnter);
      btn.addEventListener("pointerleave", onLeave);
      btn.addEventListener("pointerdown", onDown);
      btn.addEventListener("pointerup", onUp);
      btn.addEventListener("focus", onFocus);
      btn.addEventListener("blur", onBlur);
      fillEl.addEventListener("transitionend", onEnd);

      offs.push(function () {
        btn.removeEventListener("pointerenter", onEnter);
        btn.removeEventListener("pointerleave", onLeave);
        btn.removeEventListener("pointerdown", onDown);
        btn.removeEventListener("pointerup", onUp);
        btn.removeEventListener("focus", onFocus);
        btn.removeEventListener("blur", onBlur);
        btn.classList.remove("is-hover-ready", "is-filling", "is-pressed", "is-full");
        if (fillEl.parentNode) fillEl.parentNode.removeChild(fillEl);
      });
    });

    return function () { offs.forEach(function (off) { off(); }); };
  }

  /* -----------------------------------------------------------------------
     4. SIGN-UP
     Job: show what changed. As in the Figma, the submit arrow stays
     disabled (faded) until the email is valid, with no error message.
     When Webflow shows the success block, its line rises into the field
     and the elephants hop once. A Mailchimp error shows Webflow's failure
     block (generic message).
     ----------------------------------------------------------------------- */
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function signup(root) {
    var afterPageChange = root !== document;
    var input = $(".signup_form .signup_input", root);
    var done = $(".signup_done", root);
    var submit = $(".signup_form .signup_submit", root);
    if (!input || !submit) return null;

    function syncSubmit() {
      var ok = EMAIL.test(input.value.trim());
      submit.disabled = !ok;
      if (!ok) submit.classList.remove("is-filling", "is-pressed");
    }
    syncSubmit();

    // The arrow leaves to the right and comes back from the left on send.
    function onSubmit() {
      var arrow = submit && $(".signup_arrow", submit);
      if (!arrow || !arrow.animate || reduceMotion.matches || !EMAIL.test(input.value.trim())) return;
      arrow.animate([
        { transform: "translateX(" + M.arrowNudge + ")" },
        { transform: "translateX(160%)", offset: 0.45 },
        { transform: "translateX(-160%)", offset: 0.4501 },
        { transform: "translateX(0)" }
      ], { duration: M.base, easing: M.easeOut });
    }

    var form = input.form;
    var shown = false;
    var mo = null;
    if (done && window.MutationObserver) {
      mo = new MutationObserver(function () {
        var isShown = getComputedStyle(done).display !== "none";
        if (!isShown || shown) return;
        shown = true;
        if (reduceMotion.matches) return;
        var line = $(".signup_success", done);
        var note = $(".signup_note", done);
        if (line && line.animate) {
          line.animate([
            { transform: "translateY(70%)", opacity: 0 },
            { transform: "translateY(0)", opacity: 1 }
          ], { duration: M.base, easing: M.easeArrive });
        }
        if (note && note.animate) {
          note.animate([{ opacity: 0 }, { opacity: 1 }],
            { duration: M.open, delay: M.base * 0.5, easing: M.easeOut, fill: "backwards" });
        }
        var track = $(".marquee_track", root);
        if (track && track.__hop) track.__hop();
      });
      mo.observe(done, { attributes: true, attributeFilter: ["style", "class"] });
    }

    // After a page change, Webflow re-initialises the form but does not add
    // its spam check (Cloudflare Turnstile) again, so sending failed. Add it
    // here, with the site key Webflow put on the form.
    var tsTimer = 0, tsWidget = null;
    if (afterPageChange && form && form.getAttribute("data-turnstile-sitekey")) {
      tsTimer = setTimeout(function () {
        if (!window.turnstile || form.querySelector('[name="cf-turnstile-response"]')) return;
        var holder = document.createElement("div");
        holder.setAttribute("data-moja-turnstile", "");
        form.appendChild(holder);
        try { tsWidget = window.turnstile.render(holder, { sitekey: form.getAttribute("data-turnstile-sitekey") }); }
        catch (err) { console.warn("[moja] turnstile", err); }
      }, 600);
    }

    input.addEventListener("input", syncSubmit);
    input.addEventListener("change", syncSubmit);
    if (form) form.addEventListener("submit", onSubmit);
    return function () {
      input.removeEventListener("input", syncSubmit);
      input.removeEventListener("change", syncSubmit);
      if (form) form.removeEventListener("submit", onSubmit);
      if (mo) mo.disconnect();
      clearTimeout(tsTimer);
      if (tsWidget && window.turnstile) { try { window.turnstile.remove(tsWidget); } catch (err) { /* gone */ } }
      submit.disabled = false;
    };
  }

  /* -----------------------------------------------------------------------
     6. FOLLOW US
     Job: open the social links from the top bar (Figma: hover or click,
     links in a new tab). Opens about 120 ms after the pointer settles on
     it, closes about 150 ms after it leaves; a click toggles it; Escape,
     a click outside or focus leaving it closes it. The panel unrolls from
     under the bar, its links arrive in a short stagger.
     ----------------------------------------------------------------------- */
  function follow(root) {
    var wrap = $("[data-follow]", root) || $("[data-follow]");
    var trigger = wrap && $("[data-follow-trigger]", wrap);
    var menu = wrap && $("[data-follow-menu]", wrap);
    if (!trigger || !menu) return null;
    var openTimer = 0, closeTimer = 0;
    $$(".topbar_menu-link", menu).forEach(function (a, i) { a.style.setProperty("--i", i); });

    function set(open) {
      clearTimeout(openTimer); clearTimeout(closeTimer);
      menu.classList.toggle("is-open", open);
      trigger.setAttribute("aria-expanded", open ? "true" : "false");
    }
    function isOpen() { return menu.classList.contains("is-open"); }

    function onClick(e) { e.preventDefault(); set(!isOpen()); }
    function onEnter() {
      if (isPhone()) return;
      clearTimeout(closeTimer);
      if (!isOpen()) openTimer = setTimeout(function () { set(true); }, M.menuIntent);
    }
    function onLeave() {
      if (isPhone()) return;
      clearTimeout(openTimer);
      if (isOpen()) closeTimer = setTimeout(function () { set(false); }, M.menuClose);
    }
    function onKey(e) {
      if (e.key === "Escape" && isOpen()) { set(false); trigger.focus(); }
    }
    function onDocClick(e) { if (isOpen() && !wrap.contains(e.target)) set(false); }
    function onFocusOut(e) { if (isOpen() && e.relatedTarget && !wrap.contains(e.relatedTarget)) set(false); }

    trigger.addEventListener("click", onClick);
    wrap.addEventListener("pointerenter", onEnter);
    wrap.addEventListener("pointerleave", onLeave);
    wrap.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onDocClick);
    return function () {
      set(false);
      trigger.removeEventListener("click", onClick);
      wrap.removeEventListener("pointerenter", onEnter);
      wrap.removeEventListener("pointerleave", onLeave);
      wrap.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onDocClick);
    };
  }

  /* -----------------------------------------------------------------------
     7. STACKED SECTIONS
     Job: make the bands arrive one over the other. Each [data-stack] band
     slides over the section before it, which sinks a little slower than
     the scroll (a share of its height, M.stackDepth, or M.stackDepthBand
     when it is itself a band). The sinking ends when the band reaches the
     top, or at the bottom of the page if the page is too short for that, so
     at the end of the home page the hero's logo and button are both behind
     the bands and only the title shows. Reusable on any band: add the
     data-stack attribute in Webflow. Off on phones and with reduced motion.
     ----------------------------------------------------------------------- */
  // True from the click on a link until the new page has arrived: the
  // stacked sections hold still while the old page leaves.
  var pageChanging = false;

  function docTop(el) {
    // Position in the page without transforms, so a section that sinks does
    // not move the measure of the band that covers it.
    var top = 0;
    while (el) { top += el.offsetTop; el = el.offsetParent; }
    return top;
  }

  function stack(root) {
    var gsap = window.gsap;
    if (!gsap || reduceMotion.matches || isPhone()) return null;
    // Driven by the scroll here, not by ScrollTrigger: every ScrollTrigger is
    // killed as a page change begins (section 8), which snapped the hero back up
    // while the old page was leaving.
    var items = [];
    $$("[data-stack]", root).forEach(function (band) {
      var under = band.previousElementSibling ||
        (band.parentElement && band.parentElement.previousElementSibling);
      if (!under) return;
      items.push({
        band: band,
        under: under,
        depth: under.hasAttribute("data-stack") ? M.stackDepthBand : M.stackDepth
      });
    });
    if (!items.length) return null;
    var queued = false;
    function update() {
      queued = false;
      if (pageChanging) return;
      var vh = window.innerHeight;
      var maxScroll = Math.max(0, document.documentElement.scrollHeight - vh);
      var y = window.scrollY;
      items.forEach(function (it) {
        var top = docTop(it.band);
        var start = top - vh;                  // band's top reaches the bottom of the screen
        var end = Math.min(top, maxScroll);    // band's top reaches the top, or the page ends
        var p = end > start ? Math.min(1, Math.max(0, (y - start) / (end - start))) : 1;
        var h = it.under.offsetHeight;
        if (it.under.hasAttribute("data-stack")) {
          // A band under a band: it rises a little ahead as it enters, then
          // sinks back under the next band and ends exactly in its place.
          var enterStart = docTop(it.under) - vh;
          var e = Math.min(1, Math.max(0, (y - enterStart) / (h || 1)));
          gsap.set(it.under, { y: -h * it.depth * (1 - p) * e });
        } else {
          gsap.set(it.under, { y: h * it.depth * p });
        }
      });
    }
    function queue() {
      if (!queued) { queued = true; requestAnimationFrame(update); }
    }
    window.addEventListener("scroll", queue, { passive: true });
    window.addEventListener("resize", queue);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(queue);
    update();
    return function () {
      window.removeEventListener("scroll", queue);
      window.removeEventListener("resize", queue);
      // The sections keep their place: the old page leaves as it was.
    };
  }

  /* -----------------------------------------------------------------------
     5. PAGE CHANGE
     Job: make the change of page speak the bands' language. Section 8
     slides the new page up over the old one; here its top corners start
     rounded at the band radius and flatten as it lands.
     ----------------------------------------------------------------------- */
  function bandRadius() {
    var probe = document.createElement("div");
    probe.style.cssText = "position:absolute;visibility:hidden;border-top-left-radius:var(--_moja---size--band-radius)";
    document.body.appendChild(probe);
    var r = parseFloat(getComputedStyle(probe).borderTopLeftRadius) || 0;
    probe.remove();
    return r;
  }

  function onBeforeEnter(data) {
    var next = data && data.next && data.next.container;
    // The hero's opening (CSS in the Webflow head) waits for the loader on a
    // first load; after a page change it starts as the new page lands.
    document.documentElement.style.setProperty("--open-delay", M.page * M.cornerHold + "s");
    if (!next || !window.gsap || reduceMotion.matches) return;
    var r = bandRadius();
    if (!r) return;
    window.gsap.fromTo(next,
      { clipPath: "inset(0px 0px 0px 0px round " + r + "px " + r + "px 0px 0px)" },
      {
        // The corners stay full while the page travels and flatten over the
        // landing (the second half of the slide), ending with it.
        clipPath: "inset(0px 0px 0px 0px round 0px 0px 0px 0px)",
        delay: M.page * M.cornerHold,
        duration: M.page * (1 - M.cornerHold),
        ease: "power1.inOut",
        clearProps: "clipPath"
      });
  }


  /* -----------------------------------------------------------------------
     8. CORE: LENIS AND BARBA
     Job: smooth scroll and the change of page, as the Lumos starter did
     before it left the footer. Lenis: not in Safari, and not on phones or
     at phone width (they keep the native scroll). Barba: the old page
     rises a quarter of the screen and darkens while the new one slides up
     over it (1.2 s), then the page goes back to its top.
     ----------------------------------------------------------------------- */
  function isSafari() {
    return /^((?!chrome|android).)*safari/i.test(navigator.userAgent);
  }

  function initLenis() {
    if (lenis || !window.Lenis || !window.gsap || isSafari() || isPhone()) return;
    lenis = new window.Lenis({ lerp: 0.15, wheelMultiplier: 1 });
    window.lenis = lenis; // for the console and the OP review app
    if (window.ScrollTrigger) lenis.on("scroll", window.ScrollTrigger.update);
    window.gsap.ticker.add(function (time) { lenis.raf(time * 1000); });
    window.gsap.ticker.lagSmoothing(0);
  }

  function killScrollTriggers() {
    if (window.ScrollTrigger) window.ScrollTrigger.getAll().forEach(function (t) { t.kill(); });
  }

  function resetPage(container) {
    window.scrollTo({ top: 0, behavior: "instant" });
    window.gsap.set(container, { clearProps: "position,top,left,right,zIndex" });
    if (lenis) {
      lenis.scrollTo(0, { immediate: true });
      lenis.resize();
      lenis.start();
    }
  }

  function resetWebflow(nextHtml) {
    // Webflow's own scripts (the native form among them) start again on the
    // new page, with the new page's id.
    try {
      var nextDoc = new DOMParser().parseFromString(nextHtml, "text/html");
      var pageId = nextDoc.documentElement.getAttribute("data-wf-page");
      if (pageId) document.documentElement.setAttribute("data-wf-page", pageId);
      if (window.Webflow) {
        window.Webflow.destroy();
        window.Webflow.ready();
        var ix2 = window.Webflow.require && window.Webflow.require("ix2");
        if (ix2 && ix2.init) ix2.init();
      }
    } catch (e) {
      console.warn("[moja] resetWebflow", e);
    }
  }

  function runPageScripts(container) {
    // An embed marked data-page-script runs again when its page arrives.
    $$("script[data-page-script]", container).forEach(function (old) {
      var el = document.createElement("script");
      el.textContent = old.textContent;
      document.body.appendChild(el);
    });
  }

  function leaveAnimation(current) {
    var gsap = window.gsap;
    var tl = gsap.timeline({ onComplete: function () { current.remove(); } });
    if (reduceMotion.matches) return tl.set(current, { autoAlpha: 0 });
    var overlay = document.querySelector("[data-transition-dark]");
    if (overlay) {
      tl.fromTo(overlay, { autoAlpha: 0 }, { autoAlpha: 0.8, duration: M.page, ease: "parallax" }, 0);
    }
    tl.fromTo(current, { y: "0vh" }, { y: "-25vh", duration: M.page, ease: "parallax" }, 0);
    if (overlay) tl.set(overlay, { autoAlpha: 0 });
    return tl;
  }

  function enterAnimation(next) {
    var gsap = window.gsap;
    var tl = gsap.timeline();
    if (reduceMotion.matches) {
      tl.set(next, { autoAlpha: 1 });
    } else {
      tl.set(next, { zIndex: 3 });
      tl.fromTo(next, { y: "100vh" }, { y: "0vh", duration: M.page, clearProps: "all", ease: "parallax" }, 0);
    }
    tl.add("pageReady");
    tl.call(resetPage, [next], "pageReady");
    return new Promise(function (resolve) { tl.call(resolve, null, "pageReady"); });
  }

  function onCurrentLink(e) {
    // A link to the page already open goes back to its top, smoothly.
    var a = e.target.closest && e.target.closest("a.w--current");
    if (!a || a.hostname !== location.hostname || a.pathname !== location.pathname || a.hash) return;
    e.preventDefault();
    e.stopPropagation();
    if (lenis) lenis.scrollTo(0, { duration: 0.5 });
    else window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function initGridKey() {
    // On the webflow.io test address, G shows or hides the Lumos grid.
    if (!/webflow\.io$/.test(location.hostname)) return;
    var wrap = document.querySelector(".guide_wrap");
    if (!wrap) return;
    wrap.style.display = "none";
    document.addEventListener("keydown", function (e) {
      if (e.key === "g" || e.key === "G") wrap.style.display = wrap.style.display === "none" ? "block" : "none";
    });
  }

  function initCore() {
    var gsap = window.gsap;
    try { history.scrollRestoration = "manual"; } catch (e) { /* old browsers */ }
    initGridKey();
    document.addEventListener("click", onCurrentLink, true);
    if (!gsap) { initLenis(); return; }

    if (window.CustomEase) {
      if (window.gsap.registerPlugin) gsap.registerPlugin(window.CustomEase);
      window.CustomEase.create("osmo", "0.625, 0.05, 0, 1");
      window.CustomEase.create("parallax", "0.7, 0.05, 0.13, 1");
      gsap.defaults({ ease: "osmo", duration: 0.6 });
    }

    initLenis();
    var barba = window.barba;
    if (!barba || !barba.init) return;

    barba.hooks.before(function () {
      pageChanging = true; // the stacked sections hold still while the page leaves
      killScrollTriggers();
      if (lenis) lenis.stop();
    });
    barba.hooks.beforeEnter(function (data) {
      gsap.set(data.next.container, { position: "fixed", top: 0, left: 0, right: 0, zIndex: 3 });
      onBeforeEnter(data);
    });
    barba.hooks.afterLeave(killScrollTriggers);
    barba.hooks.enter(function (data) { runPageScripts(data.next.container); });
    barba.hooks.afterEnter(function (data) {
      if (data && data.next && data.next.html) resetWebflow(data.next.html);
      if (lenis) { lenis.resize(); lenis.start(); }
      if (window.ScrollTrigger) window.ScrollTrigger.refresh();
    });
    // No teardown before the leave: the old page keeps moving while it
    // slides away (stopping it reset the marquee in view). init() tears the
    // old page down once the new one is in.
    barba.hooks.after(function (data) {
      pageChanging = false;
      init((data && data.next && data.next.container) || document);
    });

    barba.init({
      debug: false,
      timeout: 7000,
      preventRunning: true,
      transitions: [{
        name: "default",
        sync: true, // the old page leaves while the new one arrives
        once: function (data) {
          return gsap.timeline().call(resetPage, [data.next.container], 0);
        },
        leave: function (data) { return leaveAnimation(data.current.container); },
        enter: function (data) { return enterAnimation(data.next.container); }
      }]
    });
  }

  /* -----------------------------------------------------------------------
     INIT AND BARBA
     ----------------------------------------------------------------------- */
  function init(root) {
    destroy();
    [marquee, jump, buttons, signup, follow, stack].forEach(function (mod) {
      try {
        var off = mod(root || document);
        if (off) cleanups.push(off);
      } catch (err) {
        console.error("[moja]", mod.name, err);
      }
    });
  }

  function destroy() {
    while (cleanups.length) {
      try { cleanups.pop()(); } catch (err) { /* keep going */ }
    }
  }

  function start() {
    if (window.Webflow && Webflow.env && Webflow.env("editor") !== undefined) return;
    console.log("[moja] build " + BUILD);
    injectCss();
    initCore(); // Lenis first, so the modules below find it
    init(document);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
