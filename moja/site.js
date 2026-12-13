/* =========================================================================
   MOJA · SITE JS
   Coming-soon site (Webflow, Lumos V2). Barba, Lenis and the starter script
   stay in the Webflow footer, before the loader.

   1. MARQUEE   the butter band loops (duplicated group, paused offscreen,
                still with reduced motion)
   2. JUMP      "Tell me when" scrolls to the sign-up and focuses the field
   3. SIGNUP    designed error on an invalid email (the form itself is
                Webflow's native form)

   Each module returns a cleanup function. Everything starts on load and
   again after each Barba page change; cleanups run before Barba leaves.

   Mailchimp: the native form's Action is set in Webflow to Mailchimp's
   embedded form URL (method POST, field name EMAIL); webflow.js sends it
   and shows the success or failure block by itself.
   ========================================================================= */

(function () {
  "use strict";

  var BUILD = "moja 2026-12-13b";
  var cleanups = [];
  var reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* -----------------------------------------------------------------------
     1. MARQUEE
     ----------------------------------------------------------------------- */
  function marquee(root) {
    var track = $(".marquee_track", root);
    var group = track && $(".marquee_group", track);
    if (!track || !group || !track.animate) return null;

    // Copies fill the screen plus one group: the animation moves one group
    // width, then loops without a gap.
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

    var anim = null;
    var visible = true;
    var SPEED = 60; // px per second at 1440 wide, scaled with the viewport

    function build() {
      if (anim) anim.cancel();
      var width = group.getBoundingClientRect().width;
      if (!width) return;
      fill(width);
      // The group's right padding equals its inner gap, so one group width
      // is exactly one loop.
      var distance = width;
      var speed = SPEED * Math.max(window.innerWidth, 390) / 1440;
      anim = track.animate(
        [{ transform: "translateX(0)" }, { transform: "translateX(" + -distance + "px)" }],
        { duration: (distance / speed) * 1000, iterations: Infinity, easing: "linear" }
      );
      sync();
    }

    function sync() {
      if (!anim) return;
      if (reduceMotion.matches || !visible || document.hidden) anim.pause();
      else anim.play();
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
      timer = setTimeout(build, 150);
    }

    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", sync);
    if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", sync);

    // Wait for the fonts so the group width is final.
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(build);

    return function () {
      clearTimeout(timer);
      io.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", sync);
      if (reduceMotion.removeEventListener) reduceMotion.removeEventListener("change", sync);
      if (anim) anim.cancel();
      copies.forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
    };
  }

  /* -----------------------------------------------------------------------
     2. JUMP TO THE SIGN-UP
     ----------------------------------------------------------------------- */
  function jump(root) {
    var links = $$('a[href="#signup"]', root);
    var target = $("#signup", root);
    if (!links.length || !target) return null;

    function focusField() {
      var input = $(".signup_input", target);
      if (input && !input.classList.contains("is-hidden")) input.focus({ preventScroll: true });
    }

    function onClick(e) {
      e.preventDefault();
      var lenis = window.lenis;
      var instant = reduceMotion.matches;
      if (lenis && typeof lenis.scrollTo === "function") {
        lenis.scrollTo(target, { immediate: instant, duration: 1.2, onComplete: focusField });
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
     3. SIGN-UP ERROR
     The form is Webflow's native form: Webflow sends it and shows its own
     success and failure blocks. This only replaces the browser's bubble on
     an invalid email with the designed error (field outline + message).
     ----------------------------------------------------------------------- */
  function signupError(root) {
    var input = $(".signup_form .signup_input", root);
    var field = input && input.closest(".signup_field");
    var error = $("[data-signup-error]", root);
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

    input.addEventListener("invalid", show);
    input.addEventListener("input", hide);
    return function () {
      input.removeEventListener("invalid", show);
      input.removeEventListener("input", hide);
    };
  }

  /* -----------------------------------------------------------------------
     INIT AND BARBA
     ----------------------------------------------------------------------- */
  function init(root) {
    destroy();
    [marquee, jump, signupError].forEach(function (mod) {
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
    init(document);

    if (window.barba && barba.hooks) {
      barba.hooks.beforeLeave(destroy);
      barba.hooks.after(function (data) {
        init((data && data.next && data.next.container) || document);
      });
    }
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
