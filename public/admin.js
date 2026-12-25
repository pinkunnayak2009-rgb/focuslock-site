(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  let csrfToken = "";

  function setStatus(el, msg, kind) {
    if (!el) return;
    el.textContent = msg;
    el.className = "status-msg" + (kind ? " " + kind : "");
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (csrfToken) headers.set("X-CSRF-Token", csrfToken);
    return fetch(path, { ...options, headers, credentials: "same-origin" });
  }

  async function loadQueue() {
    const res = await api("/api/admin/overview");
    if (res.status === 401) {
      $("login-panel").hidden = false;
      $("admin-dashboard").hidden = true;
      $("admin-logout").hidden = true;
      return;
    }
    if (!res.ok) return;
    const data = await res.json();
    csrfToken = data.csrfToken || csrfToken;
    $("login-panel").hidden = true;
    $("admin-dashboard").hidden = false;
    $("admin-logout").hidden = false;

    const cBox = $("admin-comments");
    cBox.textContent = "";
    (data.comments || []).forEach((c) => {
      const card = document.createElement("div");
      card.className = "comment-item";
      const meta = document.createElement("div");
      meta.className = "comment-head";
      meta.textContent = (c.nickname || "Anonymous") + " · " + c.status + (c.flaggedCount ? " · flags: " + c.flaggedCount : "");
      card.appendChild(meta);

      const body = document.createElement("p");
      body.textContent = c.body;
      card.appendChild(body);

      const row = document.createElement("div");
      row.className = "hero-actions";
      ["approve", "reject", "delete"].forEach((action) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-secondary btn-sm";
        b.textContent = action;
        b.addEventListener("click", async () => {
          await api("/api/admin/comments/" + encodeURIComponent(c.id), {
            method: action === "delete" ? "DELETE" : "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ status: action === "approve" ? "approved" : "rejected" }),
          });
          loadQueue();
        });
        row.appendChild(b);
      });

      const replyInput = document.createElement("input");
      replyInput.type = "text";
      replyInput.placeholder = "Owner reply…";
      replyInput.value = c.ownerReply || "";
      const replyBtn = document.createElement("button");
      replyBtn.type = "button";
      replyBtn.className = "btn btn-primary btn-sm";
      replyBtn.textContent = "Reply";
      replyBtn.addEventListener("click", async () => {
        await api("/api/admin/comments/" + encodeURIComponent(c.id), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ownerReply: replyInput.value.trim(), status: "approved" }),
        });
        loadQueue();
      });
      row.appendChild(replyInput);
      row.appendChild(replyBtn);
      card.appendChild(row);
      cBox.appendChild(card);
    });

    const rBox = $("admin-reports");
    rBox.textContent = "";
    (data.reports || []).forEach((r) => {
      const card = document.createElement("div");
      card.className = "issue-item";
      const head = document.createElement("div");
      head.className = "comment-head";
      head.textContent = r.referenceId + " · " + r.severity + " · " + r.status;
      card.appendChild(head);

      const title = document.createElement("strong");
      title.textContent = r.title;
      card.appendChild(title);

      const desc = document.createElement("p");
      desc.className = "muted";
      desc.textContent = r.whatHappened;
      card.appendChild(desc);

      const sel = document.createElement("select");
      ["open", "triaged", "closed"].forEach((st) => {
        const opt = document.createElement("option");
        opt.value = st;
        opt.textContent = st;
        if (r.status === st) opt.selected = true;
        sel.appendChild(opt);
      });
      sel.addEventListener("change", async () => {
        await api("/api/admin/reports/" + encodeURIComponent(r.referenceId), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: sel.value }),
        });
        loadQueue();
      });
      card.appendChild(sel);
      rBox.appendChild(card);
    });

    const iBox = $("admin-issues");
    iBox.textContent = "";
    (data.knownIssues || []).forEach((iss) => {
      const card = document.createElement("div");
      card.className = "issue-item";
      const title = document.createElement("strong");
      title.textContent = iss.title + " (" + iss.status + ")";
      card.appendChild(title);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "btn btn-secondary btn-sm";
      del.textContent = "Delete";
      del.addEventListener("click", async () => {
        await api("/api/admin/known-issues/" + encodeURIComponent(iss.id), { method: "DELETE" });
        loadQueue();
      });
      card.appendChild(del);
      iBox.appendChild(card);
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    $("admin-login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const status = $("login-status");
      const res = await fetch("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ token: $("admin-token").value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatus(status, data.error || "Sign in failed.", "err");
        return;
      }
      csrfToken = data.csrfToken || "";
      $("admin-token").value = "";
      loadQueue();
    });

    $("admin-logout").addEventListener("click", async () => {
      await api("/api/admin/logout", { method: "POST" });
      csrfToken = "";
      loadQueue();
    });

    $("admin-refresh").addEventListener("click", loadQueue);
    $("admin-export").addEventListener("click", () => {
      window.location.href = "/api/admin/export";
    });

    $("known-issue-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      await api("/api/admin/known-issues", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: $("ki-title").value.trim(),
          status: $("ki-status").value,
          affectedVersions: $("ki-affected").value.trim(),
          fixedIn: $("ki-fixed").value.trim() || null,
        }),
      });
      $("known-issue-form").reset();
      loadQueue();
    });

    loadQueue();
  });
})();
