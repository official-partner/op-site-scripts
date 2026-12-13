/* =========================================================================
   MOJA · SITE JS
   Coming-soon site (Webflow, Lumos V2). Barba, Lenis and the starter script
   stay in the Webflow footer, before the loader.

   1. MARQUEE   the butter band loops (duplicated group, paused offscreen,
                still with reduced motion)
   2. JUMP      "Tell me when" scrolls to the sign-up and focuses the field
   3. SIGNUP    custom form: validation, states, Mailchimp (JSONP)

   Each module returns a cleanup function. Everything starts on load and
   again after each Barba page change; cleanups run before Barba leaves.

   Mailchimp: put the embedded form's action URL in a data-mailchimp
   attribute on the form ([data-signup]). Without it the form only works
   on *.webflow.io, where it fakes a success so the states can be tested.
   ========================================================================= */

(function () {
  "use strict";

  var BUILD = "moja 2026-12-13a";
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
     3. SIGN-UP
     ----------------------------------------------------------------------- */
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function toJsonp(action) {
    // https://x.list-manage.com/subscribe/post?u=..&id=.. -> post-json
    return action.replace("/subscribe/post?", "/subscribe/post-json?").replace(/&amp;/g, "&");
  }

  function mailchimp(action, email) {
    return new Promise(function (resolve, reject) {
      var name = "mojaMc" + Date.now();
      var script = document.createElement("script");
      var timer = setTimeout(function () { done(); reject(new Error("timeout")); }, 10000);

      function done() {
        clearTimeout(timer);
        try { delete window[name]; } catch (err) { window[name] = undefined; }
        if (script.parentNode) script.parentNode.removeChild(script);
      }

      window[name] = function (data) {
        done();
        // "already subscribed" counts as a success for the visitor.
        if (data && (data.result === "success" || /already subscribed/i.test(data.msg || ""))) resolve();
        else reject(new Error((data && data.msg) || "error"));
      };

      script.onerror = function () { done(); reject(new Error("network")); };
      script.src = toJsonp(action) + "&EMAIL=" + encodeURIComponent(email) + "&c=" + name;
      document.body.appendChild(script);
    });
  }

  function signup(root) {
    var form = $("[data-signup]", root);
    if (!form) return null;

    var field = $(".signup_field", form);
    var input = $(".signup_input", form);
    var submit = $(".signup_submit", form);
    var success = $("[data-signup-success]", form);
    var error = $("[data-signup-error]", form.parentNode) || $("[data-signup-error]", root);
    var note = $("[data-signup-note]", root);
    var thanks = $("[data-signup-thanks]", root);
    if (!field || !input || !submit) return null;

    var action = form.getAttribute("data-mailchimp");
    var isStaging = /\.webflow\.io$/.test(location.hostname);
    var busy = false;

    function showError(text) {
      field.classList.add("is-error");
      input.setAttribute("aria-invalid", "true");
      if (error) {
        if (text) error.textContent = text;
        error.classList.add("is-shown");
      }
    }

    function clearError() {
      field.classList.remove("is-error");
      input.removeAttribute("aria-invalid");
      if (error) error.classList.remove("is-shown");
    }

    function showSuccess() {
      input.classList.add("is-hidden");
      submit.classList.add("is-hidden");
      if (success) success.classList.add("is-shown");
      if (note) note.classList.add("is-hidden");
      if (thanks) thanks.classList.add("is-shown");
    }

    var defaultError = error ? error.textContent : "";

    function onSubmit(e) {
      e.preventDefault();
      if (busy) return;
      var email = input.value.trim();
      if (!EMAIL.test(email)) {
        showError(defaultError);
        input.focus();
        return;
      }
      clearError();

      if (!action) {
        if (isStaging) {
          console.warn("[moja] no data-mailchimp on the form: success faked on staging");
          showSuccess();
        } else {
          console.error("[moja] no data-mailchimp on the form");
          showError("Something went wrong. Please try again later.");
        }
        return;
      }

      busy = true;
      submit.setAttribute("aria-busy", "true");
      mailchimp(action, email).then(showSuccess, function (err) {
        console.warn("[moja] mailchimp:", err.message);
        showError("Something went wrong. Please try again.");
      }).then(function () {
        busy = false;
        submit.removeAttribute("aria-busy");
      });
    }

    function onInput() {
      if (field.classList.contains("is-error") && EMAIL.test(input.value.trim())) clearError();
    }

    form.addEventListener("submit", onSubmit);
    input.addEventListener("input", onInput);
    return function () {
      form.removeEventListener("submit", onSubmit);
      input.removeEventListener("input", onInput);
    };
  }

  /* -----------------------------------------------------------------------
     INIT AND BARBA
     ----------------------------------------------------------------------- */
  function init(root) {
    destroy();
    [marquee, jump, signup].forEach(function (mod) {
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
