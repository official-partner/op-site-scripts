/* =========================================================================
   MOJA · SITE JS
   Coming-soon site (Webflow, Lumos V2). Barba, Lenis, GSAP and the starter
   script (Barba transitions) stay in the Webflow footer, before the loader.

   0. MOTION     the site's motion tokens (CSS custom properties + JS)
   1. MARQUEE    the butter band loops; it speeds up with the scroll and
                 turns round when the visitor scrolls up; the elephants rock
   2. JUMP       "Tell me when" scrolls to the sign-up and focuses the field
   3. BUTTONS    pointer fill (a butter circle grows from where the pointer
                 enters and leaves where it exits), slight grow, press
   4. SIGNUP     designed error on an invalid email; success arrives with
                 a rise and the elephants hop (the form is Webflow's native
                 form: Webflow sends it and shows its own blocks)
   5. PAGE       the arriving page's top corners are rounded like the bands
                 and flatten as it lands (on top of the starter's slide)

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

  var BUILD = "moja 2026-12-13d";
  var cleanups = [];
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  var finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
  var phoneWidth = window.matchMedia("(max-width: 767px)");

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function isPhone() { return !finePointer.matches || phoneWidth.matches; }
  function getLenis() {
    // The starter declares `let lenis` at the top level of its script.
    try { if (typeof lenis !== "undefined" && lenis) return lenis; } catch (e) { /* none */ }
    return window.lenis || null;
  }

  /* -----------------------------------------------------------------------
     0. MOTION TOKENS
     One vocabulary for CSS and JS. Tune values here, never in the modules.
     ----------------------------------------------------------------------- */
  var M = {
    faster: 150,          // a press, a hover leaving
    hover: 250,           // a hover, a focus
    open: 450,            // the button fill arriving
    base: 800,            // headings, arrivals
    page: 1.2,            // the starter's page change (seconds, GSAP)
    cornerHold: 0.5,      // share of the page change before the corners flatten
    easeOut: "cubic-bezier(0.23, 1, 0.32, 1)",
    easeArrive: "cubic-bezier(0.625, 0.05, 0, 1)",
    buttonGrow: 1.05,     // scale of a button under the pointer
    buttonPress: 0.97,    // scale while pressed
    arrowNudge: "18%",    // how far the submit arrow leans on hover
    marqueeSpeed: 60,     // px per second at 1440 wide, scaled with the screen
    marqueeBoost: 0.035,  // extra speed per px/s of scroll
    marqueeMax: 5,        // top speed, in times the base speed
    marqueeEase: 0.08,    // how fast the speed follows the scroll (0..1)
    elephantRock: 6,      // degrees of rocking at rest
    elephantRockMax: 14,  // degrees of rocking at top speed
    hop: 0.35             // elephant hop height, in their own height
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
    "}",
    // The fill sits behind the label, inside the button (z-index 0 there).
    ".button_fill{position:absolute;z-index:-1;border-radius:50%;pointer-events:none;",
    "background:var(--swatch--butter);transform:scale(0);",
    "transition:transform var(--hover-duration) var(--ease-out);}",
    ".is-filling>.button_fill{transform:scale(1);transition-duration:var(--open-duration);}",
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
    "@media (prefers-reduced-motion: reduce){",
    ".button_fill,.is-hover-ready,.signup_submit .signup_arrow{transition-duration:0s!important;}",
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
     elephants rock as they pass. Paused off screen and in a hidden tab;
     still text with reduced motion. Phones: steady speed only.
     ----------------------------------------------------------------------- */
  function marquee(root) {
    var track = $(".marquee_track", root);
    var group = track && $(".marquee_group", track);
    if (!track || !group) return null;

    var copies = [];
    function fill(width) {
      var needed = Math.max(1, Math.ceil(window.innerWidth / width));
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

    function measure() {
      var width = group.getBoundingClientRect().width;
      if (!width) return;
      fill(width);
      // The group's right padding equals its inner gap, so one group width
      // is exactly one loop.
      distance = width;
      icons = $$(".marquee_icon", track);
      x = x % distance;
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
      if (!isPhone()) {
        var y = window.scrollY;
        var v = dt ? (y - lastY) / dt : 0;
        lastY = y;
        scrollV += (v - scrollV) * 0.2;
        if (Math.abs(scrollV) > 20) dir = scrollV > 0 ? 1 : -1;
        target = dir * Math.min(1 + Math.abs(scrollV) * M.marqueeBoost, M.marqueeMax);
      }
      rate += (target - rate) * M.marqueeEase;

      var speed = M.marqueeSpeed * Math.max(window.innerWidth, 390) / 1440;
      x -= speed * rate * dt;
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
      sync();
    });
    io.observe(track);

    var lastWidth = window.innerWidth;
    var timer;
    function onResize() {
      if (window.innerWidth === lastWidth) return; // phone toolbar resizes
      lastWidth = window.innerWidth;
      clearTimeout(timer);
      timer = setTimeout(measure, 150);
    }

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", sync);
    if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", sync);

    // Wait for the fonts so the group width is final.
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve())
      .then(function () { measure(); sync(); });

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
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", sync);
      if (reduceMotion.removeEventListener) reduceMotion.removeEventListener("change", sync);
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

    function onClick(e) {
      e.preventDefault();
      var l = getLenis();
      var instant = reduceMotion.matches;
      if (l && typeof l.scrollTo === "function") {
        l.scrollTo(target, { immediate: instant, duration: 1.2, onComplete: focusField });
      } else {
        target.scrollIntoView({ behavior: instant ? "auto" : "smooth", block: "start" });
        setTimeout(focusField, instant ? 0 : 700);
      }
    }

    links.forEach(function (a) { a.addEventListener("click", onClick); });
    return function () {
      links.forEach(function (a) { a.removeEventListener("click", onClick); });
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
        btn.classList.remove("is-filling", "is-pressed");
      }

      function onEnd(e) {
        if (e.target === fillEl && e.propertyName === "transform" && btn.classList.contains("is-filling")) full = true;
      }
      function onEnter(e) { if (!isPhone()) { var p = local(e); enter(p[0], p[1]); } }
      function onLeave(e) { if (!isPhone()) { var p = local(e); leave(p[0], p[1]); } }
      function onDown() { if (!isPhone()) btn.classList.add("is-pressed"); }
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
        btn.classList.remove("is-hover-ready", "is-filling", "is-pressed");
        if (fillEl.parentNode) fillEl.parentNode.removeChild(fillEl);
      });
    });

    return function () { offs.forEach(function (off) { off(); }); };
  }

  /* -----------------------------------------------------------------------
     4. SIGN-UP
     Job: show what changed. An invalid email gets the designed error
     instead of the browser's bubble. When Webflow shows the success block,
     its line rises into the field and the elephants hop once.
     ----------------------------------------------------------------------- */
  function signup(root) {
    var input = $(".signup_form .signup_input", root);
    var field = input && input.closest(".signup_field");
    var error = $("[data-signup-error]", root);
    var done = $(".signup_done", root);
    var submit = $(".signup_form .signup_submit", root);
    if (!input || !field) return null;

    function show(e) {
      e.preventDefault(); // no browser bubble
      field.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
      if (error) error.classList.remove("is-hidden");
      input.focus();
    }

    function hide() {
      if (!field.classList.contains("is-error") || !input.checkValidity()) return;
      field.classList.remove("is-error");
      input.removeAttribute("aria-invalid");
      if (error) error.classList.add("is-hidden");
    }

    // The arrow leaves to the right and comes back from the left on send.
    function onSubmit() {
      var arrow = submit && $(".signup_arrow", submit);
      if (!arrow || !arrow.animate || reduceMotion.matches || !input.checkValidity()) return;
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

    input.addEventListener("invalid", show);
    input.addEventListener("input", hide);
    if (form) form.addEventListener("submit", onSubmit);
    return function () {
      input.removeEventListener("invalid", show);
      input.removeEventListener("input", hide);
      if (form) form.removeEventListener("submit", onSubmit);
      if (mo) mo.disconnect();
    };
  }

  /* -----------------------------------------------------------------------
     5. PAGE CHANGE
     Job: make the change of page speak the bands' language. The starter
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
    if (!next || !window.gsap || reduceMotion.matches) return;
    var r = bandRadius();
    if (!r) return;
    window.gsap.fromTo(next,
      { clipPath: "inset(0px 0px 0px 0px round " + r + "px " + r + "px 0px 0px)" },
      {
        // The corners stay full while the page travels and flatten over the
        // landing (the second half of the starter's slide), ending with it.
        clipPath: "inset(0px 0px 0px 0px round 0px 0px 0px 0px)",
        delay: M.page * M.cornerHold,
        duration: M.page * (1 - M.cornerHold),
        ease: "power1.inOut",
        clearProps: "clipPath"
      });
  }

  /* -----------------------------------------------------------------------
     INIT AND BARBA
     ----------------------------------------------------------------------- */
  function init(root) {
    destroy();
    [marquee, jump, buttons, signup].forEach(function (mod) {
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
    init(document);

    if (window.barba && barba.hooks) {
      barba.hooks.beforeLeave(destroy);
      barba.hooks.beforeEnter(onBeforeEnter);
      barba.hooks.after(function (data) {
        init((data && data.next && data.next.container) || document);
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
