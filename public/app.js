(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  let commentCursor = null;
  let commentWidgetId = null;
  let bugWidgetId = null;
  let parsedDiagnostics = null;

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg;
    el.className = "status-msg" + (kind ? " " + kind : "");
  }

  function relativeTime(isoOrMs) {
    const ms = typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
    if (!Number.isFinite(ms)) return "";
    const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
    if (diffSec < 60) return "just now";
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return mins + "m ago";
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return hrs + "h ago";
    const days = Math.floor(hrs / 24);
    if (days < 30) return days + "d ago";
    return new Date(ms).toISOString().slice(0, 10);
  }

  async function loadRelease() {
    const btn = $("download-btn");
    const badge = $("download-badge");
    const heroStatus = $("hero-release-status");
    try {
      const res = await fetch("/release.json", { cache: "no-store" });
      if (!res.ok) throw new Error("release.json HTTP " + res.status);
      const rel = await res.json();

      $("rel-version").textContent = rel.version ? "v" + rel.version + " (" + rel.versionCode + ")" : "—";
      $("rel-size").textContent = rel.sizeLabel || (rel.sizeBytes ? (rel.sizeBytes / 1048576).toFixed(2) + " MB" : "—");
      $("rel-date").textContent = rel.date || "—";
      $("rel-min").textContent = rel.minAndroid || "Android 8.0 (API 26)";

      if (Array.isArray(rel.changelog) && rel.changelog.length > 0) {
        const list = $("changelog-list");
        const dlList = $("download-whats-new");
        list.textContent = "";
        if (dlList) dlList.textContent = "";
        rel.changelog.forEach((line) => {
          const li = document.createElement("li");
          li.textContent = String(line);
          list.appendChild(li);
          if (dlList) {
            const dlLi = document.createElement("li");
            dlLi.textContent = String(line);
            dlList.appendChild(dlLi);
          }
        });
        $("changelog-version").textContent = "v" + (rel.version || "1.0.0");
      }

      if (rel.available && rel.url) {
        btn.href = rel.url;
        btn.removeAttribute("aria-disabled");
        btn.textContent = "Download for Android (v" + rel.version + ")";
        badge.textContent = "Signed release";
        heroStatus.textContent = "v" + rel.version;
        if (rel.githubRepo) {
          fetch("https://api.github.com/repos/" + rel.githubRepo + "/releases/latest")
            .then((r) => (r.ok ? r.json() : null))
            .then((gh) => {
              const total = (gh?.assets || []).reduce((sum, a) => sum + (Number(a.download_count) || 0), 0);
              if (total > 0) badge.textContent = total + " downloads";
            })
            .catch(() => {});
        }
      } else if (rel.comingSoon) {
        btn.href = "#download";
        btn.setAttribute("aria-disabled", "true");
        btn.textContent = "Coming soon";
        badge.textContent = "Coming soon";
        heroStatus.textContent = "Coming soon";
      } else {
        btn.href = "#download";
        btn.setAttribute("aria-disabled", "true");
        btn.textContent = "Download temporarily unavailable";
        badge.textContent = "Unavailable";
        heroStatus.textContent = "Unavailable";
      }
    } catch {
      badge.textContent = "Release info unavailable";
      heroStatus.textContent = "Check below";
    }
  }

  function renderComment(item) {
    const card = document.createElement("article");
    card.className = "comment-item";

    const head = document.createElement("div");
    head.className = "comment-head";
    const left = document.createElement("span");
    left.textContent = (item.nickname || "Anonymous") + " · " + relativeTime(item.createdAt);

    const flagBtn = document.createElement("button");
    flagBtn.type = "button";
    flagBtn.className = "btn btn-secondary btn-sm";
    flagBtn.textContent = "Report";
    flagBtn.addEventListener("click", async () => {
      flagBtn.disabled = true;
      try {
        const res = await fetch("/api/comments/" + encodeURIComponent(item.id) + "/flag", { method: "POST" });
        flagBtn.textContent = res.ok ? "Reported" : "Error";
      } catch {
        flagBtn.textContent = "Error";
      }
    });

    head.appendChild(left);
    head.appendChild(flagBtn);
    card.appendChild(head);

    const body = document.createElement("p");
    body.textContent = item.body;
    card.appendChild(body);

    if (item.ownerReply) {
      const reply = document.createElement("div");
      reply.className = "owner-reply";
      const badge = document.createElement("span");
      badge.className = "badge";
      badge.textContent = "Owner";
      const txt = document.createElement("span");
      txt.textContent = " " + item.ownerReply;
      reply.appendChild(badge);
      reply.appendChild(txt);
      card.appendChild(reply);
    }
    return card;
  }

  async function loadComments(reset = true) {
    const container = $("comments-list");
    const moreBtn = $("comments-more");
    if (reset) {
      commentCursor = null;
      container.textContent = "";
    }
    try {
      const q = commentCursor ? "?cursor=" + encodeURIComponent(commentCursor) : "";
      const res = await fetch("/api/comments" + q);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      if (reset && items.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "No approved comments yet.";
        container.appendChild(empty);
      } else {
        items.forEach((it) => container.appendChild(renderComment(it)));
      }
      commentCursor = data.nextCursor || null;
      moreBtn.hidden = !commentCursor;
    } catch {
      if (reset) {
        container.textContent = "";
        const err = document.createElement("p");
        err.className = "muted";
        err.textContent = "Comments are temporarily unavailable.";
        container.appendChild(err);
      }
    }
  }

  async function loadKnownIssues() {
    const container = $("known-issues-list");
    container.textContent = "";
    try {
      const res = await fetch("/api/known-issues");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const items = Array.isArray(data.items) ? data.items : [];
      if (items.length === 0) {
        const empty = document.createElement("p");
        empty.className = "muted";
        empty.textContent = "No open known issues listed.";
        container.appendChild(empty);
        return;
      }
      items.forEach((iss) => {
        const card = document.createElement("article");
        card.className = "issue-item";
        const head = document.createElement("div");
        head.className = "comment-head";
        const title = document.createElement("strong");
        title.textContent = iss.title;
        const badge = document.createElement("span");
        badge.className = "badge mono";
        badge.textContent = iss.status;
        head.appendChild(title);
        head.appendChild(badge);
        card.appendChild(head);

        const meta = document.createElement("p");
        meta.className = "muted mono";
        meta.textContent = "Affected: " + iss.affectedVersions + (iss.fixedIn ? " · Fixed in: " + iss.fixedIn : "");
        card.appendChild(meta);
        container.appendChild(card);
      });
    } catch {
      const err = document.createElement("p");
      err.className = "muted";
      err.textContent = "Known issues list is temporarily unavailable.";
      container.appendChild(err);
    }
  }

  function sanitizeDiagnosticsClient(rawObj) {
    const schema = Number(rawObj?.schema || rawObj?.schemaVersion || 1);
    if (schema !== 1 && schema !== 2) {
      throw new Error("Unsupported diagnostics schema (expected 1 or 2).");
    }
    const reports = Array.isArray(rawObj?.reports) ? rawObj.reports : [];
    const safeReports = reports.slice(0, 25).map((r) => ({
      type: String(r?.type || r?.kind || "UNKNOWN").slice(0, 40),
      severity: String(r?.severity || "INFO").slice(0, 16),
      component: String(r?.component || "app").slice(0, 40),
      count: Number(r?.count || 1),
      lastSeenEpochMs: Number(r?.lastSeenEpochMs || r?.lastSeen || 0),
    }));
    return {
      schema,
      appVersion: String(rawObj?.appVersionName || rawObj?.appVersion || "unknown").slice(0, 32),
      deviceModel: String(rawObj?.deviceModel || rawObj?.device || "unknown").slice(0, 64),
      androidVersion: String(rawObj?.androidRelease || rawObj?.androidVersion || "unknown").slice(0, 32),
      reportCount: reports.length,
      reports: safeReports,
    };
  }

  async function initTurnstile() {
    try {
      const res = await fetch("/api/config");
      if (!res.ok) return;
      const cfg = await res.json();
      if (!cfg.turnstileSiteKey) return;

      const mount = () => {
        if (!window.turnstile) {
          setTimeout(mount, 250);
          return;
        }
        commentWidgetId = window.turnstile.render("#comment-turnstile", {
          sitekey: cfg.turnstileSiteKey,
          theme: "auto",
        });
        bugWidgetId = window.turnstile.render("#bug-turnstile", {
          sitekey: cfg.turnstileSiteKey,
          theme: "auto",
        });
      };
      mount();
    } catch {
      // Turnstile config unavailable
    }
  }

  function setupForms() {
    $("comments-more").addEventListener("click", () => loadComments(false));

    $("comment-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = $("comment-status");
      const token = window.turnstile && commentWidgetId !== null ? window.turnstile.getResponse(commentWidgetId) : "";
      const bodyText = $("comment-body").value.trim();
      if (!bodyText) {
        setStatus(status, "Please enter a comment.", "err");
        return;
      }
      setStatus(status, "Submitting…", "");
      try {
        const res = await fetch("/api/comments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nickname: $("comment-nick").value.trim(),
            body: bodyText,
            website: $("comment-hp").value,
            turnstileToken: token,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatus(status, data.error || "Could not submit comment.", "err");
        } else {
          $("comment-form").reset();
          if (window.turnstile && commentWidgetId !== null) window.turnstile.reset(commentWidgetId);
          setStatus(status, "Submitted. Your comment will appear after owner approval.", "ok");
        }
      } catch {
        setStatus(status, "Network error while submitting.", "err");
      }
    });

    $("bug-diag").addEventListener("change", async (e) => {
      const preview = $("bug-diag-preview");
      const status = $("bug-status");
      parsedDiagnostics = null;
      preview.hidden = true;
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 200 * 1024) {
        setStatus(status, "Diagnostics file exceeds 200 KB limit.", "err");
        e.target.value = "";
        return;
      }
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        parsedDiagnostics = sanitizeDiagnosticsClient(json);
        preview.textContent = JSON.stringify(parsedDiagnostics, null, 2);
        preview.hidden = false;
        setStatus(status, "Diagnostics parsed locally. Review preview before sending.", "ok");
      } catch (err) {
        setStatus(status, err?.message || "Invalid diagnostics JSON.", "err");
        e.target.value = "";
      }
    });

    $("bug-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = $("bug-status");
      const email = $("bug-email").value.trim();
      const consent = $("bug-consent").checked;
      if (email && !consent) {
        setStatus(status, "Please check the email consent box or clear the email field.", "err");
        return;
      }
      const token = window.turnstile && bugWidgetId !== null ? window.turnstile.getResponse(bugWidgetId) : "";
      setStatus(status, "Submitting private report…", "");
      try {
        const res = await fetch("/api/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: $("bug-title").value.trim(),
            whatHappened: $("bug-happened").value.trim(),
            steps: $("bug-steps").value.trim(),
            expected: $("bug-expected").value.trim(),
            actual: $("bug-actual").value.trim(),
            severity: $("bug-severity").value,
            appVersion: $("bug-version").value.trim(),
            phoneModel: $("bug-phone").value.trim(),
            androidVersion: $("bug-android").value.trim(),
            contactEmail: email,
            emailConsent: consent,
            diagnostics: parsedDiagnostics,
            website: $("bug-hp").value,
            turnstileToken: token,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setStatus(status, data.error || "Could not submit report.", "err");
        } else {
          $("bug-form").reset();
          $("bug-diag-preview").hidden = true;
          parsedDiagnostics = null;
          if (window.turnstile && bugWidgetId !== null) window.turnstile.reset(bugWidgetId);
          setStatus(status, "Report received. Reference ID: " + data.referenceId, "ok");
        }
      } catch {
        setStatus(status, "Network error while submitting.", "err");
      }
    });
  }

  function initInteractiveHeroDial() {
    const pad = $("hero-dial-pad");
    const arc = $("hero-dial-arc");
    const knob = $("hero-dial-knob");
    const timerEl = $("hero-demo-timer");
    const subEl = $("hero-demo-sub");
    const toggleBtn = $("hero-demo-toggle");
    const resetBtn = $("hero-demo-reset");
    const presetBtns = Array.from(document.querySelectorAll(".preset-pill[data-minutes]"));
    if (!pad || !arc || !knob || !timerEl || !toggleBtn || !resetBtn) return;

    const CIRC = 2 * Math.PI * 78; // 490.088
    let totalMinutes = 25;
    let remainingSec = 25 * 60;
    let running = false;
    let timerId = null;
    let dragging = false;

    function formatClock(sec) {
      const m = String(Math.floor(sec / 60)).padStart(2, "0");
      const s = String(sec % 60).padStart(2, "0");
      return m + ":" + s;
    }

    function renderDial() {
      const fraction = running ? Math.max(0, Math.min(1, remainingSec / (totalMinutes * 60))) : totalMinutes / 60;
      arc.style.strokeDasharray = String(CIRC.toFixed(2));
      arc.style.strokeDashoffset = String((CIRC * (1 - fraction)).toFixed(2));

      const angleRad = (-90 + fraction * 360) * (Math.PI / 180);
      knob.setAttribute("cx", (110 + 78 * Math.cos(angleRad)).toFixed(2));
      knob.setAttribute("cy", (110 + 78 * Math.sin(angleRad)).toFixed(2));

      timerEl.textContent = formatClock(remainingSec);
      pad.setAttribute("aria-valuenow", String(totalMinutes));
      toggleBtn.textContent = running ? "Pause" : remainingSec < totalMinutes * 60 ? "Resume" : "Start";
      if (subEl) {
        subEl.textContent = running ? "Focus active · demo" : "Drag ring or tap Start";
      }
      presetBtns.forEach((b) => {
        b.classList.toggle("is-active", Number(b.getAttribute("data-minutes")) === totalMinutes);
      });
    }

    function stopTimer() {
      running = false;
      if (timerId !== null) {
        clearInterval(timerId);
        timerId = null;
      }
      renderDial();
    }

    function setDuration(mins) {
      stopTimer();
      totalMinutes = Math.max(5, Math.min(60, mins));
      remainingSec = totalMinutes * 60;
      renderDial();
    }

    function updateFromPointer(clientX, clientY) {
      const rect = pad.getBoundingClientRect();
      const dx = clientX - (rect.left + rect.width / 2);
      const dy = clientY - (rect.top + rect.height / 2);
      let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
      if (deg < 0) deg += 360;
      const rawMins = Math.round((deg / 360) * 60);
      const snapped = Math.max(5, Math.min(60, Math.round(rawMins / 5) * 5));
      if (snapped !== totalMinutes || running) {
        setDuration(snapped);
      }
    }

    pad.addEventListener("pointerdown", (e) => {
      dragging = true;
      pad.setPointerCapture(e.pointerId);
      updateFromPointer(e.clientX, e.clientY);
    });
    pad.addEventListener("pointermove", (e) => {
      if (dragging) updateFromPointer(e.clientX, e.clientY);
    });
    pad.addEventListener("pointerup", () => {
      dragging = false;
    });
    pad.addEventListener("pointercancel", () => {
      dragging = false;
    });
    pad.addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "ArrowUp") {
        e.preventDefault();
        setDuration(totalMinutes + 5);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
        e.preventDefault();
        setDuration(totalMinutes - 5);
      }
    });

    presetBtns.forEach((b) => {
      b.addEventListener("click", () => {
        setDuration(Number(b.getAttribute("data-minutes")) || 25);
      });
    });

    toggleBtn.addEventListener("click", () => {
      if (running) {
        stopTimer();
      } else {
        if (remainingSec <= 0) remainingSec = totalMinutes * 60;
        running = true;
        renderDial();
        timerId = setInterval(() => {
          remainingSec = Math.max(0, remainingSec - 1);
          if (remainingSec === 0) {
            stopTimer();
            if (subEl) subEl.textContent = "Session complete";
          } else {
            renderDial();
          }
        }, 1000);
      }
    });

    resetBtn.addEventListener("click", () => setDuration(totalMinutes));
    renderDial();
  }

  function initScrollReveal() {
    const els = document.querySelectorAll(".reveal");
    if (!els.length) return;
    if (!("IntersectionObserver" in window) ||
      (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches)) {
      els.forEach((el) => el.classList.add("is-visible"));
      return;
    }
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08 });
    els.forEach((el) => io.observe(el));
  }

  document.addEventListener("DOMContentLoaded", () => {
    loadRelease();
    initInteractiveHeroDial();
    initScrollReveal();
    loadComments(true);
    loadKnownIssues();
    setupForms();
    initTurnstile();
  });
})();
