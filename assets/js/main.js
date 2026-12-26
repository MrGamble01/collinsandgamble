(() => {
  document.documentElement.classList.add("js");

  // The skip link points at #main. A non-focusable target does not take
  // focus, so keyboard and screen-reader users stay on the document.
  const main = document.getElementById("main");
  if (main && !main.hasAttribute("tabindex")) {
    main.setAttribute("tabindex", "-1");
  }

  // The published site search URL used to be /?q=. Send those visits to
  // the real search page so the query isn't silently dropped.
  const searchQuery = new URLSearchParams(location.search).get("q");
  if (
    searchQuery &&
    (location.pathname === "/" || location.pathname === "/index.html")
  ) {
    location.replace("/search?q=" + encodeURIComponent(searchQuery));
    return;
  }

  const toggle = document.querySelector(".nav-toggle");
  const links = document.querySelector(".nav-links");
  if (toggle && links) {
    const mobileNav = window.matchMedia("(max-width: 820px)");
    const closeNav = (restoreFocus) => {
      links.classList.remove("open");
      toggle.setAttribute("aria-expanded", "false");
      syncNavInert();
      if (restoreFocus) toggle.focus();
    };
    const syncNavInert = () => {
      const closedOnMobile = mobileNav.matches && !links.classList.contains("open");
      if (closedOnMobile) links.setAttribute("inert", "");
      else links.removeAttribute("inert");
    };
    syncNavInert();
    mobileNav.addEventListener("change", syncNavInert);

    toggle.addEventListener("click", () => {
      const open = links.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
      syncNavInert();
    });
    links.querySelectorAll("a").forEach((a) =>
      a.addEventListener("click", () => closeNav(false))
    );
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && links.classList.contains("open")) {
        e.preventDefault();
        closeNav(true);
      }
    });
  }

  const reveal = document.querySelectorAll(".reveal");
  const revealAll = () => reveal.forEach((el) => el.classList.add("in"));
  if ("IntersectionObserver" in window && reveal.length) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            e.target.classList.add("in");
            io.unobserve(e.target);
          }
        });
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.05 }
    );
    reveal.forEach((el) => io.observe(el));
    // Safety net: if anything's still hidden after 2s, force it visible.
    setTimeout(() => {
      reveal.forEach((el) => {
        if (!el.classList.contains("in")) el.classList.add("in");
      });
    }, 2000);
  } else {
    revealAll();
  }

  // Generic mailto: form handler. Iterates over every field on submit and
  // builds a plain-text email body. Works for both /contact and /apply.
  // Honeypot field `website` is always treated as spam if filled.
  const form = document.querySelector("form[data-mailto-form]")
    || document.querySelector("form[data-contact]");
  if (form) {
    const status = form.querySelector("[data-status]");
    const inbox = form.dataset.inbox || "hello@collinsgamble.com";
    const formKind = form.dataset.form || "";
    const defaultSubject = form.dataset.subject || "Inquiry";
    const showStatus = (message, state) => {
      if (!status) return;
      status.hidden = false;
      status.textContent = message;
      status.classList.toggle("is-error", state === "error");
    };
    const clearFieldErrors = () => {
      form.querySelectorAll("[aria-invalid]").forEach((field) => {
        field.removeAttribute("aria-invalid");
        if (status && field.getAttribute("aria-describedby") === status.id) {
          field.removeAttribute("aria-describedby");
        }
      });
    };
    form.addEventListener("input", clearFieldErrors);
    form.addEventListener("change", clearFieldErrors);

    // Optional path-coupling (only runs if both selects exist — i.e. the
    // contact form). Reshapes the "looking-for" options + placeholder
    // hints based on whether the user picked Creator / Brand / Other.
    const sideSelect = form.querySelector("#side");
    const lookingSelect = form.querySelector("#looking-for");
    const linkInput = form.querySelector("#link");
    const messageInput = form.querySelector("#message");

    if (sideSelect && lookingSelect) {
      const optionSets = {
        creator: [
          "Join the roster",
          "In the roster — need help",
          "Just exploring",
        ],
        brand: [
          "Single-product test campaign",
          "Multi-product / ongoing program",
          "Custom — let's talk",
          "Just exploring",
        ],
        other: [
          "General inquiry",
          "Press / media",
          "Partnership idea",
        ],
      };
      const placeholders = {
        creator: {
          link: "Your Amazon storefront URL",
          message:
            "Tell us about your storefront, your audience, and the categories you cover. " +
            "If there's a brand or product type you'd love to work with, mention it.",
        },
        brand: {
          link: "Your Amazon listing, product page, or company site",
          message:
            "Tell us about the product — ASINs if you have them, the category, " +
            "what conversion looks like today, and what you're hoping to move.",
        },
        other: {
          link: "A relevant link, if there is one",
          message: "What's on your mind?",
        },
      };
      const applySide = (side) => {
        const opts = optionSets[side] || optionSets.other;
        const previous = lookingSelect.value;
        lookingSelect.innerHTML = opts.map((o) => `<option>${o}</option>`).join("");
        if (opts.includes(previous)) lookingSelect.value = previous;
        const ph = placeholders[side] || placeholders.other;
        if (linkInput) linkInput.placeholder = ph.link;
        if (messageInput) messageInput.placeholder = ph.message;
      };
      applySide(sideSelect.value);
      sideSelect.addEventListener("change", () => applySide(sideSelect.value));
    }

    const prettify = (key) =>
      key
        .replace(/[-_]/g, " ")
        .replace(/\b\w/g, (c) => c.toUpperCase());

    // Multi-value fields (multi-select / checkbox groups) come back as
    // multiple entries from FormData — merge them into one comma-separated
    // string per field name.
    const collect = (data) => {
      const acc = new Map();
      for (const [k, v] of data.entries()) {
        const val = v.toString().trim();
        if (!val || k === "website") continue;
        if (acc.has(k)) acc.set(k, acc.get(k) + ", " + val);
        else acc.set(k, val);
      }
      return acc;
    };

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      // A required text field of only spaces passes the browser check,
      // then gets dropped when the body is built.
      form.querySelectorAll("input[required], textarea[required]").forEach((input) => {
        if (input.type === "checkbox" || input.type === "radio") return;
        input.value = input.value.trim();
      });
      // Bare domains fail type=url. Add a scheme before the browser checks.
      form.querySelectorAll('input[type="url"]').forEach((input) => {
        const value = input.value.trim();
        if (value && !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
          input.value = "https://" + value;
        }
      });
      if (typeof form.reportValidity === "function" && !form.reportValidity()) {
        // The browser tooltip is easy to miss. Repeat it in the form's
        // status line so the error is text on the page.
        const invalid = form.querySelector(":invalid");
        if (invalid) {
          invalid.setAttribute("aria-invalid", "true");
          if (status && status.id) invalid.setAttribute("aria-describedby", status.id);
          if (typeof invalid.focus === "function") invalid.focus();
        }
        if (invalid && invalid.validationMessage) {
          showStatus(invalid.validationMessage, "error");
        }
        return;
      }
      clearFieldErrors();
      // Enter and a second click can both submit before the first request
      // returns. The flag blocks that; the button state is the visible half.
      if (form.dataset.sending === "true") return;
      form.dataset.sending = "true";
      const submitter = e.submitter || form.querySelector('button[type="submit"], button:not([type])');
      if (submitter) submitter.disabled = true;
      let leaving = false;
      try {
        const data = new FormData(form);
        const honeypot = (data.get("website") || "").toString().trim();
        const thanksUrl = form.dataset.thanks || "/thanks";

        const fields = collect(data);
        const fieldsObj = Object.fromEntries(fields);

        // Subject: data-subject prefix + name if we have one.
        const name = (fields.get("name") || "").trim();
        const side = (fields.get("side") || "").toLowerCase();
        const subjectPrefix =
          side === "creator" ? "Creator inquiry" :
          side === "brand"   ? "Brand inquiry"   :
          defaultSubject;

        showStatus("Sending…", "pending");

        // ---- Primary path: POST to the API. Server sends email via Resend.
        let response = null;
        try {
          response = await fetch("/api/submit", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              to: inbox,
              form: formKind,
              subjectPrefix,
              fields: fieldsObj,
              honeypot,
            }),
          });
        } catch (_err) {
          // Network failed — drop through to the mailto: fallback.
        }

        if (response && response.ok) {
          leaving = true;
          window.location.assign(thanksUrl);
          return;
        }

        // Honeypot — real humans never see or touch this field. Swallow it
        // here too, so a blocked request still does not open an email.
        if (honeypot !== "") {
          leaving = true;
          window.location.assign(thanksUrl);
          return;
        }

        // A rejected note or a provider failure stays on the page. Only a
        // missing mail service (or a dropped connection) opens the mail client.
        if (response && (response.status === 400 || response.status === 502)) {
          let message = response.status === 502
            ? "We couldn't send that. Use the email address on this page."
            : "Check the form and try again.";
          try {
            const payload = await response.json();
            if (response.status === 400 && payload && typeof payload.error === "string" && payload.error.length < 200) {
              message = payload.error;
            }
          } catch (_err) {
            // The status line already has a fallback sentence.
          }
          showStatus(message, "error");
          return;
        }

        const lines = [];
        for (const [k, v] of fields) {
          lines.push(`${prettify(k)}: ${v}`);
        }
        const body = lines.join("\n\n") + "\n";
        const subject = `${subjectPrefix}${name ? ` — ${name}` : ""}`;

        const href =
          `mailto:${inbox}` +
          `?subject=${encodeURIComponent(subject)}` +
          `&body=${encodeURIComponent(body)}`;

        showStatus(
          "The form service is offline. Opening your email client — hit send to deliver the note.",
          "pending",
        );

        // Fire the mailto: via a transient anchor so the browser hands it
        // off to the OS email client without navigating the current page.
        const a = document.createElement("a");
        a.href = href;
        a.style.display = "none";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();

        leaving = true;
        window.setTimeout(() => {
          window.location.assign(thanksUrl);
        }, 400);
      } finally {
        if (!leaving) {
          delete form.dataset.sending;
          if (submitter) submitter.disabled = false;
        }
      }
    });
  }
})();
